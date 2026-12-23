import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { z } from 'zod';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  Mail,
  Palette,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  auth,
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  googleProvider,
  mapAuthError,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  updateProfile,
} from '../firebase.ts';
import { signInWithPopup } from 'firebase/auth';
import { markEmailOtpVerified, syncUserProfile } from '../lib/dbService.ts';
import { BrandMark } from './BrandMark.tsx';
import type { AppRoute, UserProfile } from '../types.ts';

const GoldenStageEnvironment = lazy(() =>
  import('./GoldenStageEnvironment.tsx').then((m) => ({ default: m.GoldenStageEnvironment }))
);

export type AuthPageMode =
  | 'login'
  | 'signup'
  | 'forgot-password'
  | 'verify-email'
  | 'pending-approval';

interface AuthPagesProps {
  mode: AuthPageMode;
  user: UserProfile | null;
  onNavigate: (route: AppRoute) => void;
  onAuthComplete: (profile: UserProfile, target?: AppRoute) => void;
  onSignOut: () => void;
}

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
  password: z.string().min(1, 'Please enter your password.'),
});

const signupSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(120),
    email: z.string().trim().email('Please enter a valid email address.'),
    phone: z
      .string()
      .trim()
      .refine((v) => v === '' || /^[+\d\s()-]{7,24}$/.test(v), 'Enter a valid phone number.'),
    organization: z.string().trim().max(160),
    requestedRole: z.enum(['teacher', 'designer']),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .regex(/[A-Z]/, 'Include at least one uppercase letter.')
      .regex(/[a-z]/, 'Include at least one lowercase letter.')
      .regex(/[0-9]/, 'Include at least one number.'),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

const forgotSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
});

function resolvePostAuthRoute(profile: UserProfile, isEmailVerified: boolean): AppRoute {
  if (!isEmailVerified) return { view: 'verify-email' };
  if (profile.role !== 'admin' && profile.accountStatus && profile.accountStatus !== 'active') {
    return { view: 'pending-approval' };
  }
  return { view: 'dashboard' };
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.5 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12S6.8 21.5 12 21.5c5.5 0 9.1-3.9 9.1-9.3 0-.6-.1-1.1-.2-1.6H12z"
      />
      <path
        fill="#34A853"
        d="M3.7 7.6l3.2 2.3C7.7 7.9 9.7 6.5 12 6.5c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.5 14.6 2.5 12 2.5c-3.7 0-6.8 2.1-8.3 5.1z"
      />
      <path
        fill="#FBBC05"
        d="M12 21.5c2.5 0 4.6-.8 6.1-2.3l-2.8-2.3c-.8.5-1.9.9-3.3.9-2.5 0-4.6-1.7-5.4-4l-3.2 2.5c1.5 3 4.7 5.2 8.6 5.2z"
      />
      <path
        fill="#4285F4"
        d="M21.1 12.2c0-.6-.1-1.1-.2-1.6H12v3.9h5.5c-.3 1.2-1 2.2-1.9 2.9l2.8 2.3c1.6-1.5 2.7-3.8 2.7-7.5z"
      />
    </svg>
  );
}

