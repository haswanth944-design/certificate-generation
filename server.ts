import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { Resend } from 'resend';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { z } from 'zod';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Load projectId strictly from firebase-applet-config.json for stateless ID token verification (no IAM needed)
let firebaseProjectId = process.env.FIREBASE_PROJECT_ID || '';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const parsedCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as { projectId?: string };
    if (parsedCfg.projectId && parsedCfg.projectId !== 'remixed-project-id') {
      firebaseProjectId = parsedCfg.projectId;
    }
  }
} catch (err) {
  console.warn('Could not read firebase-applet-config.json:', err instanceof Error ? err.message : err);
}

const adminApp =
  getApps().length > 0
    ? getApp()
    : firebaseProjectId
      ? initializeApp({ projectId: firebaseProjectId })
      : null;

// Signing secret for OTP HMAC hashing & verification tokens (never logged or returned)
const OTP_SECRET =
  process.env.OTP_HMAC_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 30 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const IP_WINDOW_MS = 10 * 60 * 1000;
const IP_MAX_SENDS = 12;

interface OtpEntry {
  hash: string;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}

interface VerifiedWebhookEvent {
  resendMessageId: string;
  campaignId: string;
  recipientId: string;
  teacherId: string;
  type:
    | 'email.sent'
    | 'email.delivered'
    | 'email.delivery_delayed'
    | 'email.bounced'
    | 'email.complained';
  occurredAt: string;
  detail?: string;
}

