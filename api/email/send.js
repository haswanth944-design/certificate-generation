import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { z } from 'zod';

const firebaseProjectId = (process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0838594064')
  .replace(/^["']|["']$/g, '')
  .trim();

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let cachedCerts = null;
let cachedCertsExpiresAt = 0;

async function getGooglePublicCerts(forceRefresh = false) {
  if (!forceRefresh && cachedCerts && Date.now() < cachedCertsExpiresAt) {
    return cachedCerts;
  }
  const resp = await fetch(GOOGLE_CERTS_URL);
  if (!resp.ok) {
    throw new Error(`Failed to fetch Google public keys (${resp.status})`);
  }
  const certs = await resp.json();
  const cacheControl = resp.headers.get('cache-control') || '';
  const match = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = match ? Math.max(60, Number(match[1])) : 3600;
  cachedCerts = certs;
  cachedCertsExpiresAt = Date.now() + maxAgeSec * 1000;
  return certs;
}

async function verifyFirebaseIdToken(idToken, projectId) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw new Error('Malformed token');
  const [headerB64, payloadB64, sigB64] = parts;

  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf-8'));
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Invalid token header');
  }

  let certs = await getGooglePublicCerts(false);
  let cert = certs[header.kid];
  if (!cert) {
    certs = await getGooglePublicCerts(true);
    cert = certs[header.kid];
  }
  if (!cert) {
    throw new Error('Unknown signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = Buffer.from(sigB64, 'base64url');
  if (!verifier.verify(cert, sigBuf)) {
    throw new Error('Invalid token signature');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) throw new Error('Invalid audience');
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Invalid issuer');
  }
  if (typeof payload.sub !== 'string' || !payload.sub) throw new Error('Missing subject');
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) throw new Error('Token expired');
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) {
    throw new Error('Token issued in future');
  }

  return payload;
}

function escapeHtml(raw) {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
  return { host, port, user, pass, from, configured: Boolean(host && port && user && pass) };
}

function buildCertificateEmailHtml(params) {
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

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const rawAuth = req.headers.authorization || req.headers.Authorization || '';
  const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in again.' });
    return;
  }
  const idToken = authHeader.slice(7).trim();
  try {
    await verifyFirebaseIdToken(idToken, firebaseProjectId);
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Invalid token';
    console.error('Firebase token verification failed:', reason);
    res.status(401).json({ error: `Authentication failed (${reason}). Please sign in again.` });
    return;
  }

  const smtp = getSmtpConfig();
  if (!smtp.configured) {
    res.status(503).json({
      error:
        'SMTP is not configured on Vercel yet. Check SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_APP_PASSWORD, and SMTP_FROM.',
      needsSetup: true,
    });
    return;
  }

  let bodyObj = req.body;
  if (typeof bodyObj === 'string') {
    try {
      bodyObj = JSON.parse(bodyObj);
    } catch {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
  }

  const parsed = sendCertEmailSchema.safeParse(bodyObj);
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
      res.status(502).json({ error: 'The SMTP server rejected this recipient email address.' });
      return;
    }

    res.status(200).json({
      ok: true,
      resendMessageId: String(info.messageId || d.idempotencyKey).slice(0, 128),
      status: 'sent',
      sentAt: new Date().toISOString(),
    });
  } catch (err) {
    const errCode =
      typeof err === 'object' && err !== null && 'code' in err ? String(err.code) : '';
    console.error('Vercel SMTP certificate send failed:', errCode || err);
    if (errCode === 'EAUTH') {
      res.status(502).json({
        error: 'SMTP authentication failed. Check SMTP_USER and SMTP_APP_PASSWORD in Vercel.',
      });
      return;
    }
    res.status(502).json({
      error: `Could not send certificate email via SMTP${errCode ? ` (${errCode})` : ''}.`,
    });
  }
}
