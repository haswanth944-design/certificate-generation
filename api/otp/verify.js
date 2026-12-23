import crypto from 'crypto';
import { z } from 'zod';

const verifyOtpSchema = z.object({
  email: z.string().trim().email('Invalid email address.').max(200),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
  challengeToken: z.string().min(10).max(1000).optional(),
  challengeTokens: z.array(z.string().min(10).max(1000)).max(5).optional(),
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

function checkChallengeToken(token, email, code, secret) {
  const parts = token.split('.');
  if (parts.length !== 2) return 'invalid';
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  if (!safeEqualStr(sig, expectedSig)) return 'invalid';
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    if (!decoded.email || !decoded.nonce || !decoded.otpHash || typeof decoded.exp !== 'number') {
      return 'invalid';
    }
    if (decoded.email !== email) return 'invalid';
    if (Date.now() > decoded.exp) return 'expired';
    const candidateHash = crypto
      .createHmac('sha256', secret)
      .update(`${email}:${decoded.nonce}:${code.trim()}`)
      .digest('hex');
    return safeEqualHex(decoded.otpHash, candidateHash) ? 'match' : 'mismatch';
  } catch {
    return 'invalid';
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

  const tokens = [
    ...(parsed.data.challengeToken ? [parsed.data.challengeToken] : []),
    ...(parsed.data.challengeTokens || []),
  ].slice(0, 5);

  if (tokens.length === 0) {
    res.status(400).json({ error: 'No active OTP session found. Click "Resend 6-Digit OTP".' });
    return;
  }

  const secret = getOtpSecret();
  const email = parsed.data.email.toLowerCase().trim();
  const code = parsed.data.code.trim();

  let sawMismatch = false;
  let sawExpired = false;
  for (const tok of tokens) {
    const result = checkChallengeToken(tok, email, code, secret);
    if (result === 'match') {
      const vPayload = Buffer.from(
        JSON.stringify({ email, exp: Date.now() + 15 * 60 * 1000 })
      ).toString('base64url');
      const vSig = crypto.createHmac('sha256', secret).update(vPayload).digest('base64url');
      res.status(200).json({ verified: true, verificationToken: `${vPayload}.${vSig}` });
      return;
    }
    if (result === 'mismatch') sawMismatch = true;
    if (result === 'expired') sawExpired = true;
  }

  if (sawMismatch) {
    res.status(400).json({
      error: 'Incorrect 6-digit verification code. Check the newest CertiForge email in your inbox.',
    });
    return;
  }
  if (sawExpired) {
    res.status(400).json({ error: 'This OTP has expired. Please request a new code.' });
    return;
  }
  res.status(400).json({ error: 'Invalid verification session. Request a fresh OTP code.' });
}
