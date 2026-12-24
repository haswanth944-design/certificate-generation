import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import { auth, testFirestoreConnection } from './firebase.ts';
import { syncUserProfile } from './lib/dbService.ts';
import type { AppRoute, CertificateTemplate, UserProfile } from './types.ts';
import { LandingPage } from './components/LandingPage.tsx';
import { DashboardShell } from './components/DashboardShell.tsx';
import { CertificateDesigner } from './components/CertificateDesigner.tsx';
import { VerifyPage } from './components/VerifyPage.tsx';
import { AuthPages } from './components/AuthPages.tsx';
import { BrandMark } from './components/BrandMark.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';

function parseHashRoute(): AppRoute {
  if (typeof window === 'undefined') return { view: 'landing' };
  const pathname = window.location.pathname || '/';
  if (pathname.startsWith('/verify/')) {
    const certId = decodeURIComponent(pathname.replace('/verify/', '').split('/')[0].split('?')[0]);
    if (certId) return { view: 'verify', certificateId: certId };
  }
  if (pathname === '/verify') return { view: 'verify' };
  const hash = window.location.hash.replace(/^#/, '');
  if (hash.startsWith('/verify/')) {
    const certId = decodeURIComponent(hash.replace('/verify/', '').split('?')[0]);
    return { view: 'verify', certificateId: certId };
  }
  if (hash === '/verify') return { view: 'verify' };
  if (hash === '/login') return { view: 'login' };
  if (hash === '/signup') return { view: 'signup' };
  if (hash === '/forgot-password') return { view: 'forgot-password' };
  if (hash === '/verify-email') return { view: 'verify-email' };
  if (hash === '/pending-approval') return { view: 'pending-approval' };
  if (hash === '/designer') return { view: 'designer' };
  if (hash === '/dashboard') return { view: 'dashboard' };
  return { view: 'landing' };
}

function routeToHash(next: AppRoute): string {
  switch (next.view) {
    case 'landing':
      return '';
    case 'login':
      return '/login';
    case 'signup':
      return '/signup';
    case 'forgot-password':
      return '/forgot-password';
    case 'verify-email':
      return '/verify-email';
    case 'pending-approval':
      return '/pending-approval';
    case 'dashboard':
      return '/dashboard';
    case 'designer':
      return '/designer';
    case 'verify':
      return next.certificateId
        ? `/verify/${encodeURIComponent(next.certificateId)}`
        : '/verify';
  }
}

function isUserActive(profile: UserProfile): boolean {
  if (profile.role === 'admin') return true;
  return !profile.accountStatus || profile.accountStatus === 'active';
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() => parseHashRoute());
  const [user, setUser] = useState<UserProfile | null>(null);
  const [emailVerified, setEmailVerified] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [editingTemplate, setEditingTemplate] = useState<CertificateTemplate | null>(null);

  const navigate = useCallback((next: AppRoute) => {
    setRoute(next);
    const target = routeToHash(next);
    if (window.location.pathname !== '/' && window.location.pathname.startsWith('/verify')) {
      window.history.replaceState(null, '', target ? `/#${target}` : '/');
      return;
    }
    if (window.location.hash.replace(/^#/, '') !== target) {
      window.location.hash = target;
    }
  }, []);

  useEffect(() => {
    testFirestoreConnection();

    const onHash = () => setRoute(parseHashRoute());
    window.addEventListener('hashchange', onHash);

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUser(null);
        setEmailVerified(false);
        setAuthReady(true);
        return;
      }
      try {
        const profile = await syncUserProfile(fbUser);
        setUser(profile);
        setEmailVerified(Boolean(fbUser.emailVerified || profile.emailVerified));
        setAuthError(null);
      } catch (err) {
        console.error('Failed to sync user profile:', err);
        setAuthError('Could not load your account profile.');
      } finally {
        setAuthReady(true);
      }
    });

    return () => {
      window.removeEventListener('hashchange', onHash);
      unsub();
    };
  }, []);

  // Strict route guards (zero unauthorized access or flash)
  useEffect(() => {
    if (!authReady) return;
    const isProtected =
      route.view === 'dashboard' ||
      route.view === 'designer' ||
      route.view === 'verify-email' ||
      route.view === 'pending-approval';

    if (!user) {
      if (isProtected) navigate({ view: 'login' });
      return;
    }

    if (!emailVerified) {
      if (route.view === 'dashboard' || route.view === 'designer' || route.view === 'pending-approval' || route.view === 'login' || route.view === 'signup') {
        navigate({ view: 'verify-email' });
      }
      return;
    }

    if (!isUserActive(user)) {
      if (route.view === 'dashboard' || route.view === 'designer' || route.view === 'verify-email' || route.view === 'login' || route.view === 'signup') {
        navigate({ view: 'pending-approval' });
      }
      return;
    }

    // Verified active user: keep off auth-only screens and enforce Designer RBAC
    if (
      route.view === 'login' ||
      route.view === 'signup' ||
      route.view === 'forgot-password' ||
      route.view === 'verify-email' ||
      route.view === 'pending-approval'
    ) {
      navigate({ view: 'dashboard' });
      return;
    }

    if (route.view === 'designer' && user.role === 'teacher') {
      navigate({ view: 'dashboard' });
    }
  }, [authReady, user, emailVerified, route.view, navigate]);

  const handleAuthComplete = useCallback(
    (profile: UserProfile, target?: AppRoute) => {
      const verified = Boolean(auth.currentUser?.emailVerified || profile.emailVerified);
      setUser(profile);
      setEmailVerified(verified);
      setAuthError(null);
      if (target) {
        navigate(target);
      } else if (!verified) {
        navigate({ view: 'verify-email' });
      } else if (!isUserActive(profile)) {
        navigate({ view: 'pending-approval' });
      } else {
        navigate({ view: 'dashboard' });
      }
    },
    [navigate]
  );

  const handleSignOut = useCallback(async () => {
    await signOut(auth);
    setUser(null);
    setEmailVerified(false);
    setEditingTemplate(null);
    navigate({ view: 'login' });
  }, [navigate]);

  const isAuthPage =
    route.view === 'login' ||
    route.view === 'signup' ||
    route.view === 'forgot-password' ||
    route.view === 'verify-email' ||
    route.view === 'pending-approval';

  const requiresGateSpinner =
    !authReady &&
    (route.view === 'dashboard' ||
      route.view === 'designer' ||
      route.view === 'verify-email' ||
      route.view === 'pending-approval' ||
      route.view === 'login' ||
      route.view === 'signup');

  const canEnterWorkspace = Boolean(user && emailVerified && isUserActive(user));
  const canOpenDesigner = Boolean(canEnterWorkspace && user && user.role !== 'teacher');

  return (
    <ErrorBoundary>
      {authError && (
        <div className="fixed top-4 right-4 z-50 px-4 py-2.5 rounded-xl bg-rose-950/90 border border-rose-500/40 text-xs text-rose-100 shadow-xl">
          {authError}
        </div>
      )}

      {requiresGateSpinner ? (
        <div className="min-h-screen bg-[#090604] text-[#F8F5ED] flex flex-col items-center justify-center gap-4">
          <BrandMark className="w-10 h-10" />
          <div className="inline-flex items-center gap-2 text-xs text-[#D4AF37] tracking-widest uppercase">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Verifying Session...
          </div>
        </div>
      ) : route.view === 'verify' ? (
        <VerifyPage
          initialCertId={route.certificateId}
          onBack={() => navigate(canEnterWorkspace ? { view: 'dashboard' } : { view: 'landing' })}
        />
      ) : isAuthPage ? (
        <AuthPages
          mode={route.view}
          user={user}
          onNavigate={navigate}
          onAuthComplete={handleAuthComplete}
          onSignOut={handleSignOut}
        />
      ) : route.view === 'designer' && canOpenDesigner && user ? (
        <CertificateDesigner
          user={user}
          initialTemplate={editingTemplate}
          onBack={() => navigate({ view: 'dashboard' })}
          onSaved={(saved) => setEditingTemplate(saved)}
        />
      ) : route.view === 'dashboard' && canEnterWorkspace && user ? (
        <DashboardShell
          user={user}
          onSignOut={handleSignOut}
          onGoHome={() => navigate({ view: 'landing' })}
          onOpenVerify={(certId) => navigate({ view: 'verify', certificateId: certId })}
          onOpenDesigner={(tpl) => {
            setEditingTemplate(tpl ?? null);
            navigate({ view: 'designer', templateId: tpl?.id });
          }}
        />
      ) : (
        <LandingPage
          user={canEnterWorkspace ? user : null}
          authLoading={!authReady}
          onSignIn={() => navigate({ view: 'login' })}
          onEnterWorkspace={() => navigate({ view: 'dashboard' })}
          onOpenVerify={(certId) => navigate({ view: 'verify', certificateId: certId })}
        />
      )}
    </ErrorBoundary>
  );
}