export function AuthPages({
  mode,
  user,
  onNavigate,
  onAuthComplete,
  onSignOut,
}: AuthPagesProps) {
  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Signup state
  const [fullName, setFullName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [organization, setOrganization] = useState('');
  const [requestedRole, setRequestedRole] = useState<'teacher' | 'designer'>('teacher');
  const [signupPassword, setSignupPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);

  // Forgot password state
  const [resetEmail, setResetEmail] = useState('');
  const [resetSent, setResetSent] = useState(false);

  // Verify email OTP state
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [otpSentOnce, setOtpSentOnce] = useState(false);
  const [otpChallengeToken, setOtpChallengeToken] = useState<string>('');

  const readStoredTokens = (emailKey: string): string[] => {
    try {
      const raw = sessionStorage.getItem(`cf_otp_tokens:${emailKey}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed)
        ? parsed.filter((t): t is string => typeof t === 'string').slice(0, 5)
        : [];
    } catch {
      return [];
    }
  };

  const storeChallengeToken = (emailKey: string, token: string) => {
    setOtpChallengeToken(token);
    try {
      const next = [token, ...readStoredTokens(emailKey).filter((t) => t !== token)].slice(0, 5);
      sessionStorage.setItem(`cf_otp_tokens:${emailKey}`, JSON.stringify(next));
      sessionStorage.setItem(`cf_otp_last_sent:${emailKey}`, String(Date.now()));
    } catch {
      // ignore storage errors
    }
  };

  // Shared state
  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const requestSmtpOtp = async (
    email: string,
    name?: string,
    purpose: 'signup' | 'verify' | 'login' = 'verify'
  ): Promise<{ ok: boolean; error?: string; retryAfter?: number }> => {
    const emailKey = email.trim().toLowerCase();
    try {
      const res = await fetch('/api/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailKey, name, purpose }),
      });
      const rawText = await res.text();
      let data: {
        sent?: boolean;
        challengeToken?: string;
        error?: string;
        retryAfter?: number;
      } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        data = {};
      }
      if (!res.ok) {
        return {
          ok: false,
          error:
            data.error ||
            (res.status === 404 || res.status === 405
              ? `OTP API endpoint missing on this deployment (HTTP ${res.status}). Push latest api/ files and redeploy.`
              : `OTP server returned HTTP ${res.status}. ${rawText ? rawText.replace(/<[^>]*>/g, '').trim().slice(0, 140) : 'Check Vercel Function Logs.'}`),
          retryAfter: data.retryAfter,
        };
      }
      if (data.challengeToken) {
        storeChallengeToken(emailKey, data.challengeToken);
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error while reaching the OTP server.' };
    }
  };

  const autoSentForRef = useRef<string | null>(null);

  useEffect(() => {
    setFieldErrors({});
    if (mode !== 'verify-email') {
      setError(null);
      setVerifyNotice(null);
      setOtpDigits(['', '', '', '', '', '']);
      setOtpSentOnce(false);
      setOtpChallengeToken('');
      autoSentForRef.current = null;
    }
    if (mode !== 'forgot-password') setResetSent(false);
  }, [mode]);

  useEffect(() => {
    if (mode !== 'verify-email' || otpSentOnce) return;
    const targetEmail = (auth.currentUser?.email || user?.email || '').trim().toLowerCase();
    if (!targetEmail || autoSentForRef.current === targetEmail) return;

    // Prevent duplicate auto-sends on page refresh / StrictMode remount within 30s
    try {
      const last = Number(sessionStorage.getItem(`cf_otp_last_sent:${targetEmail}`) || '0');
      const ageMs = Date.now() - last;
      if (last > 0 && ageMs < 60_000 && readStoredTokens(targetEmail).length > 0) {
        autoSentForRef.current = targetEmail;
        setOtpSentOnce(true);
        setResendCooldown(Math.max(0, Math.ceil((30_000 - ageMs) / 1000)));
        setVerifyNotice('Enter the 6-digit verification code sent to your email.');
        return;
      }
    } catch {
      // ignore storage errors
    }

    autoSentForRef.current = targetEmail;
    let cancelled = false;
    (async () => {
      setSubmitting(true);
      const sendRes = await requestSmtpOtp(targetEmail, user?.displayName, 'verify');
      if (cancelled) return;
      if (sendRes.ok) {
        setOtpSentOnce(true);
        setResendCooldown(30);
        setVerifyNotice('A 6-digit verification code has been sent to your email.');
      } else if (sendRes.retryAfter) {
        setOtpSentOnce(true);
        setResendCooldown(sendRes.retryAfter);
        setVerifyNotice('A code was just sent. Check your inbox or wait to resend.');
      } else if (sendRes.error) {
        setError(sendRes.error);
      }
      setSubmitting(false);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, user?.email, otpSentOnce]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [resendCooldown]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    const parsed = loginSchema.safeParse({ email: loginEmail, password: loginPassword });
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      parsed.error.issues.forEach((i) => {
        const key = String(i.path[0] || 'form');
        if (!errs[key]) errs[key] = i.message;
      });
      setFieldErrors(errs);
      return;
    }

    setSubmitting(true);
    try {
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
      const cred = await signInWithEmailAndPassword(
        auth,
        parsed.data.email,
        parsed.data.password
      );
      const profile = await syncUserProfile(cred.user);
      const isVerified = Boolean(cred.user.emailVerified || profile.emailVerified);
      if (!isVerified) {
        const sendRes = await requestSmtpOtp(
          cred.user.email || parsed.data.email,
          profile.displayName,
          'login'
        );
        if (sendRes.ok) {
          setOtpSentOnce(true);
          setResendCooldown(30);
          setVerifyNotice('A 6-digit verification code has been sent to your email.');
        } else if (sendRes.error) {
          setError(sendRes.error);
        }
      }
      onAuthComplete(profile, resolvePostAuthRoute(profile, isVerified));
    } catch (err) {
      const msg = mapAuthError(err);
      if (msg) setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    const parsed = signupSchema.safeParse({
      fullName,
      email: signupEmail,
      phone,
      organization,
      requestedRole,
      password: signupPassword,
      confirmPassword,
    });
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      parsed.error.issues.forEach((i) => {
        const key = String(i.path[0] || 'form');
        if (!errs[key]) errs[key] = i.message;
      });
      setFieldErrors(errs);
      return;
    }

    setSubmitting(true);
    try {
      await setPersistence(auth, browserLocalPersistence);
      const cred = await createUserWithEmailAndPassword(
        auth,
        parsed.data.email,
        parsed.data.password
      );
      await updateProfile(cred.user, { displayName: parsed.data.fullName });
      const profile = await syncUserProfile(
        {
          uid: cred.user.uid,
          email: cred.user.email,
          displayName: parsed.data.fullName,
          photoURL: cred.user.photoURL,
          emailVerified: cred.user.emailVerified,
        },
        {
          fullName: parsed.data.fullName,
          phone: parsed.data.phone,
          organization: parsed.data.organization,
          requestedRole: parsed.data.requestedRole,
        }
      );
      const sendRes = await requestSmtpOtp(
        parsed.data.email,
        parsed.data.fullName,
        'signup'
      );
      if (sendRes.ok) {
        setOtpSentOnce(true);
        setResendCooldown(30);
        setVerifyNotice('We sent a 6-digit verification code to your email via SMTP.');
      } else if (sendRes.error) {
        setVerifyNotice(sendRes.error);
      }
      onAuthComplete(profile, { view: 'verify-email' });
    } catch (err) {
      const msg = mapAuthError(err);
      if (msg) setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleAuth = async () => {
    setError(null);
    setGoogleBusy(true);
    try {
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
      const cred = await signInWithPopup(auth, googleProvider);
      const meta =
        mode === 'signup'
          ? {
              fullName: fullName.trim() || cred.user.displayName || undefined,
              phone: phone.trim() || undefined,
              organization: organization.trim() || undefined,
              requestedRole,
            }
          : undefined;
      const profile = await syncUserProfile(cred.user, meta);
      onAuthComplete(profile, resolvePostAuthRoute(profile, cred.user.emailVerified));
    } catch (err) {
      const msg = mapAuthError(err);
      if (msg) setError(msg);
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    const parsed = forgotSchema.safeParse({ email: resetEmail });
    if (!parsed.success) {
      setFieldErrors({ email: parsed.error.issues[0]?.message || 'Invalid email.' });
      return;
    }

    setSubmitting(true);
    try {
      await sendPasswordResetEmail(auth, parsed.data.email);
      setResetSent(true);
    } catch (err) {
      const msg = mapAuthError(err);
      if (msg) setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendOtp = async () => {
    const email = auth.currentUser?.email || user?.email;
    if (!email || resendCooldown > 0) return;
    setError(null);
    setVerifyNotice(null);
    setSubmitting(true);
    try {
      const res = await requestSmtpOtp(email, user?.displayName, 'verify');
      if (!res.ok) {
        if (res.retryAfter) setResendCooldown(res.retryAfter);
        setError(res.error || 'Could not send OTP code.');
        return;
      }
      setOtpSentOnce(true);
      setOtpDigits(['', '', '', '', '', '']);
      setResendCooldown(30);
      setVerifyNotice('A new 6-digit verification code was sent to your inbox.');
      otpRefs.current[0]?.focus();
    } finally {
      setSubmitting(false);
    }
  };

  const handleOtpDigitChange = (index: number, raw: string) => {
    const digitsOnly = raw.replace(/\D/g, '');
    if (digitsOnly.length > 1) {
      const next = ['', '', '', '', '', ''];
      digitsOnly.slice(0, 6).split('').forEach((ch, idx) => {
        next[idx] = ch;
      });
      setOtpDigits(next);
      const focusIdx = Math.min(digitsOnly.length, 5);
      otpRefs.current[focusIdx]?.focus();
      return;
    }
    const next = [...otpDigits];
    next[index] = digitsOnly;
    setOtpDigits(next);
    if (digitsOnly && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  const handleVerifyOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = auth.currentUser?.email || user?.email;
    const uid = auth.currentUser?.uid || user?.uid;
    const code = otpDigits.join('');
    if (!email || !uid) {
      onNavigate({ view: 'login' });
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      setError('Please enter all 6 digits of your verification code.');
      return;
    }

    setError(null);
    setVerifyNotice(null);
    setSubmitting(true);
    try {
      const emailKey = email.trim().toLowerCase();
      const storedTokens = readStoredTokens(emailKey);
      const allTokens = Array.from(
        new Set([...(otpChallengeToken ? [otpChallengeToken] : []), ...storedTokens])
      ).slice(0, 5);
      const res = await fetch('/api/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: emailKey,
          code,
          ...(allTokens[0] ? { challengeToken: allTokens[0] } : {}),
          ...(allTokens.length > 0 ? { challengeTokens: allTokens } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        verified?: boolean;
        error?: string;
      };
      if (!res.ok || !data.verified) {
        setError(data.error || 'Invalid or expired OTP code.');
        return;
      }

      try {
        sessionStorage.removeItem(`cf_otp_tokens:${emailKey}`);
        sessionStorage.removeItem(`cf_otp_last_sent:${emailKey}`);
      } catch {
        // ignore storage errors
      }
      await markEmailOtpVerified(uid);
      const updatedProfile: UserProfile = {
        ...(user as UserProfile),
        emailVerified: true,
      };
      onAuthComplete(updatedProfile, resolvePostAuthRoute(updatedProfile, true));
    } catch (err) {
      const msg = mapAuthError(err);
      if (msg) setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefreshApprovalStatus = async () => {
    if (!auth.currentUser) {
      onNavigate({ view: 'login' });
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const profile = await syncUserProfile(auth.currentUser);
      const isVerified = Boolean(auth.currentUser.emailVerified || profile.emailVerified);
      onAuthComplete(profile, resolvePostAuthRoute(profile, isVerified));
      if (profile.accountStatus === 'pending') {
        setVerifyNotice('Your account is still awaiting administrator review.');
      }
    } catch (err) {
      const msg = mapAuthError(err);
      if (msg) setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const passwordChecks = [
    { label: '8+ characters', ok: signupPassword.length >= 8 },
    { label: 'Uppercase letter', ok: /[A-Z]/.test(signupPassword) },
    { label: 'Lowercase letter', ok: /[a-z]/.test(signupPassword) },
    { label: 'Number', ok: /[0-9]/.test(signupPassword) },
  ];

  const inputCls =
    'w-full px-3.5 py-2.5 rounded-xl bg-[#0A0705] border border-[#D4AF37]/25 text-sm text-[#F8F5ED] placeholder-[#6E675F] focus:border-[#F5D47A] focus:outline-none transition-colors';

  return (
    <div className="min-h-screen w-full relative overflow-x-hidden bg-[#090604] text-[#F8F5ED] flex flex-col">
      {/* Unified Animated 3D Golden Award Stage Backdrop */}
      <div className="fixed inset-0 z-0 pointer-events-none">
        <Suspense fallback={<div className="w-full h-full bg-[#090604]" />}>
          <GoldenStageEnvironment variant="backdrop" />
        </Suspense>
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 75% 75% at 50% 48%, rgba(9,6,4,0.28) 0%, rgba(9,6,4,0.82) 100%)',
          }}
        />
      </div>

      {/* Top Minimal Header */}
      <header className="relative z-10 h-16 px-6 md:px-10 flex items-center justify-between max-w-[1380px] w-full mx-auto">
        <button
          onClick={() => onNavigate({ view: 'landing' })}
          className="inline-flex items-center gap-2.5 font-display text-lg font-semibold text-[#F8F5ED] hover:text-[#F5D47A] transition-colors cursor-pointer"
        >
          <BrandMark className="w-7 h-7" />
          <span>CertiForge 3D</span>
        </button>

        <button
          onClick={() => onNavigate({ view: 'landing' })}
          className="inline-flex items-center gap-1.5 text-xs text-[#CFC8BC] hover:text-[#F5D47A] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Home
        </button>
      </header>

      {/* Main Centered Obsidian Card (no backdrop-blur over WebGL) */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-8 md:py-12">
        <motion.div
          key={mode}
          initial={{ opacity: 0, y: 16, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className={`w-full rounded-3xl border border-[#D4AF37]/30 bg-[#0F0B08]/92 shadow-[0_32px_90px_-24px_rgba(0,0,0,0.92)] p-7 sm:p-9 ${
            mode === 'signup' ? 'max-w-xl' : 'max-w-md'
          }`}
        >
          {/* LOGIN */}
          {mode === 'login' && (
            <div className="space-y-6">
              <div>
                <p className="text-[11px] uppercase tracking-[0.22em] text-[#D4AF37] font-medium mb-2">
                  Secure Access
                </p>
                <h1 className="font-display text-3xl font-semibold text-[#F8F5ED]">
                  Sign in to <span className="text-gold-gradient">CertiForge</span>
                </h1>
                <p className="text-xs text-[#A6A09A] mt-1.5">
                  Enter your credentials to access your authorized workspace.
                </p>
              </div>

              {error && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-950/50 border border-rose-500/35 text-xs text-rose-200 leading-relaxed">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleLoginSubmit} className="space-y-4" noValidate>
                <div>
                  <label className="block text-xs text-[#CFC8BC] mb-1.5">Email Address</label>
                  <input
                    type="email"
                    autoComplete="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="you@institution.edu"
                    className={inputCls}
                  />
                  {fieldErrors.email && (
                    <p className="text-[11px] text-rose-300 mt-1">{fieldErrors.email}</p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs text-[#CFC8BC]">Password</label>
                    <button
                      type="button"
                      onClick={() => onNavigate({ view: 'forgot-password' })}
                      className="text-[11px] text-[#F5D47A] hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={showLoginPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Enter your password"
                      className={`${inputCls} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((v) => !v)}
                      aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#A6A09A] hover:text-[#F5D47A] cursor-pointer"
                    >
                      {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {fieldErrors.password && (
                    <p className="text-[11px] text-rose-300 mt-1">{fieldErrors.password}</p>
                  )}
                </div>

                <label className="flex items-center gap-2 text-xs text-[#CFC8BC] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="accent-[#D4AF37] rounded cursor-pointer"
                  />
                  Remember this session
                </label>

                <button
                  type="submit"
                  disabled={submitting || googleBusy}
                  className="btn-gold w-full py-3 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      Sign In
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>

              <div className="relative flex items-center justify-center">
                <div className="w-full border-t border-[#F8F5ED]/10" />
                <span className="absolute bg-[#0F0B08] px-3 text-[11px] text-[#A6A09A] uppercase tracking-wider">
                  Or continue with
                </span>
              </div>

              <button
                type="button"
                onClick={handleGoogleAuth}
                disabled={submitting || googleBusy}
                className="w-full py-2.5 px-4 rounded-xl border border-[#D4AF37]/30 bg-[#14100C] hover:border-[#F5D47A] hover:bg-[#1C1610] text-sm font-medium text-[#F8F5ED] inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                {googleBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <GoogleIcon />}
                Continue with Google
              </button>

              <p className="text-center text-xs text-[#A6A09A]">
                New to CertiForge 3D?{' '}
                <button
                  type="button"
                  onClick={() => onNavigate({ view: 'signup' })}
                  className="text-[#F5D47A] font-medium hover:underline cursor-pointer"
                >
                  Create an account
                </button>
              </p>
            </div>
          )}

          {/* SIGNUP */}
          {mode === 'signup' && (
            <div className="space-y-5">
              <div>
                <p className="text-[11px] uppercase tracking-[0.22em] text-[#D4AF37] font-medium mb-2">
                  Create Account
                </p>
                <h1 className="font-display text-3xl font-semibold text-[#F8F5ED]">
                  Join <span className="text-gold-gradient">CertiForge 3D</span>
                </h1>
                <p className="text-xs text-[#A6A09A] mt-1.5">
                  Register as a Teacher for instant issuance access, or apply for Designer Studio
                  approval.
                </p>
              </div>

              {error && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-950/50 border border-rose-500/35 text-xs text-rose-200 leading-relaxed">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSignupSubmit} className="space-y-4" noValidate>
                {/* Role selector (NO Admin option) */}
                <div>
                  <label className="block text-xs text-[#CFC8BC] mb-2">Account Type</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setRequestedRole('teacher')}
                      className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                        requestedRole === 'teacher'
                          ? 'border-[#F5D47A] bg-[#D4AF37]/12'
                          : 'border-[#F8F5ED]/12 bg-[#0A0705] hover:border-[#D4AF37]/40'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#F8F5ED]">
                        <UserCheck className="w-4 h-4 text-[#F5D47A]" />
                        Teacher
                      </div>
                      <p className="text-[11px] text-[#A6A09A] mt-1">
                        Issue bulk PDFs immediately after email verification.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setRequestedRole('designer')}
                      className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                        requestedRole === 'designer'
                          ? 'border-[#F5D47A] bg-[#D4AF37]/12'
                          : 'border-[#F8F5ED]/12 bg-[#0A0705] hover:border-[#D4AF37]/40'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#F8F5ED]">
                        <Palette className="w-4 h-4 text-[#F5D47A]" />
                        Designer
                      </div>
                      <p className="text-[11px] text-[#A6A09A] mt-1">
                        Create templates. Requires Admin approval before access.
                      </p>
                    </button>
                  </div>
                  <p className="text-[11px] text-[#8A8279] mt-2">
                    Admin accounts are provisioned automatically for authorized administrators and
                    assigned by an existing Admin inside Users &amp; Roles.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-[#CFC8BC] mb-1.5">Full Name</label>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Dr. Ananya Rao"
                      className={inputCls}
                    />
                    {fieldErrors.fullName && (
                      <p className="text-[11px] text-rose-300 mt-1">{fieldErrors.fullName}</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs text-[#CFC8BC] mb-1.5">
                      Phone Number <span className="text-[#6E675F]">(optional)</span>
                    </label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98765 43210"
                      className={inputCls}
                    />
                    {fieldErrors.phone && (
                      <p className="text-[11px] text-rose-300 mt-1">{fieldErrors.phone}</p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-[#CFC8BC] mb-1.5">Email Address</label>
                    <input
                      type="email"
                      autoComplete="email"
                      value={signupEmail}
                      onChange={(e) => setSignupEmail(e.target.value)}
                      placeholder="name@institution.edu"
                      className={inputCls}
                    />
                    {fieldErrors.email && (
                      <p className="text-[11px] text-rose-300 mt-1">{fieldErrors.email}</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs text-[#CFC8BC] mb-1.5">
                      Organization <span className="text-[#6E675F]">(optional)</span>
                    </label>
                    <input
                      type="text"
                      value={organization}
                      onChange={(e) => setOrganization(e.target.value)}
                      placeholder="LBRCE Department"
                      className={inputCls}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-[#CFC8BC] mb-1.5">Password</label>
                    <div className="relative">
                      <input
                        type={showSignupPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={signupPassword}
                        onChange={(e) => setSignupPassword(e.target.value)}
                        placeholder="Create strong password"
                        className={`${inputCls} pr-10`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowSignupPassword((v) => !v)}
                        aria-label={showSignupPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#A6A09A] hover:text-[#F5D47A] cursor-pointer"
                      >
                        {showSignupPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                    {fieldErrors.password && (
                      <p className="text-[11px] text-rose-300 mt-1">{fieldErrors.password}</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs text-[#CFC8BC] mb-1.5">Confirm Password</label>
                    <input
                      type={showSignupPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repeat password"
                      className={inputCls}
                    />
                    {fieldErrors.confirmPassword && (
                      <p className="text-[11px] text-rose-300 mt-1">{fieldErrors.confirmPassword}</p>
                    )}
                  </div>
                </div>

                {signupPassword.length > 0 && (
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 px-3 py-2.5 rounded-xl bg-[#0A0705] border border-[#F8F5ED]/8">
                    {passwordChecks.map((c) => (
                      <span
                        key={c.label}
                        className={`inline-flex items-center gap-1.5 text-[11px] ${
                          c.ok ? 'text-emerald-400' : 'text-[#7F7870]'
                        }`}
                      >
                        <Check className={`w-3 h-3 ${c.ok ? 'opacity-100' : 'opacity-30'}`} />
                        {c.label}
                      </span>
                    ))}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || googleBusy}
                  className="btn-gold w-full py-3 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      {requestedRole === 'designer'
                        ? 'Apply as Designer'
                        : 'Create Teacher Account'}
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>

              <div className="relative flex items-center justify-center">
                <div className="w-full border-t border-[#F8F5ED]/10" />
                <span className="absolute bg-[#0F0B08] px-3 text-[11px] text-[#A6A09A] uppercase tracking-wider">
                  Or sign up with
                </span>
              </div>

              <button
                type="button"
                onClick={handleGoogleAuth}
                disabled={submitting || googleBusy}
                className="w-full py-2.5 px-4 rounded-xl border border-[#D4AF37]/30 bg-[#14100C] hover:border-[#F5D47A] hover:bg-[#1C1610] text-sm font-medium text-[#F8F5ED] inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                {googleBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <GoogleIcon />}
                Continue with Google
              </button>

              <p className="text-center text-xs text-[#A6A09A]">
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => onNavigate({ view: 'login' })}
                  className="text-[#F5D47A] font-medium hover:underline cursor-pointer"
                >
                  Sign in
                </button>
              </p>
            </div>
          )}

          {/* FORGOT PASSWORD */}
          {mode === 'forgot-password' && (
            <div className="space-y-6">
              <div>
                <p className="text-[11px] uppercase tracking-[0.22em] text-[#D4AF37] font-medium mb-2">
                  Account Recovery
                </p>
                <h1 className="font-display text-3xl font-semibold text-[#F8F5ED]">
                  Reset your <span className="text-gold-gradient">password</span>
                </h1>
                <p className="text-xs text-[#A6A09A] mt-1.5">
                  We will send a secure password reset link to your registered email.
                </p>
              </div>

              {error && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-950/50 border border-rose-500/35 text-xs text-rose-200">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                  <span>{error}</span>
                </div>
              )}

              {resetSent ? (
                <div className="p-4 rounded-2xl bg-emerald-950/35 border border-emerald-500/35 space-y-2 text-xs">
                  <div className="flex items-center gap-2 text-emerald-300 font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    Reset link sent
                  </div>
                  <p className="text-[#CFC8BC] leading-relaxed">
                    Check <strong className="text-[#F8F5ED]">{resetEmail}</strong> for instructions
                    to choose a new password.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleForgotSubmit} className="space-y-4" noValidate>
                  <div>
                    <label className="block text-xs text-[#CFC8BC] mb-1.5">Email Address</label>
                    <input
                      type="email"
                      autoComplete="email"
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="you@institution.edu"
                      className={inputCls}
                    />
                    {fieldErrors.email && (
                      <p className="text-[11px] text-rose-300 mt-1">{fieldErrors.email}</p>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="btn-gold w-full py-3 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Send Reset Link'}
                  </button>
                </form>
              )}

              <button
                type="button"
                onClick={() => onNavigate({ view: 'login' })}
                className="w-full inline-flex items-center justify-center gap-1.5 text-xs text-[#CFC8BC] hover:text-[#F5D47A] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Sign In
              </button>
            </div>
          )}

          {/* VERIFY EMAIL (SMTP 6-DIGIT OTP) */}
          {mode === 'verify-email' && (
            <form onSubmit={handleVerifyOtpSubmit} className="space-y-6 text-center">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#D4AF37]/15 border border-[#D4AF37]/35 flex items-center justify-center text-[#F5D47A]">
                <Mail className="w-7 h-7" />
              </div>

              <div>
                <p className="text-[11px] uppercase tracking-[0.22em] text-[#D4AF37] font-medium mb-2">
                  SMTP OTP Verification
                </p>
                <h1 className="font-display text-3xl font-semibold text-[#F8F5ED]">
                  Enter verification code
                </h1>
                <p className="text-xs text-[#A6A09A] mt-2 leading-relaxed">
                  Enter the 6-digit code sent via SMTP to{' '}
                  <strong className="text-[#F8F5ED]">
                    {auth.currentUser?.email || user?.email || 'your email address'}
                  </strong>
                  . Codes expire after 10 minutes.
                </p>
              </div>

              {error && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-950/50 border border-rose-500/35 text-xs text-rose-200 text-left">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                  <span>{error}</span>
                </div>
              )}

              {verifyNotice && (
                <div className="p-3 rounded-xl bg-[#D4AF37]/10 border border-[#D4AF37]/30 text-xs text-[#F5D47A]">
                  {verifyNotice}
                </div>
              )}

              {/* 6-digit auto-advancing OTP inputs */}
              <div className="flex items-center justify-center gap-2 sm:gap-2.5">
                {otpDigits.map((digit, idx) => (
                  <input
                    key={idx}
                    ref={(el) => {
                      otpRefs.current[idx] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                    maxLength={6}
                    value={digit}
                    aria-label={`OTP digit ${idx + 1}`}
                    onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                    className="w-11 h-13 sm:w-12 sm:h-14 rounded-xl bg-[#0A0705] border border-[#D4AF37]/35 focus:border-[#F5D47A] focus:outline-none text-center font-mono text-xl font-bold text-[#F5D47A] transition-colors"
                  />
                ))}
              </div>

              <div className="space-y-3">
                <button
                  type="submit"
                  disabled={submitting || otpDigits.join('').length !== 6}
                  className="btn-gold w-full py-3 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      Verify OTP Code
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleSendOtp}
                  disabled={submitting || resendCooldown > 0}
                  className="w-full py-2.5 px-4 rounded-xl border border-[#D4AF37]/30 text-xs font-medium text-[#F5D47A] hover:bg-[#D4AF37]/10 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {resendCooldown > 0
                    ? `Resend OTP in ${resendCooldown}s`
                    : otpSentOnce
                      ? 'Resend 6-Digit OTP'
                      : 'Send 6-Digit OTP'}
                </button>

                <p className="text-[11px] text-[#8A8279] leading-relaxed">
                  Don&apos;t see it? Check your <strong className="text-[#CFC8BC]">Spam</strong>,{' '}
                  <strong className="text-[#CFC8BC]">Junk</strong>, or{' '}
                  <strong className="text-[#CFC8BC]">Promotions</strong> folder—some college
                  mail servers delay or filter automated codes.
                </p>
              </div>

              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 text-xs text-[#A6A09A] hover:text-rose-300 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </form>
          )}

          {/* PENDING / REJECTED / SUSPENDED APPROVAL */}
          {mode === 'pending-approval' && (
            <div className="space-y-6 text-center">
              {user?.accountStatus === 'rejected' ? (
                <>
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-300">
                    <XCircle className="w-7 h-7" />
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.22em] text-rose-300 font-medium mb-2">
                      Application Declined
                    </p>
                    <h1 className="font-display text-3xl font-semibold text-[#F8F5ED]">
                      Access not approved
                    </h1>
                    <p className="text-xs text-[#A6A09A] mt-2 leading-relaxed">
                      Your Designer account request for{' '}
                      <strong className="text-[#F8F5ED]">{user.email}</strong> was declined by an
                      administrator. Contact your institution admin for further assistance.
                    </p>
                  </div>
                </>
              ) : user?.accountStatus === 'suspended' ? (
                <>
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-300">
                    <ShieldAlert className="w-7 h-7" />
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.22em] text-amber-300 font-medium mb-2">
                      Account Suspended
                    </p>
                    <h1 className="font-display text-3xl font-semibold text-[#F8F5ED]">
                      Workspace access paused
                    </h1>
                    <p className="text-xs text-[#A6A09A] mt-2 leading-relaxed">
                      Your account ({user.email}) is currently suspended. Please contact your
                      CertiForge administrator to restore access.
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-[#D4AF37]/15 border border-[#D4AF37]/35 flex items-center justify-center text-[#F5D47A]">
                    <Clock className="w-7 h-7" />
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.22em] text-[#D4AF37] font-medium mb-2">
                      Awaiting Admin Approval
                    </p>
                    <h1 className="font-display text-3xl font-semibold text-[#F8F5ED]">
                      Designer review in progress
                    </h1>
                    <p className="text-xs text-[#A6A09A] mt-2 leading-relaxed">
                      Thank you, <strong className="text-[#F8F5ED]">{user?.displayName}</strong>.
                      Your email is verified and your request for{' '}
                      <strong className="text-[#F5D47A]">Designer Studio</strong> access is pending
                      review by an administrator.
                    </p>
                  </div>
                </>
              )}

              {verifyNotice && (
                <div className="p-3 rounded-xl bg-[#D4AF37]/10 border border-[#D4AF37]/30 text-xs text-[#F5D47A]">
                  {verifyNotice}
                </div>
              )}

              <div className="space-y-3">
                <button
                  type="button"
                  onClick={handleRefreshApprovalStatus}
                  disabled={submitting}
                  className="btn-gold w-full py-3 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <RefreshCw className="w-4 h-4" />
                      Refresh Status
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={onSignOut}
                  className="w-full py-2.5 px-4 rounded-xl border border-[#F8F5ED]/15 text-xs text-[#CFC8BC] hover:text-rose-300 hover:border-rose-500/35 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out
                </button>
              </div>
            </div>
          )}
        </motion.div>
      </main>
    </div>
  );
}