const otpStore = new Map<string, OtpEntry>();
const ipRateStore = new Map<string, { count: number; resetAt: number }>();
const emailRateStore = new Map<string, { count: number; resetAt: number }>();
const sentIdempotencyStore = new Map<string, { resendMessageId: string; sentAt: string }>();
const webhookEventsByMessage = new Map<string, VerifiedWebhookEvent>();
const webhookEventsByCampaign = new Map<string, VerifiedWebhookEvent[]>();

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of otpStore.entries()) {
    if (v.expiresAt < now) otpStore.delete(k);
  }
  for (const [k, v] of ipRateStore.entries()) {
    if (v.resetAt < now) ipRateStore.delete(k);
  }
  for (const [k, v] of emailRateStore.entries()) {
    if (v.resetAt < now) emailRateStore.delete(k);
  }
}, 5 * 60 * 1000).unref();

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getSmtpConfig() {
  const rawHost = (process.env.SMTP_HOST || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  const user = (process.env.SMTP_USER || '').trim();
  const host = !rawHost || rawHost.includes('@') ? 'smtp.gmail.com' : rawHost;
  if (rawHost.includes('@')) {
    console.warn(
      'SMTP_HOST appears to be an email address instead of a mail server hostname; falling back to smtp.gmail.com.'
    );
  }
  const parsedPort = Number(process.env.SMTP_PORT || 465);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 465;
  const pass = (process.env.SMTP_APP_PASSWORD || '').replace(/\s+/g, '');
  const rawFrom = (process.env.SMTP_FROM || '').trim();
  const from = rawFrom.includes('@') ? rawFrom : user;
  const configured = Boolean(host && port && user && pass);
  return { host, port, user, pass, from, configured };
}

function getResendConfig() {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const emailFrom = (process.env.EMAIL_FROM || '').trim();
  const webhookSecret = (process.env.RESEND_WEBHOOK_SECRET || '').trim();
  const matchDomain = emailFrom.match(/@([a-zA-Z0-9.-]+)/);
  return {
    apiKey,
    emailFrom,
    webhookSecret,
    fromDomain: matchDomain ? matchDomain[1] : null,
    configured: Boolean(apiKey && emailFrom && emailFrom.includes('@')),
    webhookConfigured: Boolean(webhookSecret),
  };
}

function hashOtp(email: string, code: string): string {
  return crypto
    .createHmac('sha256', OTP_SECRET)
    .update(`${email.toLowerCase().trim()}:${code.trim()}`)
    .digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signOtpChallenge(email: string, code: string): string {
  const nonce = crypto.randomBytes(12).toString('hex');
  const exp = Date.now() + OTP_TTL_MS;
  const otpHash = crypto
    .createHmac('sha256', OTP_SECRET)
    .update(`${email.toLowerCase().trim()}:${nonce}:${code.trim()}`)
    .digest('hex');
  const payload = Buffer.from(
    JSON.stringify({ email: email.toLowerCase().trim(), nonce, exp, otpHash })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', OTP_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyOtpChallenge(token: string, email: string, code: string): { ok: boolean; error?: string } {
  const parts = token.split('.');
  if (parts.length !== 2) return { ok: false, error: 'Invalid verification session.' };
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', OTP_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf-8');
  const expBuf = Buffer.from(expectedSig, 'utf-8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { ok: false, error: 'Invalid verification session.' };
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      email?: string;
      nonce?: string;
      exp?: number;
      otpHash?: string;
    };
    if (!parsed.email || !parsed.nonce || !parsed.otpHash || typeof parsed.exp !== 'number') {
      return { ok: false, error: 'Invalid verification session.' };
    }
    if (parsed.email !== email.toLowerCase().trim()) {
      return { ok: false, error: 'OTP does not match this email address.' };
    }
    if (Date.now() > parsed.exp) {
      return { ok: false, error: 'This OTP has expired. Please request a new code.' };
    }
    const candidateHash = crypto
      .createHmac('sha256', OTP_SECRET)
      .update(`${email.toLowerCase().trim()}:${parsed.nonce}:${code.trim()}`)
      .digest('hex');
    if (!safeEqualHex(parsed.otpHash, candidateHash)) {
      return { ok: false, error: 'Incorrect 6-digit verification code.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Invalid verification session.' };
  }
}

function signVerificationToken(email: string): string {
  const payload = Buffer.from(
    JSON.stringify({ email: email.toLowerCase().trim(), exp: Date.now() + 15 * 60 * 1000 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', OTP_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function buildOtpEmailHtml(code: string, name?: string, purposeLabel = 'Email Verification'): string {
  const safeName = escapeHtml((name || 'Member').slice(0, 80));
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#080808;font-family:'Segoe UI',Arial,sans-serif;color:#F8F5ED;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#080808;padding:36px 16px;">
      <tr>
        <td align="center">
          <table width="520" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%;background:#110D0A;border:1px solid rgba(212,175,55,0.35);border-radius:18px;overflow:hidden;">
            <tr>
              <td style="padding:28px 32px 18px 32px;border-bottom:1px solid rgba(212,175,55,0.18);">
                <div style="font-size:11px;letter-spacing:0.22em;text-transform:uppercase;color:#D4AF37;font-weight:600;">CertiForge 3D</div>
                <h1 style="margin:8px 0 0 0;font-family:Georgia,serif;font-size:24px;color:#F8F5ED;font-weight:600;">${escapeHtml(purposeLabel)}</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:26px 32px 30px 32px;">
                <p style="margin:0 0 16px 0;font-size:14px;line-height:1.6;color:#CFC8BC;">
                  Hello ${safeName},<br/>
                  Use the one-time verification code below to confirm your email address and continue to your CertiForge 3D workspace.
                </p>
                <div style="margin:24px 0;padding:20px;border-radius:14px;background:#080604;border:1px solid rgba(245,212,122,0.45);text-align:center;">
                  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#A6A09A;margin-bottom:8px;">Your 6-Digit Code</div>
                  <div style="font-family:'Courier New',monospace;font-size:34px;font-weight:700;letter-spacing:0.28em;color:#F5D47A;">${escapeHtml(code)}</div>
                </div>
                <p style="margin:0;font-size:12px;line-height:1.6;color:#A6A09A;">
                  This code expires in <strong style="color:#F8F5ED;">10 minutes</strong>. Do not share this code with anyone.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px;background:#0A0705;border-top:1px solid rgba(212,175,55,0.12);font-size:11px;color:#7F7870;text-align:center;">
                Sent securely via SMTP · CertiForge 3D Credential Automation
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function buildCertificateEmailHtml(params: {
  recipientName: string;
  eventName: string;
  organization: string;
  certificateId: string;
  bodyText: string;
  verifyUrl: string;
  filename: string;
}): string {
  const safeName = escapeHtml(params.recipientName);
  const safeEvent = escapeHtml(params.eventName);
  const safeOrg = escapeHtml(params.organization);
  const safeCertId = escapeHtml(params.certificateId);
  const safeFile = escapeHtml(params.filename);
  const safeUrl = /^https?:\/\//i.test(params.verifyUrl) ? escapeHtml(params.verifyUrl) : '#';
  const bodyHtml = escapeHtml(params.bodyText).replace(/\n/g, '<br/>');

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#080808;font-family:'Segoe UI',Arial,sans-serif;color:#F8F5ED;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#080808;padding:36px 16px;">
      <tr>
        <td align="center">
          <table width="580" cellpadding="0" cellspacing="0" style="max-width:580px;width:100%;background:#110D0A;border:1px solid rgba(212,175,55,0.38);border-radius:18px;overflow:hidden;">
            <tr>
              <td style="padding:30px 34px 20px 34px;background:linear-gradient(135deg,#18120B 0%,#0E0A07 100%);border-bottom:1px solid rgba(212,175,55,0.22);">
                <div style="font-size:11px;letter-spacing:0.24em;text-transform:uppercase;color:#D4AF37;font-weight:700;">CertiForge 3D</div>
                <h1 style="margin:10px 0 4px 0;font-family:Georgia,serif;font-size:26px;color:#F8F5ED;font-weight:600;">Official Certificate Issued</h1>
                <p style="margin:0;font-size:13px;color:#CFC8BC;">${safeEvent} · ${safeOrg}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 34px;">
                <p style="margin:0 0 18px 0;font-size:14px;line-height:1.7;color:#E8E2D6;">
                  ${bodyHtml}
                </p>
                <table width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0;background:#090604;border:1px solid rgba(245,212,122,0.32);border-radius:12px;">
                  <tr>
                    <td style="padding:16px 20px;">
                      <div style="font-size:10px;letter-spacing:0.18em;text-transform:uppercase;color:#A6A09A;">Recipient</div>
                      <div style="font-size:15px;font-weight:600;color:#F8F5ED;margin:2px 0 10px 0;">${safeName}</div>
                      <div style="font-size:10px;letter-spacing:0.18em;text-transform:uppercase;color:#A6A09A;">Certificate Verification ID</div>
                      <div style="font-family:'Courier New',monospace;font-size:15px;font-weight:700;color:#F5D47A;margin:2px 0 8px 0;">${safeCertId}</div>
                      <div style="font-size:11px;color:#A6A09A;">Attachment: <span style="color:#E8E2D6;">${safeFile}</span></div>
                    </td>
                  </tr>
                </table>
                <div style="text-align:center;margin:26px 0 10px 0;">
                  <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 28px;border-radius:999px;background:linear-gradient(135deg,#F5D47A 0%,#D4AF37 60%,#B88A28 100%);color:#080808;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:0.04em;">
                    Verify Certificate Authenticity
                  </a>
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 34px;background:#0A0705;border-top:1px solid rgba(212,175,55,0.14);font-size:11px;color:#8A8279;text-align:center;">
                Issued digitally via CertiForge 3D · Verified Credential Registry
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

// Verify Svix webhook signatures emitted by Resend (HMAC-SHA256 + 5-min replay protection)
function verifyResendWebhookSignature(
  rawBody: Buffer,
  headers: Request['headers'],
  secret: string
): boolean {
  const svixId = String(headers['svix-id'] || '');
  const svixTimestamp = String(headers['svix-timestamp'] || '');
  const svixSignature = String(headers['svix-signature'] || '');
  if (!svixId || !svixTimestamp || !svixSignature || !secret) return false;

  const tsNum = Number(svixTimestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
    return false;
  }

  const secretKey = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  const keyBytes = Buffer.from(secretKey, 'base64');
  const signedContent = `${svixId}.${svixTimestamp}.${rawBody.toString('utf-8')}`;
  const expected = crypto.createHmac('sha256', keyBytes).update(signedContent).digest('base64');
  const expectedBuf = Buffer.from(expected, 'utf-8');

  const candidates = svixSignature.split(' ').map((part) => part.split(',')[1] || '');
  return candidates.some((sig) => {
    const sigBuf = Buffer.from(sig, 'utf-8');
    return sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf);
  });
}

async function verifyBearerToken(
  req: Request
): Promise<{ uid: string; email?: string; emailVerified?: boolean } | null> {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || !adminApp) return null;
  try {
    const decoded = await getAuth(adminApp).verifyIdToken(idToken);
    return {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: Boolean(decoded.email_verified),
    };
  } catch {
    return null;
  }
}

const sendOtpSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address.').max(200),
  name: z.string().trim().max(120).optional(),
  purpose: z.enum(['signup', 'verify', 'login']).optional(),
});

const verifyOtpSchema = z.object({
  email: z.string().trim().email('Invalid email address.').max(200),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
  challengeToken: z.string().min(10).max(1000).optional(),
  challengeTokens: z.array(z.string().min(10).max(1000)).max(5).optional(),
});

const sendCertEmailSchema = z.object({
  campaignId: z.string().trim().min(2).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  recipientId: z.string().trim().min(2).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  recipientEmail: z.string().trim().email('Invalid recipient email address.').max(200),
  recipientName: z.string().trim().min(1).max(160),
  eventName: z.string().trim().min(1).max(200),
  organization: z.string().trim().min(1).max(160),
  certificateId: z.string().trim().min(4).max(64).regex(/^[a-zA-Z0-9_-]+$/),
  subject: z.string().trim().min(2).max(220),
  body: z.string().trim().min(5).max(4000),
  verifyUrl: z
    .string()
    .trim()
    .refine((u) => /^https?:\/\//i.test(u), 'Invalid verification URL.'),
  filename: z
    .string()
    .trim()
    .min(5)
    .max(180)
    .refine((f) => f.toLowerCase().endsWith('.pdf'), 'Attachment must be a PDF.'),
  pdfBase64: z.string().min(100).max(12_000_000),
  idempotencyKey: z.string().trim().min(8).max(200),
  isRetry: z.boolean().optional(),
});

function checkIpRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = ipRateStore.get(ip);
  if (!entry || entry.resetAt < now) {
    ipRateStore.set(ip, { count: 1, resetAt: now + IP_WINDOW_MS });
    return true;
  }
  if (entry.count >= IP_MAX_SENDS) return false;
  entry.count += 1;
  return true;
}

function checkTeacherEmailRateLimit(uid: string): boolean {
  const now = Date.now();
  const entry = emailRateStore.get(uid);
  if (!entry || entry.resetAt < now) {
    emailRateStore.set(uid, { count: 1, resetAt: now + 60 * 1000 });
    return true;
  }
  if (entry.count >= 120) return false;
  entry.count += 1;
  return true;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Raw body webhook endpoint MUST come before express.json() for accurate Svix HMAC verification
  app.post(
    '/api/webhooks/resend',
    express.raw({ type: 'application/json', limit: '256kb' }),
    (req: Request, res: Response) => {
      const cfg = getResendConfig();
      if (!cfg.webhookSecret) {
        res.status(503).json({ error: 'RESEND_WEBHOOK_SECRET is not configured.' });
        return;
      }
      const rawBody = Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(typeof req.body === 'string' ? req.body : '');
      if (!verifyResendWebhookSignature(rawBody, req.headers, cfg.webhookSecret)) {
        res.status(401).json({ error: 'Invalid webhook signature.' });
        return;
      }

      try {
        const event = JSON.parse(rawBody.toString('utf-8')) as {
          type?: string;
          created_at?: string;
          data?: {
            email_id?: string;
            tags?: Array<{ name?: string; value?: string }>;
            bounce?: { message?: string };
          };
        };
        const allowedTypes = [
          'email.sent',
          'email.delivered',
          'email.delivery_delayed',
          'email.bounced',
          'email.complained',
        ] as const;
        if (!event.type || !allowedTypes.includes(event.type as (typeof allowedTypes)[number])) {
          res.json({ ignored: true });
          return;
        }
        const tags = event.data?.tags || [];
        const tagVal = (name: string) =>
          tags.find((t) => t.name === name)?.value?.slice(0, 128) || '';
        const record: VerifiedWebhookEvent = {
          resendMessageId: String(event.data?.email_id || '').slice(0, 128),
          campaignId: tagVal('campaignId'),
          recipientId: tagVal('recipientId'),
          teacherId: tagVal('teacherId'),
          type: event.type as VerifiedWebhookEvent['type'],
          occurredAt: event.created_at || new Date().toISOString(),
          detail: event.data?.bounce?.message?.slice(0, 240),
        };
        if (record.resendMessageId) {
          webhookEventsByMessage.set(record.resendMessageId, record);
        }
        if (record.campaignId) {
          const list = webhookEventsByCampaign.get(record.campaignId) || [];
          list.push(record);
          if (list.length > 1000) list.shift();
          webhookEventsByCampaign.set(record.campaignId, list);
        }
        res.json({ received: true });
      } catch {
        res.status(400).json({ error: 'Malformed webhook payload.' });
      }
    }
  );

  // Larger JSON limit strictly for PDF base64 attachment endpoint
  app.use('/api/email/send', express.json({ limit: '12mb' }));
  app.use(express.json({ limit: '64kb' }));

  // ---------------------------------------------------------
  // SMTP Email OTP Routes
  // ---------------------------------------------------------
  app.get('/api/otp/status', (_req: Request, res: Response) => {
    const smtp = getSmtpConfig();
    res.json({ configured: smtp.configured, host: smtp.host, port: smtp.port });
  });

  app.post('/api/otp/send', async (req: Request, res: Response) => {
    const parsed = sendOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid request.' });
      return;
    }

    const smtp = getSmtpConfig();
    if (!smtp.configured) {
      res.status(503).json({
        error:
          'SMTP is not configured yet. Add SMTP_USER and SMTP_APP_PASSWORD in AI Studio Settings → Secrets.',
        needsSetup: true,
      });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkIpRateLimit(ip)) {
      res.status(429).json({ error: 'Too many OTP requests. Please wait a few minutes.' });
      return;
    }

    const existing = otpStore.get(email);
    const now = Date.now();
    if (existing && now - existing.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - existing.lastSentAt)) / 1000);
      res.status(429).json({
        error: `Please wait ${waitSec}s before requesting another OTP.`,
        retryAfter: waitSec,
      });
      return;
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const hash = hashOtp(email, code);
    otpStore.set(email, {
      hash,
      expiresAt: now + OTP_TTL_MS,
      attempts: 0,
      lastSentAt: now,
    });

    const purposeLabel =
      parsed.data.purpose === 'login' ? 'Sign-In Verification' : 'Verify Your Email';

    try {
      const transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.port === 465,
        auth: { user: smtp.user, pass: smtp.pass },
      });

      const info = await transporter.sendMail({
        from: `"CertiForge 3D" <${smtp.from}>`,
        replyTo: smtp.from,
        to: email,
        subject: 'CertiForge 3D Email Verification Code',
        text: `Your CertiForge 3D verification code is ${code}. It expires in 10 minutes. Do not share this code with anyone.`,
        html: buildOtpEmailHtml(code, parsed.data.name, purposeLabel),
      });

      if (Array.isArray(info.rejected) && info.rejected.length > 0) {
        otpStore.delete(email);
        res.status(502).json({
          error: 'The mail server rejected the recipient address. Please verify your email and try again.',
        });
        return;
      }

      res.json({
        sent: true,
        expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
        challengeToken: signOtpChallenge(email, code),
      });
    } catch (err) {
      otpStore.delete(email);
      const msg = err instanceof Error ? err.message : String(err);
      const errCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      console.error('SMTP OTP send failed:', errCode || msg);
      if (errCode === 'ENOTFOUND' || msg.includes('ENOTFOUND')) {
        res.status(502).json({
          error: 'Invalid SMTP_HOST setting. Set SMTP_HOST to smtp.gmail.com in Settings → Secrets.',
        });
        return;
      }
      if (errCode === 'EAUTH' || msg.includes('535') || msg.toLowerCase().includes('invalid login')) {
        res.status(502).json({
          error: 'Gmail SMTP authentication failed. Verify SMTP_USER and SMTP_APP_PASSWORD.',
        });
        return;
      }
      res.status(502).json({
        error: 'Could not send OTP email via SMTP. Check your SMTP settings in Secrets.',
      });
    }
  });

  app.post('/api/otp/verify', (req: Request, res: Response) => {
    const parsed = verifyOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid code.' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    const tokenList = Array.from(
      new Set([
        ...(parsed.data.challengeToken ? [parsed.data.challengeToken] : []),
        ...(parsed.data.challengeTokens || []),
      ])
    ).slice(0, 5);
    if (tokenList.length > 0) {
      let lastErr = 'Incorrect or expired OTP code.';
      for (const tok of tokenList) {
        const check = verifyOtpChallenge(tok, email, parsed.data.code);
        if (check.ok) {
          otpStore.delete(email);
          res.json({ verified: true, verificationToken: signVerificationToken(email) });
          return;
        }
        if (check.error) lastErr = check.error;
      }
      res.status(400).json({ error: lastErr });
      return;
    }

    const record = otpStore.get(email);
    if (!record) {
      res.status(400).json({ error: 'No active OTP found for this email. Request a new code.' });
      return;
    }
    if (Date.now() > record.expiresAt) {
      otpStore.delete(email);
      res.status(400).json({ error: 'This OTP has expired. Please request a new code.' });
      return;
    }
    if (record.attempts >= OTP_MAX_ATTEMPTS) {
      otpStore.delete(email);
      res.status(429).json({ error: 'Maximum attempts exceeded. Request a new OTP code.' });
      return;
    }
    record.attempts += 1;
    const candidateHash = hashOtp(email, parsed.data.code);
    if (!safeEqualHex(record.hash, candidateHash)) {
      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - record.attempts);
      res.status(400).json({
        error:
          remaining > 0
            ? `Incorrect code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
            : 'Too many wrong attempts. Request a new OTP code.',
      });
      return;
    }
    otpStore.delete(email);
    res.json({ verified: true, verificationToken: signVerificationToken(email) });
  });

  // ---------------------------------------------------------
  // SMTP Automated Certificate Distribution Routes
  // ---------------------------------------------------------
  app.get('/api/email/status', (_req: Request, res: Response) => {
    const smtp = getSmtpConfig();
    res.json({
      configured: smtp.configured,
      provider: 'smtp',
      host: smtp.host,
      port: smtp.port,
      fromDomain: smtp.from.includes('@') ? smtp.from.split('@')[1] : null,
      webhookConfigured: false,
    });
  });

  app.post('/api/email/send', async (req: Request, res: Response) => {
    const caller = await verifyBearerToken(req);
    if (!caller) {
      res.status(401).json({ error: 'Authentication required. Please sign in again.' });
      return;
    }

    const smtp = getSmtpConfig();
    if (!smtp.configured) {
      res.status(503).json({
        error:
          'SMTP is not configured yet. Add SMTP_USER and SMTP_APP_PASSWORD in AI Studio Settings → Secrets.',
        needsSetup: true,
      });
      return;
    }

    if (!checkTeacherEmailRateLimit(caller.uid)) {
      res.status(429).json({ error: 'Sending rate limit reached. Please pause and retry shortly.' });
      return;
    }

    const parsed = sendCertEmailSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid email payload.' });
      return;
    }

    const d = parsed.data;
    const dedupeKey = `${d.campaignId}:${d.recipientId}`;
    if (!d.isRetry && sentIdempotencyStore.has(dedupeKey)) {
      const prev = sentIdempotencyStore.get(dedupeKey)!;
      res.json({
        ok: true,
        duplicatePrevented: true,
        resendMessageId: prev.resendMessageId,
        status: 'sent',
        sentAt: prev.sentAt,
      });
      return;
    }

    // Safe filename sanitization to prevent header injection
    const safeFilename = d.filename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 140);
    const pdfBuffer = Buffer.from(d.pdfBase64, 'base64');
    if (pdfBuffer.length < 100 || pdfBuffer.length > 8 * 1024 * 1024) {
      res.status(400).json({ error: 'Invalid PDF attachment size.' });
      return;
    }

    const html = buildCertificateEmailHtml({
      recipientName: d.recipientName,
      eventName: d.eventName,
      organization: d.organization,
      certificateId: d.certificateId,
      bodyText: d.body,
      verifyUrl: d.verifyUrl,
      filename: safeFilename,
    });

    try {
      const transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.port === 465,
        auth: { user: smtp.user, pass: smtp.pass },
      });

      const info = await transporter.sendMail({
        from: `"${d.organization.replace(/["<>]/g, '').slice(0, 60) || 'CertiForge 3D'}" <${smtp.from}>`,
        replyTo: smtp.from,
        to: d.recipientEmail,
        subject: d.subject,
        text: `${d.body}\n\nCertificate ID: ${d.certificateId}\nVerify: ${d.verifyUrl}`,
        html,
        attachments: [
          {
            filename: safeFilename,
            content: pdfBuffer,
            contentType: 'application/pdf',
          },
        ],
        headers: {
          'X-CertiForge-Campaign': d.campaignId,
          'X-CertiForge-Certificate': d.certificateId,
          'X-Idempotency-Key': d.idempotencyKey,
        },
      });

      if (Array.isArray(info.rejected) && info.rejected.length > 0) {
        res.status(502).json({
          error: 'The SMTP server rejected this recipient email address.',
        });
        return;
      }

      const messageId = String(info.messageId || d.idempotencyKey).slice(0, 128);
      const sentAt = new Date().toISOString();
      sentIdempotencyStore.set(dedupeKey, { resendMessageId: messageId, sentAt });
      res.json({
        ok: true,
        resendMessageId: messageId,
        status: 'sent', // SMTP accepted != Inbox Delivered
        sentAt,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const errCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      console.error('SMTP certificate send failed:', errCode || msg);
      if (errCode === 'ENOTFOUND' || msg.includes('ENOTFOUND')) {
        res.status(502).json({
          error: 'Invalid SMTP_HOST setting. Set SMTP_HOST to smtp.gmail.com in Settings → Secrets.',
        });
        return;
      }
      if (errCode === 'EAUTH' || msg.includes('535') || msg.toLowerCase().includes('invalid login')) {
        res.status(502).json({
          error: 'SMTP authentication failed. Verify SMTP_USER and SMTP_APP_PASSWORD in Secrets.',
        });
        return;
      }
      res.status(502).json({
        error: 'Could not send certificate email via SMTP. Check your SMTP settings and try again.',
      });
    }
  });

  app.get('/api/email/events', async (req: Request, res: Response) => {
    const caller = await verifyBearerToken(req);
    if (!caller) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const campaignId = String(req.query.campaignId || '').trim();
    if (!campaignId || !/^[a-zA-Z0-9_-]+$/.test(campaignId)) {
      res.status(400).json({ error: 'Valid campaignId is required.' });
      return;
    }
    const list = webhookEventsByCampaign.get(campaignId) || [];
    // Only return events tagged for the authenticated teacher (admins inspect stored Firestore status)
    const scoped = list.filter((e) => !e.teacherId || e.teacherId === caller.uid);
    res.json({ events: scoped });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/.*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CertiForge 3D server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
