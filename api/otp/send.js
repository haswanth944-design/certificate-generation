import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { z } from 'zod';

const OTP_TTL_MS = 10 * 60 * 1000;

const sendOtpSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address.').max(200),
  name: z.string().trim().max(120).optional(),
  purpose: z.enum(['signup', 'verify', 'login']).optional(),
});

function getOtpSecret() {
  const explicit = (process.env.OTP_HMAC_SECRET || '').trim();
  if (explicit) return explicit;
  const seed = (process.env.SMTP_APP_PASSWORD || '').trim();
  if (seed) {
    return crypto.createHash('sha256').update(`certiforge-otp:${seed}`).digest('hex');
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
  return { host, port, user, pass, from, configured: Boolean(host && port && user && pass) };
}

function escapeHtml(raw) {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function signOtpChallenge(email, code) {
  const secret = getOtpSecret();
  const nonce = crypto.randomBytes(12).toString('hex');
  const exp = Date.now() + OTP_TTL_MS;
  const otpHash = crypto
    .createHmac('sha256', secret)
    .update(`${email.toLowerCase().trim()}:${nonce}:${code.trim()}`)
    .digest('hex');
  const payload = Buffer.from(
    JSON.stringify({ email: email.toLowerCase().trim(), nonce, exp, otpHash })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function buildOtpEmailHtml(code, name, purposeLabel = 'Email Verification') {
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

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed.' });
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

  const parsed = sendOtpSchema.safeParse(bodyObj);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid request.' });
    return;
  }

  const smtp = getSmtpConfig();
  if (!smtp.configured) {
    res.status(503).json({
      error:
        'SMTP is not configured on Vercel. Check SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_APP_PASSWORD, and SMTP_FROM in Vercel Environment Variables and redeploy.',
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
        error: 'The mail server rejected this recipient address. Verify the email and try again.',
      });
      return;
    }

    res.status(200).json({
      sent: true,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      challengeToken,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const errCode =
      typeof err === 'object' && err !== null && 'code' in err ? String(err.code) : '';
    console.error('Vercel SMTP OTP send failed:', errCode || msg);
    if (errCode === 'ENOTFOUND' || msg.includes('ENOTFOUND')) {
      res.status(502).json({
        error: 'Invalid SMTP_HOST setting. Set SMTP_HOST to smtp.gmail.com in Vercel Environment Variables.',
      });
      return;
    }
    if (errCode === 'EAUTH' || msg.includes('535') || msg.toLowerCase().includes('invalid login')) {
      res.status(502).json({
        error: 'Gmail SMTP login failed. Check SMTP_USER and your 16-character SMTP_APP_PASSWORD.',
      });
      return;
    }
    res.status(502).json({
      error: `SMTP send failed${errCode ? ` (${errCode})` : ''}. Check your Vercel SMTP Environment Variables.`,
    });
  }
}
