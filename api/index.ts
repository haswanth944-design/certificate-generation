import express, { type Request, type Response } from 'express';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { z } from 'zod';

// Initialize stateless Firebase Admin strictly for verifying client ID tokens (no IAM required)
const firebaseProjectId = (process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0838594064').trim();
const adminApp =
  getApps().length > 0
    ? getApp()
    : firebaseProjectId
      ? initializeApp({ projectId: firebaseProjectId })
      : null;

const OTP_TTL_MS = 10 * 60 * 1000;

function getOtpSecret(): string {
  const explicit = (process.env.OTP_HMAC_SECRET || '').trim();
  if (explicit) return explicit;
  const fallbackSeed = (process.env.SMTP_APP_PASSWORD || '').trim();
  if (fallbackSeed) {
    return crypto.createHash('sha256').update(`certiforge-otp:${fallbackSeed}`).digest('hex');
  }
  return crypto.randomBytes(32).toString('hex');
}

function getSmtpConfig() {
  const rawHost = (process.env.SMTP_HOST || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '');
  const user = (process.env.SMTP_USER || '').trim();
  const host = !rawHost || rawHost.includes('@') ? 'smtp.gmail.com' : rawHost;
  const parsedPort = Number(process.env.SMTP_PORT || 465);
  const port =
    Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 465;
  const pass = (process.env.SMTP_APP_PASSWORD || '').replace(/\s+/g, '');
  const rawFrom = (process.env.SMTP_FROM || '').trim();
  const from = rawFrom.includes('@') ? rawFrom : user;
  const configured = Boolean(host && port && user && pass);
  return { host, port, user, pass, from, configured };
}

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function hashOtp(email: string, code: string, nonce: string): string {
  return crypto
    .createHmac('sha256', getOtpSecret())
    .update(`${email.toLowerCase().trim()}:${nonce}:${code.trim()}`)
    .digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length !== bufB.length || bufA.length === 0) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

function safeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Stateless HMAC-signed OTP challenge (works across Vercel serverless cold starts)
function signOtpChallenge(email: string, code: string): string {
  const nonce = crypto.randomBytes(12).toString('hex');
  const exp = Date.now() + OTP_TTL_MS;
  const otpHash = hashOtp(email, code, nonce);
  const payload = Buffer.from(
    JSON.stringify({ email: email.toLowerCase().trim(), nonce, exp, otpHash })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getOtpSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyOtpChallenge(
  token: string,
  email: string,
  code: string
): { ok: boolean; error?: string } {
  const parts = token.split('.');
  if (parts.length !== 2) {
    return { ok: false, error: 'Invalid verification session. Request a new OTP code.' };
  }
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getOtpSecret())
    .update(payload)
    .digest('base64url');
  if (!safeEqualStr(sig, expectedSig)) {
    return { ok: false, error: 'Invalid verification session. Request a new OTP code.' };
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      email?: string;
      nonce?: string;
      exp?: number;
      otpHash?: string;
    };
    if (
      !parsed.email ||
      !parsed.nonce ||
      !parsed.otpHash ||
      typeof parsed.exp !== 'number'
    ) {
      return { ok: false, error: 'Corrupted verification session. Request a new OTP code.' };
    }
    if (parsed.email !== email.toLowerCase().trim()) {
      return { ok: false, error: 'OTP does not match this email address.' };
    }
    if (Date.now() > parsed.exp) {
      return { ok: false, error: 'This OTP has expired. Please request a new code.' };
    }
    const candidateHash = hashOtp(email, code, parsed.nonce);
    if (!safeEqualHex(parsed.otpHash, candidateHash)) {
      return { ok: false, error: 'Incorrect 6-digit verification code. Please try again.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Invalid verification session. Request a new OTP code.' };
  }
}

function signVerificationToken(email: string): string {
  const payload = Buffer.from(
    JSON.stringify({ email: email.toLowerCase().trim(), exp: Date.now() + 15 * 60 * 1000 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getOtpSecret()).update(payload).digest('base64url');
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

async function verifyBearerToken(req: Request): Promise<{ uid: string; email?: string } | null> {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || !adminApp) return null;
  try {
    const decoded = await getAuth(adminApp).verifyIdToken(idToken);
    return { uid: decoded.uid, email: decoded.email };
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
  verifyUrl: z.string().trim().refine((u) => /^https?:\/\//i.test(u), 'Invalid verification URL.'),
  filename: z
    .string()
    .trim()
    .min(5)
    .max(180)
    .refine((f) => f.toLowerCase().endsWith('.pdf'), 'Attachment must be a PDF.'),
  pdfBase64: z.string().min(100).max(6_000_000),
  idempotencyKey: z.string().trim().min(8).max(200),
  isRetry: z.boolean().optional(),
});

const app = express();
app.use(express.json({ limit: '4.5mb' }));

// Health & SMTP status endpoints (no secrets exposed)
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
        'SMTP is not configured on Vercel yet. Add SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_APP_PASSWORD, and SMTP_FROM in Vercel Environment Variables and redeploy.',
      needsSetup: true,
    });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const code = String(crypto.randomInt(100000, 1000000));
  const challengeToken = signOtpChallenge(email, code);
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
      res.status(502).json({
        error: 'The mail server rejected this recipient address. Please verify the email and try again.',
      });
      return;
    }

    res.json({
      sent: true,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      challengeToken,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const errCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    console.error('Vercel SMTP OTP send failed:', errCode || msg);
    if (errCode === 'ENOTFOUND' || msg.includes('ENOTFOUND')) {
      res.status(502).json({
        error: 'Invalid SMTP_HOST setting. Set SMTP_HOST to smtp.gmail.com in Vercel Environment Variables.',
      });
      return;
    }
    if (errCode === 'EAUTH' || msg.includes('535') || msg.toLowerCase().includes('invalid login')) {
      res.status(502).json({
        error: 'Gmail SMTP authentication failed. Check SMTP_USER and your 16-character SMTP_APP_PASSWORD.',
      });
      return;
    }
    res.status(502).json({
      error: 'Could not send OTP email via SMTP. Check your Vercel SMTP Environment Variables.',
    });
  }
});

app.post('/api/otp/verify', (req: Request, res: Response) => {
  const parsed = verifyOtpSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid code.' });
    return;
  }

  if (!parsed.data.challengeToken) {
    res.status(400).json({
      error: 'No active OTP session found. Click "Send 6-Digit OTP" to request a fresh code.',
    });
    return;
  }

  const check = verifyOtpChallenge(
    parsed.data.challengeToken,
    parsed.data.email,
    parsed.data.code
  );
  if (!check.ok) {
    res.status(400).json({ error: check.error || 'Invalid or expired OTP code.' });
    return;
  }

  res.json({ verified: true, verificationToken: signVerificationToken(parsed.data.email) });
});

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
        'SMTP is not configured on Vercel yet. Add SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_APP_PASSWORD, and SMTP_FROM in Vercel Environment Variables.',
      needsSetup: true,
    });
    return;
  }

  const parsed = sendCertEmailSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid email payload.' });
    return;
  }

  const d = parsed.data;
  const safeFilename = d.filename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 140);
  const pdfBuffer = Buffer.from(d.pdfBase64, 'base64');
  if (pdfBuffer.length < 100 || pdfBuffer.length > 4 * 1024 * 1024) {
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
    res.json({
      ok: true,
      resendMessageId: messageId,
      status: 'sent',
      sentAt: new Date().toISOString(),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const errCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    console.error('Vercel SMTP certificate send failed:', errCode || msg);
    if (errCode === 'ENOTFOUND' || msg.includes('ENOTFOUND')) {
      res.status(502).json({
        error: 'Invalid SMTP_HOST setting. Set SMTP_HOST to smtp.gmail.com in Vercel Environment Variables.',
      });
      return;
    }
    if (errCode === 'EAUTH' || msg.includes('535') || msg.toLowerCase().includes('invalid login')) {
      res.status(502).json({
        error: 'SMTP authentication failed. Check SMTP_USER and SMTP_APP_PASSWORD in Vercel.',
      });
      return;
    }
    res.status(502).json({
      error: 'Could not send certificate email via SMTP. Check your SMTP configuration.',
    });
  }
});

app.get('/api/email/events', async (req: Request, res: Response) => {
  const caller = await verifyBearerToken(req);
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  res.json({ events: [], provider: 'smtp' });
});

export default app;
