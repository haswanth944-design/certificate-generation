import crypto from 'crypto';
import { z } from 'zod';

const verifyOtpSchema = z.object({
  email: z.string().trim().email('Invalid email address.').max(200),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
  challengeToken: z.string().min(10).max(1000),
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

function safeEqualStr(a, b) {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function safeEqualHex(a, b) {
  try {
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length !== bufB.length || bufA.length === 0) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

export default function handler(req, res) {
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

  const parsed = verifyOtpSchema.safeParse(bodyObj);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid code.' });
    return;
  }

  const secret = getOtpSecret();
  const parts = parsed.data.challengeToken.split('.');
  if (parts.length !== 2) {
    res.status(400).json({ error: 'Invalid verification session. Click "Send 6-Digit OTP" again.' });
    return;
  }
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  if (!safeEqualStr(sig, expectedSig)) {
    res.status(400).json({ error: 'Invalid verification session. Request a fresh OTP code.' });
    return;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    const email = parsed.data.email.toLowerCase().trim();
    if (!decoded.email || !decoded.nonce || !decoded.otpHash || typeof decoded.exp !== 'number') {
      res.status(400).json({ error: 'Corrupted verification session. Request a fresh OTP code.' });
      return;
    }
    if (decoded.email !== email) {
      res.status(400).json({ error: 'OTP does not match this email address.' });
      return;
    }
    if (Date.now() > decoded.exp) {
      res.status(400).json({ error: 'This OTP has expired. Please request a new code.' });
      return;
    }
    const candidateHash = crypto
      .createHmac('sha256', secret)
      .update(`${email}:${decoded.nonce}:${parsed.data.code.trim()}`)
      .digest('hex');
    if (!safeEqualHex(decoded.otpHash, candidateHash)) {
      res.status(400).json({ error: 'Incorrect 6-digit verification code. Please try again.' });
      return;
    }

    const vPayload = Buffer.from(
      JSON.stringify({ email, exp: Date.now() + 15 * 60 * 1000 })
    ).toString('base64url');
    const vSig = crypto.createHmac('sha256', secret).update(vPayload).digest('base64url');
    res.status(200).json({ verified: true, verificationToken: `${vPayload}.${vSig}` });
  } catch {
    res.status(400).json({ error: 'Invalid verification session. Request a fresh OTP code.' });
  }
}
