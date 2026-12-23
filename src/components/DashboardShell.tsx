import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Award,
  Ban,
  Bell,
  Box,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Clock,
  ExternalLink,
  FilePlus2,
  FileSpreadsheet,
  LayoutDashboard,
  Layers,
  Leaf,
  LogOut,
  Mail,
  Menu,
  Palette,
  QrCode,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  ActivityLog,
  AppNotification,
  CertificateRecord,
  CertificateTemplate,
  GenerationBatch,
  UserProfile,
  UserRole,
} from '../types.ts';
import { BrandMark } from './BrandMark.tsx';
import { CertificateRenderer } from './CertificateRenderer.tsx';
import { BulkGenerator, type EmailCampaignDraft } from './BulkGenerator.tsx';
import { EmailDistribution } from './EmailDistribution.tsx';
import { AnimatedCounter } from './AnimatedCounter.tsx';
import { TiltCard } from './TiltCard.tsx';
import {
  approveDesignerRequest,
  deleteTemplate,
  listActivityLogs,
  listAllUsers,
  listBatchesForRole,
  listCertificatesForRole,
  listNotifications,
  listTemplatesForRole,
  markNotificationRead,
  rejectDesignerRequest,
  requestRoleUpgrade,
  seedStarterTemplates,
  setCertificateStatus,
  setUserAccountStatus,
  transitionTemplateStatus,
  updateUserRole,
} from '../lib/dbService.ts';
import { formatShortDate, timestampToDate } from '../firebase.ts';

const GoldenStageEnvironment = lazy(() =>
  import('./GoldenStageEnvironment.tsx').then((m) => ({ default: m.GoldenStageEnvironment }))
);
const Certificate3DPreview = lazy(() =>
  import('./Certificate3DPreview.tsx').then((m) => ({ default: m.Certificate3DPreview }))
);

interface DashboardShellProps {
  user: UserProfile;
  onSignOut: () => void;
  onOpenDesigner: (template?: CertificateTemplate | null) => void;
  onOpenVerify: (certId?: string) => void;
  onGoHome: () => void;
}

type NavTab =
  | 'overview'
  | 'templates'
  | 'approvals'
  | 'generate'
  | 'email'
  | 'certificates'
  | 'history'
  | 'users'
  | 'activity';

export function DashboardShell({
  user,
  onSignOut,
  onOpenDesigner,
  onOpenVerify,
  onGoHome,
}: DashboardShellProps) {
  const [tab, setTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [userFilter, setUserFilter] = useState<'all' | 'pending' | 'active' | 'restricted'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [designerRequested, setDesignerRequested] = useState(user.requestedRole === 'designer');

  const [loading, setLoading] = useState(true);
  const [templates, setTemplates] = useState<CertificateTemplate[]>([]);
  const [batches, setBatches] = useState<GenerationBatch[]>([]);
  const [certificates, setCertificates] = useState<CertificateRecord[]>([]);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const [rejectModalTpl, setRejectModalTpl] = useState<CertificateTemplate | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [previewTpl, setPreviewTpl] = useState<CertificateTemplate | null>(null);
  const [modalViewMode, setModalViewMode] = useState<'2d' | '3d'>('2d');
  const [seeding, setSeeding] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [emailDraft, setEmailDraft] = useState<EmailCampaignDraft | null>(null);

  useEffect(() => {
    setModalViewMode('2d');
  }, [previewTpl]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2800);
  };

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const [tpls, bats, certs, notifs] = await Promise.all([
        listTemplatesForRole(user),
        listBatchesForRole(user),
        listCertificatesForRole(user),
        listNotifications(user.uid),
      ]);
      setTemplates(tpls);
      setBatches(bats);
      setCertificates(certs);
      setNotifications(notifs);

      if (user.role === 'admin') {
        const [allUsers, actLogs] = await Promise.all([listAllUsers(), listActivityLogs()]);
        setUsersList(allUsers);
        setLogs(actLogs);
      }
    } catch (err) {
      console.error('Failed loading dashboard data:', err);
      showToast('Could not load some dashboard records.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const publishedTemplates = useMemo(
    () => templates.filter((t) => t.status === 'published'),
    [templates]
  );

  const pendingTemplates = useMemo(
    () => templates.filter((t) => t.status === 'pending'),
    [templates]
  );

  const totalIssuedCount = useMemo(
    () => Math.max(certificates.length, batches.reduce((acc, b) => acc + (b.totalCount || 0), 0)),
    [certificates.length, batches]
  );

  const pendingUsersCount = useMemo(
    () =>
      usersList.filter(
        (u) => u.accountStatus === 'pending' || u.requestedRole === 'designer'
      ).length,
    [usersList]
  );

  const filteredUsers = useMemo(() => {
    return usersList.filter((u) => {
      if (userFilter === 'pending') {
        return u.accountStatus === 'pending' || u.requestedRole === 'designer';
      }
      if (userFilter === 'active') {
        return !u.accountStatus || u.accountStatus === 'active';
      }
      if (userFilter === 'restricted') {
        return u.accountStatus === 'suspended' || u.accountStatus === 'rejected';
      }
      return true;
    });
  }, [usersList, userFilter]);

  const unreadNotifCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  // Real time-series aggregation from issued batches/certificates
  const chartData = useMemo(() => {
    const counts = new Map<string, number>();
    const months = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    months.forEach((m) => counts.set(m, 0));

    batches.forEach((b) => {
      const d = timestampToDate(b.createdAt) || new Date();
      const m = d.toLocaleDateString('en-US', { month: 'short' });
      counts.set(m, (counts.get(m) || 0) + b.totalCount);
    });
    if (batches.length === 0 && certificates.length > 0) {
      const cur = new Date().toLocaleDateString('en-US', { month: 'short' });
      counts.set(cur, certificates.length);
    }
    return Array.from(counts.entries()).map(([month, issued]) => ({ month, issued }));
  }, [batches, certificates.length]);

  const navItems = useMemo(() => {
    if (user.role === 'admin') {
      return [
        { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
        { id: 'templates', label: 'Templates', icon: Layers },
        { id: 'approvals', label: 'Approvals', icon: ClipboardCheck, count: pendingTemplates.length },
        { id: 'generate', label: 'Bulk Generate', icon: FileSpreadsheet },
        { id: 'email', label: 'Email Distribution', icon: Mail },
        { id: 'certificates', label: 'Certificates', icon: QrCode },
        { id: 'users', label: 'Users & Roles', icon: Users, count: pendingUsersCount },
        { id: 'activity', label: 'Activity', icon: Clock },
      ] as const;
    }
    if (user.role === 'designer') {
      return [
        { id: 'overview', label: 'Studio Hub', icon: Palette },
        { id: 'templates', label: 'My Templates', icon: Layers },
      ] as const;
    }
    return [
      { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'generate', label: 'Bulk Generate', icon: FileSpreadsheet },
      { id: 'email', label: 'Email Distribution', icon: Mail },
      { id: 'templates', label: 'Published', icon: Layers },
      { id: 'history', label: 'History', icon: Clock },
    ] as const;
  }, [user.role, pendingTemplates.length, pendingUsersCount]);

  const handleSeedStarters = async () => {
    setSeeding(true);
    try {
      const added = await seedStarterTemplates(user);
      await refreshAll();
      showToast(added > 0 ? `Loaded ${added} starter templates.` : 'Starter templates are already loaded.');
    } catch {
      showToast('Could not load starter templates.');
    } finally {
      setSeeding(false);
    }
  };

  const handleStatusChange = async (tpl: CertificateTemplate, next: CertificateTemplate['status'], reason = '') => {
    try {
      await transitionTemplateStatus(tpl, next, user, reason);
      await refreshAll();
      showToast(`Template "${tpl.title}" moved to ${next}.`);
    } catch {
      showToast('Action failed. Check your role permissions.');
    }
  };

  const filteredTemplates = useMemo(() => {
    return templates.filter((t) => {
      if (user.role === 'teacher' && t.status !== 'published') return false;
      if (user.role === 'designer' && t.creatorId !== user.uid && t.status !== 'published') {
        return false;
      }
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (
        searchQuery.trim() &&
        !`${t.title} ${t.category} ${t.creatorName}`.toLowerCase().includes(searchQuery.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [templates, statusFilter, searchQuery, user.role, user.uid]);

  const filteredCertificates = useMemo(() => {
    if (!searchQuery.trim()) return certificates;
    const q = searchQuery.toLowerCase();
    return certificates.filter(
      (c) =>
        c.studentName.toLowerCase().includes(q) ||
        c.certificateId.toLowerCase().includes(q) ||
        c.eventName.toLowerCase().includes(q)
    );
  }, [certificates, searchQuery]);

  const statusTextColor = (s: string) => {
    if (s === 'published' || s === 'valid') return 'text-emerald-400';
    if (s === 'approved') return 'text-[#F5D47A]';
    if (s === 'pending') return 'text-amber-300';
    if (s === 'rejected' || s === 'revoked') return 'text-rose-400';
    return 'text-[#A6A09A]';
  };

  return (
    <div className="min-h-screen bg-[#090604] text-[#F8F5ED] flex relative overflow-x-hidden">
      {/* Full-Page Animated 3D Golden Award Stage Default Background */}
      <div className="fixed inset-0 w-full h-full z-0 pointer-events-none">
        <Suspense fallback={<div className="w-full h-full bg-[#090604]" />}>
          <GoldenStageEnvironment variant="dashboard" />
        </Suspense>
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 85% 85% at 50% 45%, rgba(9,6,4,0.18) 0%, rgba(9,6,4,0.68) 100%)',
          }}
        />
      </div>

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-[256px] border-r border-[#D4AF37]/20 bg-[#0B0705]/76 flex-col shrink-0 sticky top-0 h-screen z-20">
        <div className="h-16 px-6 flex items-center border-b border-[#F8F5ED]/6">
          <button
            onClick={onGoHome}
            className="inline-flex items-center gap-2.5 font-display text-lg font-semibold text-[#F8F5ED] cursor-pointer"
          >
            <BrandMark className="w-7 h-7" />
            <span>CertiForge</span>
          </button>
        </div>

        <nav className="flex-1 p-4 space-y-1.5 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id as NavTab)}
                className={`relative w-full flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'text-[#080808] font-semibold'
                    : 'text-[#A6A09A] hover:text-[#F8F5ED] hover:bg-[#171511]/80'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="activeNavIndicator"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className="absolute inset-0 rounded-xl bg-gradient-to-r from-[#F5D47A] to-[#D4AF37] shadow-[0_8px_24px_-10px_rgba(212,175,55,0.65)]"
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-3 whitespace-nowrap">
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </span>
                {'count' in item && item.count > 0 && (
                  <span
                    className={`relative z-10 font-mono text-xs tabular-nums ${
                      active ? 'text-[#080808]' : 'text-[#F5D47A]'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}

          {(user.role === 'admin' || user.role === 'designer') && (
            <button
              onClick={() => onOpenDesigner(null)}
              className="w-full mt-4 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold border border-[#D4AF37]/40 text-[#F5D47A] hover:bg-[#D4AF37]/10 transition-colors cursor-pointer"
            >
              <FilePlus2 className="w-4 h-4" />
              New Template
            </button>
          )}
        </nav>

        <div className="p-4 border-t border-[#F8F5ED]/6">
          <div className="rounded-xl bg-[#14120F] border border-[#D4AF37]/15 p-4 flex items-center gap-3">
            <Leaf className="w-5 h-5 text-[#D4AF37] shrink-0" />
            <div className="text-xs">
              <p className="font-medium text-[#F8F5ED] tabular-nums">
                {totalIssuedCount} sheets saved
              </p>
              <p className="text-[#A6A09A] text-[11px]">Paperless verification</p>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/75" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 w-[264px] bg-[#0C0B09] border-r border-[#D4AF37]/20 flex flex-col p-4">
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-[#F8F5ED]/10">
              <div className="inline-flex items-center gap-2 font-display text-lg font-semibold">
                <BrandMark className="w-6 h-6" />
                <span>CertiForge</span>
              </div>
              <button onClick={() => setMobileMenuOpen(false)} className="p-1 text-[#A6A09A]">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-1.5 flex-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setTab(item.id as NavTab);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium ${
                      tab === item.id
                        ? 'bg-[#D4AF37] text-[#080808] font-semibold'
                        : 'text-[#A6A09A] hover:text-[#F8F5ED]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </button>
                );
              })}
            </div>
            <button
              onClick={onSignOut}
              className="mt-4 flex items-center gap-2 px-4 py-2.5 text-sm text-[#A6A09A] hover:text-[#F8F5ED]"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 border-b border-[#D4AF37]/16 bg-[#090604]/76 sticky top-0 z-30 px-4 md:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-[#CFC8BC] hover:bg-[#171511]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-lg md:text-xl font-semibold text-[#F8F5ED] capitalize truncate">
                {user.role} Workspace
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">

            {/* Notifications */}
            <div className="relative">
              <button
                onClick={() => setNotifOpen((v) => !v)}
                className="p-2 rounded-lg text-[#CFC8BC] hover:text-[#F5D47A] hover:bg-[#171511] transition-colors cursor-pointer relative"
                title="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#D4AF37] text-[#080808] text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadNotifCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 panel-obsidian rounded-2xl p-4 shadow-2xl z-40">
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-xs font-semibold text-[#F8F5ED]">Notifications</h4>
                    <button
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-[#A6A09A] hover:text-[#F8F5ED] cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="text-xs text-[#A6A09A] py-4 text-center">No notifications yet.</p>
                  ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto">
                      {notifications.map((n) => (
                        <button
                          key={n.id}
                          onClick={async () => {
                            if (!n.read) {
                              await markNotificationRead(n.id);
                              setNotifications((prev) =>
                                prev.map((x) => (x.id === n.id ? { ...x, read: true } : x))
                              );
                            }
                          }}
                          className={`w-full text-left p-2.5 rounded-lg border text-xs cursor-pointer ${
                            n.read
                              ? 'border-[#F8F5ED]/6 bg-[#111111] text-[#A6A09A]'
                              : 'border-[#D4AF37]/35 bg-[#1B1710] text-[#F8F5ED]'
                          }`}
                        >
                          <p className="font-semibold text-[#F5D47A]">{n.title}</p>
                          <p className="mt-0.5 leading-snug">{n.message}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              onClick={() => onOpenVerify()}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#F8F5ED]/10 text-xs text-[#CFC8BC] hover:border-[#D4AF37]/50 hover:text-[#F5D47A] transition-colors cursor-pointer whitespace-nowrap"
            >
              <QrCode className="w-3.5 h-3.5" />
              Verify
            </button>

            {/* Authenticated User Profile Dropdown */}
            <div className="relative pl-2 border-l border-[#F8F5ED]/10">
              <button
                onClick={() => {
                  setProfileMenuOpen((v) => !v);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2.5 rounded-xl px-2 py-1 hover:bg-[#171511] transition-colors cursor-pointer"
                aria-expanded={profileMenuOpen}
                aria-haspopup="menu"
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName}
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-full border border-[#D4AF37]/40 object-cover"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-[#D4AF37]/20 border border-[#D4AF37]/40 text-[#F5D47A] text-xs font-bold flex items-center justify-center">
                    {user.displayName.charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="hidden md:block text-xs leading-tight text-left">
                  <p className="font-medium text-[#F8F5ED] max-w-[130px] truncate">{user.displayName}</p>
                  <p className="text-[11px] text-[#D4AF37] capitalize">{user.role}</p>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-[#A6A09A] hidden sm:block" />
              </button>

              {profileMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setProfileMenuOpen(false)}
                  />
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-64 rounded-2xl border border-[#D4AF37]/30 bg-[#0F0B08] shadow-2xl p-4 z-40 space-y-3"
                  >
                    <div className="pb-3 border-b border-[#F8F5ED]/8 space-y-0.5">
                      <p className="text-sm font-semibold text-[#F8F5ED] truncate">{user.displayName}</p>
                      <p className="text-xs text-[#A6A09A] truncate">{user.email}</p>
                      <div className="pt-1.5 flex items-center gap-2 text-[11px]">
                        <span className="px-2 py-0.5 rounded-md bg-[#D4AF37]/15 text-[#F5D47A] border border-[#D4AF37]/30 capitalize font-medium">
                          {user.role}
                        </span>
                        {user.organization && (
                          <span className="text-[#A6A09A] truncate">{user.organization}</span>
                        )}
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onOpenVerify();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-[#CFC8BC] hover:bg-[#171511] hover:text-[#F5D47A] transition-colors cursor-pointer"
                    >
                      <QrCode className="w-4 h-4" />
                      Public Verification Portal
                    </button>

                    <button
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onSignOut();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-rose-300 hover:bg-rose-950/40 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      Logout
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Scrollable Workspace Body */}
        <main className="flex-1 p-4 md:p-8 max-w-[1400px] w-full mx-auto space-y-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${user.role}-${tab}`}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-8"
            >
          {/* Role upgrade notice for active teachers wanting Designer Studio */}
          {user.role === 'teacher' && tab === 'overview' && (
            <div className="panel-hairline rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-[#CFC8BC]">
                Signed in as <strong className="text-[#F8F5ED]">Teacher</strong>. Need to design custom templates in the studio?
              </span>
              <button
                disabled={designerRequested}
                onClick={async () => {
                  await requestRoleUpgrade(user.uid, 'designer');
                  setDesignerRequested(true);
                  showToast('Designer role request sent to Admin.');
                }}
                className="text-[#F5D47A] hover:underline font-medium cursor-pointer disabled:opacity-70 disabled:cursor-default"
              >
                {designerRequested ? 'Designer Request Pending' : 'Request Designer Access'}
              </button>
            </div>
          )}

          {/* OVERVIEW TAB */}
          {tab === 'overview' && (
            <>
              {/* Clean Executive Overview Header */}
              <section className="panel-obsidian rounded-2xl p-6 md:p-8 flex flex-col md:flex-row md:items-end justify-between gap-6">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-[#D4AF37] mb-2.5">
                    {user.role === 'admin'
                      ? 'Executive Command'
                      : user.role === 'designer'
                        ? 'Credential Atelier'
                        : 'Verified Issuance Hub'}
                  </p>
                  <h2 className="font-display text-3xl md:text-4xl font-semibold leading-tight text-[#F8F5ED]">
                    {user.role === 'admin' ? (
                      <>Platform <span className="text-gold-gradient">Overview</span></>
                    ) : user.role === 'designer' ? (
                      <>Certificate <span className="text-gold-gradient">Designer Studio</span></>
                    ) : (
                      <>Issuance <span className="text-gold-gradient">Dashboard</span></>
                    )}
                  </h2>
                  <p className="text-sm text-[#A6A09A] mt-2 max-w-2xl leading-relaxed">
                    {user.role === 'admin'
                      ? 'Monitor templates, approval queues, user roles, and verified issuance.'
                      : user.role === 'designer'
                        ? 'Design luxury credentials, inspect them in the 3D frame preview, and submit for approval.'
                        : 'Select published templates, parse CSV rosters, and issue QR-verified PDFs in seconds.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  {templates.length === 0 && (user.role === 'admin' || user.role === 'designer') && (
                    <button
                      onClick={handleSeedStarters}
                      disabled={seeding}
                      className="px-4 py-2.5 rounded-lg border border-[#D4AF37]/40 text-xs font-medium text-[#F5D47A] hover:bg-[#D4AF37]/10 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {seeding ? 'Loading...' : 'Load 3 Starter Presets'}
                    </button>
                  )}
                  {(user.role === 'admin' || user.role === 'designer') && (
                    <button
                      onClick={() => onOpenDesigner(null)}
                      className="btn-gold inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <FilePlus2 className="w-4 h-4" />
                      Create Template
                    </button>
                  )}
                  {user.role === 'teacher' && (
                    <>
                      <button
                        onClick={() => setTab('generate')}
                        className="btn-gold inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <FileSpreadsheet className="w-4 h-4" />
                        Bulk Generate
                      </button>
                      <button
                        onClick={() => setTab('email')}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#D4AF37]/35 text-xs font-medium text-[#F5D47A] hover:bg-[#D4AF37]/10 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Mail className="w-4 h-4" />
                        Email Distribution
                      </button>
                    </>
                  )}
                  {user.role === 'admin' && (
                    <button
                      onClick={() => setTab('approvals')}
                      className="px-4 py-2.5 rounded-lg border border-[#F8F5ED]/12 text-xs text-[#CFC8BC] hover:border-[#D4AF37]/45 hover:text-[#F5D47A] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Review Queue ({pendingTemplates.length})
                    </button>
                  )}
                </div>
              </section>

              {/* 4 KPI Cards with 3D Tilt & Animated Counters */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 tabular-nums">
                <TiltCard className="panel-obsidian rounded-2xl p-6">
                  <Award className="w-5 h-5 text-[#F5D47A] mb-4" />
                  <p className="font-display text-3xl font-semibold text-[#F8F5ED]">
                    {loading ? '—' : <AnimatedCounter value={totalIssuedCount} />}
                  </p>
                  <p className="text-xs text-[#A6A09A] mt-1">Total Certificates Issued</p>
                </TiltCard>

                <TiltCard className="panel-hairline rounded-2xl p-6">
                  <Clock className="w-5 h-5 text-[#D4AF37] mb-4" />
                  <p className="font-display text-3xl font-semibold text-[#F8F5ED]">
                    {loading ? '—' : <AnimatedCounter value={pendingTemplates.length} />}
                  </p>
                  <p className="text-xs text-[#A6A09A] mt-1">Pending Approvals</p>
                </TiltCard>

                <TiltCard className="panel-hairline rounded-2xl p-6">
                  <Layers className="w-5 h-5 text-[#D4AF37] mb-4" />
                  <p className="font-display text-3xl font-semibold text-[#F8F5ED]">
                    {loading ? '—' : <AnimatedCounter value={publishedTemplates.length} />}
                  </p>
                  <p className="text-xs text-[#A6A09A] mt-1">Published Templates</p>
                </TiltCard>

                <TiltCard className="panel-hairline rounded-2xl p-6">
                  <Users className="w-5 h-5 text-[#D4AF37] mb-4" />
                  <p className="font-display text-3xl font-semibold text-[#F8F5ED]">
                    {loading ? (
                      '—'
                    ) : (
                      <AnimatedCounter
                        value={user.role === 'admin' ? usersList.length : batches.length}
                      />
                    )}
                  </p>
                  <p className="text-xs text-[#A6A09A] mt-1">
                    {user.role === 'admin' ? 'Active Users' : 'Generation Batches'}
                  </p>
                </TiltCard>
              </div>

              {/* Main Asymmetric Overview Row */}
              <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
                {/* Approval Queue / Quick Templates */}
                <div className="lg:col-span-2 panel-hairline rounded-2xl p-6 flex flex-col">
                  <div className="flex items-center justify-between mb-5">
                    <h3 className="font-display text-lg font-semibold text-[#F8F5ED]">
                      {user.role === 'admin' ? 'Approval Queue' : 'Recent Templates'}
                    </h3>
                    <button
                      onClick={() => setTab(user.role === 'admin' ? 'approvals' : 'templates')}
                      className="text-xs text-[#F5D47A] hover:underline cursor-pointer"
                    >
                      View all →
                    </button>
                  </div>

                  {(user.role === 'admin' ? pendingTemplates : templates.slice(0, 4)).length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
                      <ShieldCheck className="w-8 h-8 text-[#D4AF37]/60 mb-2" />
                      <p className="text-xs text-[#A6A09A] mb-3">
                        {user.role === 'admin'
                          ? 'No templates waiting for approval.'
                          : 'No templates yet. Create your first design or load starters.'}
                      </p>
                      {(user.role === 'admin' || user.role === 'designer') && templates.length === 0 && (
                        <button
                          onClick={handleSeedStarters}
                          className="text-xs text-[#F5D47A] hover:underline cursor-pointer"
                        >
                          Load starter presets
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {(user.role === 'admin' ? pendingTemplates : templates)
                        .slice(0, 4)
                        .map((tpl) => (
                          <div
                            key={tpl.id}
                            className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#14120F] border border-[#F8F5ED]/6 hover:border-[#D4AF37]/30 transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-[#F8F5ED] truncate">{tpl.title}</p>
                              <p className="text-[11px] text-[#A6A09A]">
                                {tpl.creatorName} ·{' '}
                                <span className={`capitalize ${statusTextColor(tpl.status)}`}>
                                  {tpl.status}
                                </span>
                              </p>
                            </div>
                            <button
                              onClick={() => setPreviewTpl(tpl)}
                              className="text-xs text-[#F5D47A] hover:underline shrink-0 cursor-pointer"
                            >
                              Inspect
                            </button>
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                {/* Issuance Analytics Chart */}
                <div className="lg:col-span-3 panel-obsidian rounded-2xl p-6 flex flex-col">
                  <div className="flex items-center justify-between gap-3 mb-5">
                    <div>
                      <h3 className="font-display text-lg font-semibold text-[#F8F5ED]">
                        Analytics Overview
                      </h3>
                      <p className="text-xs text-[#A6A09A]">Certificates issued by month</p>
                    </div>
                    <span className="text-xs font-mono text-[#F5D47A] tabular-nums">
                      {totalIssuedCount} total
                    </span>
                  </div>
                  <div className="flex-1 min-h-[260px]">
                    <ResponsiveContainer width="100%" height={260}>
                      <AreaChart data={chartData}>
                        <defs>
                          <linearGradient id="goldArea" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#D4AF37" stopOpacity={0.45} />
                            <stop offset="95%" stopColor="#D4AF37" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(248,245,237,0.06)" />
                        <XAxis dataKey="month" stroke="#A6A09A" fontSize={11} tickLine={false} />
                        <YAxis stroke="#A6A09A" fontSize={11} tickLine={false} allowDecimals={false} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#14120F',
                            border: '1px solid rgba(212,175,55,0.35)',
                            borderRadius: '10px',
                            fontSize: '12px',
                            color: '#F8F5ED',
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="issued"
                          stroke="#F5D47A"
                          strokeWidth={2.5}
                          fill="url(#goldArea)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Admin Recent Activity Preview */}
              {user.role === 'admin' && (
                <section className="panel-hairline rounded-2xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-display text-lg font-semibold text-[#F8F5ED]">
                      Recent Activity
                    </h3>
                    <button
                      onClick={() => setTab('activity')}
                      className="text-xs text-[#F5D47A] hover:underline cursor-pointer"
                    >
                      Full timeline →
                    </button>
                  </div>
                  {logs.length === 0 ? (
                    <p className="text-xs text-[#A6A09A] py-4">No platform activity recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-[#F8F5ED]/6">
                      {logs.slice(0, 5).map((l, idx) => (
                        <motion.div
                          key={l.id}
                          initial={{ opacity: 0, x: -6 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: idx * 0.04, duration: 0.22 }}
                          className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37] shrink-0" />
                            <p className="truncate">
                              <span className="font-semibold text-[#F8F5ED]">{l.actorName}</span>{' '}
                              <span className="text-[#A6A09A]">({l.actorRole})</span>{' '}
                              <span className="text-[#CFC8BC]">— {l.action}:</span>{' '}
                              <span className="text-[#F5D47A]">{l.target}</span>
                            </p>
                          </div>
                          <span className="text-[#A6A09A] tabular-nums shrink-0">
                            {formatShortDate(l.createdAt)}
                          </span>
                        </motion.div>
                      ))}
                    </div>
                  )}
                </section>
              )}
            </>
          )}

          {/* TEMPLATES & APPROVALS TABS */}
          {(tab === 'templates' || tab === 'approvals') && (
            <div className="space-y-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-[#F8F5ED]">
                    {tab === 'approvals' ? 'Template Approval Queue' : 'Certificate Templates'}
                  </h2>
                  <p className="text-xs text-[#A6A09A] mt-0.5">
                    Draft → Pending Approval → Approved / Rejected → Published
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#A6A09A] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search templates..."
                      className="pl-8 pr-3 py-2 rounded-lg bg-[#14120F] border border-[#F8F5ED]/10 text-xs text-[#F8F5ED] focus:border-[#D4AF37] focus:outline-none"
                    />
                  </div>
                  {tab === 'templates' && user.role !== 'teacher' && (
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="px-3 py-2 rounded-lg bg-[#14120F] border border-[#F8F5ED]/10 text-xs text-[#F8F5ED]"
                    >
                      <option value="all">All Statuses</option>
                      <option value="draft">Draft</option>
                      <option value="pending">Pending</option>
                      <option value="approved">Approved</option>
                      <option value="rejected">Rejected</option>
                      <option value="published">Published</option>
                    </select>
                  )}
                  {(user.role === 'admin' || user.role === 'designer') && (
                    <>
                      <button
                        onClick={handleSeedStarters}
                        disabled={seeding}
                        className="px-3.5 py-2 rounded-lg border border-[#D4AF37]/35 text-xs text-[#F5D47A] hover:bg-[#D4AF37]/10 cursor-pointer"
                      >
                        Load Starters
                      </button>
                      <button
                        onClick={() => onOpenDesigner(null)}
                        className="btn-gold inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                      >
                        <FilePlus2 className="w-3.5 h-3.5" />
                        New Design
                      </button>
                    </>
                  )}
                </div>
              </div>

              {(tab === 'approvals' ? pendingTemplates : filteredTemplates).length === 0 ? (
                <div className="panel-hairline rounded-2xl p-12 text-center">
                  <Layers className="w-9 h-9 text-[#D4AF37]/60 mx-auto mb-3" />
                  <p className="text-sm text-[#F8F5ED] font-medium mb-1">No templates match this view</p>
                  <p className="text-xs text-[#A6A09A] mb-4">
                    Create a custom template in the Designer Studio or load the 3 starter luxury presets.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                  {(tab === 'approvals' ? pendingTemplates : filteredTemplates).map((tpl) => {
                    const canEdit =
                      user.role === 'admin' ||
                      (tpl.creatorId === user.uid && (tpl.status === 'draft' || tpl.status === 'rejected'));
                    return (
                      <TiltCard key={tpl.id} maxTilt={3.5} className="panel-hairline rounded-2xl overflow-hidden flex flex-col">
                        <button
                          onClick={() => setPreviewTpl(tpl)}
                          className="p-4 bg-[#0B0A09] flex items-center justify-center min-h-[210px] cursor-pointer hover:bg-[#12100C] transition-colors"
                        >
                          <div className={tpl.orientation === 'portrait' ? 'w-1/2 mx-auto' : 'w-full'}>
                            <CertificateRenderer template={tpl} scale={0.75} className="rounded-md" />
                          </div>
                        </button>
                        <div className="p-5 flex-1 flex flex-col justify-between gap-4 border-t border-[#F8F5ED]/8">
                          <div>
                            <div className="flex items-center justify-between gap-2 text-[11px] mb-1.5">
                              <span className="text-[#A6A09A]">
                                {tpl.category} · {tpl.orientation}
                              </span>
                              <span className={`font-semibold capitalize ${statusTextColor(tpl.status)}`}>
                                {tpl.status}
                              </span>
                            </div>
                            <h3 className="font-display text-lg font-semibold text-[#F8F5ED] truncate">
                              {tpl.title}
                            </h3>
                            <p className="text-xs text-[#A6A09A] mt-0.5">By {tpl.creatorName}</p>
                            {tpl.status === 'rejected' && tpl.rejectionReason && (
                              <p className="mt-2 text-[11px] text-rose-300 bg-rose-950/25 border border-rose-500/20 rounded-lg px-2.5 py-1.5">
                                Reviewer note: {tpl.rejectionReason}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#F8F5ED]/8">
                            {canEdit && (
                              <button
                                onClick={() => onOpenDesigner(tpl)}
                                className="px-3 py-1.5 rounded-lg border border-[#D4AF37]/35 text-xs text-[#F5D47A] hover:bg-[#D4AF37]/10 cursor-pointer"
                              >
                                Edit
                              </button>
                            )}
                            {tpl.creatorId === user.uid && (tpl.status === 'draft' || tpl.status === 'rejected') && (
                              <button
                                onClick={() => handleStatusChange(tpl, 'pending')}
                                className="px-3 py-1.5 rounded-lg bg-[#D4AF37] text-[#080808] text-xs font-semibold cursor-pointer"
                              >
                                Submit
                              </button>
                            )}
                            {user.role === 'admin' && tpl.status === 'pending' && (
                              <>
                                <button
                                  onClick={() => handleStatusChange(tpl, 'approved')}
                                  className="px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-medium cursor-pointer"
                                >
                                  Approve
                                </button>
                                <button
                                  onClick={() => {
                                    setRejectModalTpl(tpl);
                                    setRejectReason('');
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-rose-500/15 text-rose-300 border border-rose-500/30 text-xs font-medium cursor-pointer"
                                >
                                  Reject
                                </button>
                              </>
                            )}
                            {user.role === 'admin' && (tpl.status === 'approved' || tpl.status === 'draft' || tpl.status === 'pending') && (
                              <button
                                onClick={() => handleStatusChange(tpl, 'published')}
                                className="px-3 py-1.5 rounded-lg bg-[#D4AF37] text-[#080808] text-xs font-semibold cursor-pointer"
                              >
                                Publish
                              </button>
                            )}
                            {user.role === 'teacher' && tpl.status === 'published' && (
                              <button
                                onClick={() => setTab('generate')}
                                className="btn-gold px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                              >
                                Use in Bulk CSV
                              </button>
                            )}
                            {(user.role === 'admin' || (tpl.creatorId === user.uid && (tpl.status === 'draft' || tpl.status === 'rejected'))) && (
                              <button
                                onClick={async () => {
                                  await deleteTemplate(tpl, user);
                                  await refreshAll();
                                  showToast('Template deleted.');
                                }}
                                className="ml-auto p-1.5 text-[#A6A09A] hover:text-rose-400 cursor-pointer"
                                title="Delete"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </TiltCard>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* BULK GENERATE TAB */}
          {tab === 'generate' && (
            <BulkGenerator
              user={user}
              publishedTemplates={publishedTemplates}
              onBatchComplete={refreshAll}
              onOpenVerify={onOpenVerify}
              onStartEmailCampaign={
                user.role === 'teacher' || user.role === 'admin'
                  ? (draft) => {
                      setEmailDraft(draft);
                      setTab('email');
                    }
                  : undefined
              }
            />
          )}

          {/* EMAIL DISTRIBUTION TAB (Teachers & Admins ONLY — Designers blocked) */}
          {tab === 'email' && (user.role === 'teacher' || user.role === 'admin') && (
            <EmailDistribution
              user={user}
              publishedTemplates={publishedTemplates}
              pendingDraft={emailDraft}
              onClearPendingDraft={() => setEmailDraft(null)}
              onGoToBulk={() => setTab('generate')}
              onOpenVerify={onOpenVerify}
              onDataChanged={refreshAll}
            />
          )}

          {/* ISSUED CERTIFICATES LEDGER */}
          {tab === 'certificates' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <h2 className="font-display text-2xl font-semibold text-[#F8F5ED]">
                  Issued Certificate Registry
                </h2>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#A6A09A] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search ID, name, or event..."
                    className="pl-8 pr-3 py-2 rounded-lg bg-[#14120F] border border-[#F8F5ED]/10 text-xs text-[#F8F5ED] focus:border-[#D4AF37] focus:outline-none w-64"
                  />
                </div>
              </div>

              <div className="panel-hairline rounded-2xl overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#F8F5ED]/8 text-[#A6A09A]">
                    <tr>
                      <th className="py-3.5 px-5 font-medium">Certificate ID</th>
                      <th className="py-3.5 px-5 font-medium">Recipient</th>
                      <th className="py-3.5 px-5 font-medium">Event</th>
                      <th className="py-3.5 px-5 font-medium">Issue Date</th>
                      <th className="py-3.5 px-5 font-medium">Status</th>
                      <th className="py-3.5 px-5 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F8F5ED]/6">
                    {filteredCertificates.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-[#A6A09A]">
                          No certificates issued yet. Run a bulk CSV generation batch to populate this registry.
                        </td>
                      </tr>
                    ) : (
                      filteredCertificates.map((c) => (
                        <tr key={c.certificateId} className="hover:bg-[#151412]/70">
                          <td className="py-3 px-5 font-mono text-[#F5D47A] whitespace-nowrap">
                            {c.certificateId}
                          </td>
                          <td className="py-3 px-5 font-medium text-[#F8F5ED]">{c.studentName}</td>
                          <td className="py-3 px-5 text-[#CFC8BC] max-w-[220px] truncate">{c.eventName}</td>
                          <td className="py-3 px-5 text-[#A6A09A] tabular-nums whitespace-nowrap">{c.issueDate}</td>
                          <td className={`py-3 px-5 font-semibold capitalize ${statusTextColor(c.status)}`}>
                            {c.status}
                          </td>
                          <td className="py-3 px-5 text-right whitespace-nowrap space-x-3">
                            <button
                              onClick={() => onOpenVerify(c.certificateId)}
                              className="text-[#F5D47A] hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              Verify <ExternalLink className="w-3 h-3" />
                            </button>
                            {user.role === 'admin' && (
                              <button
                                onClick={async () => {
                                  await setCertificateStatus(c.certificateId, c.status === 'valid' ? 'revoked' : 'valid', user);
                                  await refreshAll();
                                  showToast(`Certificate ${c.status === 'valid' ? 'revoked' : 'restored'}.`);
                                }}
                                className="text-[#A6A09A] hover:text-rose-400 cursor-pointer"
                              >
                                {c.status === 'valid' ? 'Revoke' : 'Restore'}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* GENERATION HISTORY */}
          {tab === 'history' && (
            <div className="space-y-5">
              <h2 className="font-display text-2xl font-semibold text-[#F8F5ED]">Generation History</h2>
              {batches.length === 0 ? (
                <div className="panel-hairline rounded-2xl p-12 text-center text-xs text-[#A6A09A]">
                  No bulk batches generated yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {batches.map((b) => (
                    <div key={b.id} className="panel-hairline rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold text-[#F8F5ED]">{b.eventName}</p>
                        <p className="text-xs text-[#A6A09A] mt-0.5 tabular-nums">
                          {b.templateTitle} · {b.totalCount} certificates · {formatShortDate(b.createdAt)}
                        </p>
                      </div>
                      <span className="font-mono text-xs text-[#F5D47A]">{b.id}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ADMIN USERS & ROLES */}
          {tab === 'users' && user.role === 'admin' && (
            <div className="space-y-5">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-[#F8F5ED]">
                    Users &amp; Role Approvals
                  </h2>
                  <p className="text-xs text-[#A6A09A] mt-0.5 tabular-nums">
                    {usersList.length} total accounts · {pendingUsersCount} pending designer request
                    {pendingUsersCount === 1 ? '' : 's'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 bg-[#0F0B08] border border-[#D4AF37]/20 rounded-xl p-1 text-xs">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'pending', label: `Pending (${pendingUsersCount})` },
                      { id: 'active', label: 'Active' },
                      { id: 'restricted', label: 'Restricted' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      onClick={() => setUserFilter(f.id)}
                      className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                        userFilter === f.id
                          ? 'bg-[#D4AF37] text-[#080808] font-semibold'
                          : 'text-[#A6A09A] hover:text-[#F8F5ED]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="panel-hairline rounded-2xl overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#F8F5ED]/8 text-[#A6A09A]">
                    <tr>
                      <th className="py-3.5 px-5 font-medium">Member</th>
                      <th className="py-3.5 px-4 font-medium">Phone</th>
                      <th className="py-3.5 px-4 font-medium">Requested Role</th>
                      <th className="py-3.5 px-4 font-medium">Registered</th>
                      <th className="py-3.5 px-4 font-medium">Status</th>
                      <th className="py-3.5 px-4 font-medium">Assigned Role</th>
                      <th className="py-3.5 px-5 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F8F5ED]/6">
                    {filteredUsers.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-[#A6A09A]">
                          No users match this filter.
                        </td>
                      </tr>
                    ) : (
                      filteredUsers.map((u) => {
                        const accStatus = u.accountStatus || 'active';
                        const isPendingReq =
                          accStatus === 'pending' || u.requestedRole === 'designer';
                        const isSelf = u.uid === user.uid;
                        const statusColor =
                          accStatus === 'active'
                            ? 'text-emerald-400'
                            : accStatus === 'pending'
                              ? 'text-[#F5D47A]'
                              : accStatus === 'rejected'
                                ? 'text-rose-400'
                                : 'text-amber-300';
                        return (
                          <tr key={u.uid} className="hover:bg-[#151412]/70">
                            <td className="py-3.5 px-5">
                              <p className="font-medium text-[#F8F5ED]">{u.displayName}</p>
                              <p className="text-[11px] text-[#A6A09A]">{u.email}</p>
                              {u.organization && (
                                <p className="text-[10px] text-[#8A8279] mt-0.5">
                                  {u.organization}
                                </p>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-[#CFC8BC] whitespace-nowrap">
                              {u.phone || '—'}
                            </td>
                            <td className="py-3.5 px-4 text-[#F5D47A] capitalize whitespace-nowrap">
                              {u.requestedRole && u.requestedRole !== 'none'
                                ? u.requestedRole
                                : '—'}
                            </td>
                            <td className="py-3.5 px-4 text-[#A6A09A] tabular-nums whitespace-nowrap">
                              {formatShortDate(u.createdAt)}
                            </td>
                            <td className={`py-3.5 px-4 font-semibold capitalize whitespace-nowrap ${statusColor}`}>
                              {accStatus}
                            </td>
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <select
                                value={u.role}
                                disabled={isSelf}
                                onChange={async (e) => {
                                  await updateUserRole(u.uid, e.target.value as UserRole, user);
                                  await refreshAll();
                                  showToast(`Updated ${u.displayName}'s role.`);
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-[#151412] border border-[#D4AF37]/30 text-xs text-[#F8F5ED] disabled:opacity-60"
                              >
                                <option value="admin">Admin</option>
                                <option value="designer">Designer</option>
                                <option value="teacher">Teacher</option>
                              </select>
                            </td>
                            <td className="py-3.5 px-5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2 justify-end">
                                {isPendingReq && (
                                  <>
                                    <button
                                      onClick={async () => {
                                        await approveDesignerRequest(u.uid, u.displayName, user);
                                        await refreshAll();
                                        showToast(`Approved ${u.displayName} as Designer.`);
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 hover:bg-emerald-500/30 font-medium cursor-pointer"
                                    >
                                      <Check className="w-3 h-3" />
                                      Approve
                                    </button>
                                    <button
                                      onClick={async () => {
                                        await rejectDesignerRequest(u.uid, u.displayName, user);
                                        await refreshAll();
                                        showToast(`Declined ${u.displayName}'s request.`);
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 text-rose-300 border border-rose-500/35 hover:bg-rose-500/25 font-medium cursor-pointer"
                                    >
                                      <X className="w-3 h-3" />
                                      Reject
                                    </button>
                                  </>
                                )}
                                {!isSelf && !isPendingReq && accStatus === 'active' && (
                                  <button
                                    onClick={async () => {
                                      await setUserAccountStatus(
                                        u.uid,
                                        'suspended',
                                        u.displayName,
                                        user
                                      );
                                      await refreshAll();
                                      showToast(`Suspended ${u.displayName}.`);
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-500/30 text-amber-300 hover:bg-amber-500/15 cursor-pointer"
                                  >
                                    <Ban className="w-3 h-3" />
                                    Suspend
                                  </button>
                                )}
                                {!isSelf && (accStatus === 'suspended' || accStatus === 'rejected') && (
                                  <button
                                    onClick={async () => {
                                      await setUserAccountStatus(
                                        u.uid,
                                        'active',
                                        u.displayName,
                                        user
                                      );
                                      await refreshAll();
                                      showToast(`Restored ${u.displayName}.`);
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/15 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    Restore
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ADMIN ACTIVITY TIMELINE */}
          {tab === 'activity' && user.role === 'admin' && (
            <div className="space-y-5">
              <h2 className="font-display text-2xl font-semibold text-[#F8F5ED]">Platform Activity Timeline</h2>
              <div className="panel-hairline rounded-2xl divide-y divide-[#F8F5ED]/8">
                {logs.length === 0 ? (
                  <p className="p-8 text-center text-xs text-[#A6A09A]">No activity recorded yet.</p>
                ) : (
                  logs.map((l) => (
                    <div key={l.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="font-semibold text-[#F8F5ED]">{l.actorName}</span>{' '}
                        <span className="text-[#A6A09A]">({l.actorRole})</span>{' '}
                        <span className="text-[#CFC8BC]">— {l.action}:</span>{' '}
                        <span className="text-[#F5D47A]">{l.target}</span>
                      </div>
                      <span className="text-[#A6A09A] tabular-nums">{formatShortDate(l.createdAt)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Template Preview Modal */}
      <AnimatePresence>
      {previewTpl && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="panel-obsidian rounded-2xl max-w-4xl w-full p-6 space-y-5 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs text-[#D4AF37] capitalize">
                  {previewTpl.category} · {previewTpl.status}
                </p>
                <h3 className="font-display text-2xl font-semibold text-[#F8F5ED]">{previewTpl.title}</h3>
              </div>
              <div className="flex items-center gap-2.5">
                <div className="inline-flex items-center bg-[#0C0B09] border border-[#D4AF37]/25 rounded-lg p-0.5 text-[11px]">
                  <button
                    onClick={() => setModalViewMode('2d')}
                    className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                      modalViewMode === '2d'
                        ? 'bg-[#D4AF37] text-[#080808] font-semibold'
                        : 'text-[#A6A09A] hover:text-[#F8F5ED]'
                    }`}
                  >
                    2D Flat
                  </button>
                  <button
                    onClick={() => setModalViewMode('3d')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md transition-colors cursor-pointer ${
                      modalViewMode === '3d'
                        ? 'bg-[#D4AF37] text-[#080808] font-semibold'
                        : 'text-[#A6A09A] hover:text-[#F8F5ED]'
                    }`}
                  >
                    <Box className="w-3 h-3" />
                    3D Frame
                  </button>
                </div>
                <button
                  onClick={() => setPreviewTpl(null)}
                  className="p-2 rounded-lg text-[#A6A09A] hover:text-[#F8F5ED] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="bg-[#080808] p-4 rounded-xl flex justify-center border border-[#F8F5ED]/6">
              {modalViewMode === '3d' ? (
                <Suspense
                  fallback={
                    <div className="w-full h-[380px] flex items-center justify-center text-xs text-[#A6A09A]">
                      Preparing 3D gold frame...
                    </div>
                  }
                >
                  <Certificate3DPreview
                    template={previewTpl}
                    className="w-full h-[380px] sm:h-[430px] rounded-lg overflow-hidden"
                  />
                </Suspense>
              ) : (
                <div className={previewTpl.orientation === 'portrait' ? 'w-1/2 mx-auto' : 'w-full max-w-2xl'}>
                  <CertificateRenderer template={previewTpl} scale={1.2} className="rounded-md" />
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2.5">
              {user.role === 'admin' && previewTpl.status === 'pending' && (
                <>
                  <button
                    onClick={async () => {
                      await handleStatusChange(previewTpl, 'published');
                      setPreviewTpl(null);
                    }}
                    className="btn-gold inline-flex items-center gap-1.5 px-5 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve &amp; Publish
                  </button>
                  <button
                    onClick={() => {
                      setRejectModalTpl(previewTpl);
                      setPreviewTpl(null);
                    }}
                    className="px-4 py-2 rounded-lg border border-rose-500/40 text-xs text-rose-300 cursor-pointer"
                  >
                    Reject with Note
                  </button>
                </>
              )}
              {(user.role === 'admin' || previewTpl.creatorId === user.uid) && (
                <button
                  onClick={() => {
                    onOpenDesigner(previewTpl);
                    setPreviewTpl(null);
                  }}
                  className="px-4 py-2 rounded-lg border border-[#D4AF37]/40 text-xs text-[#F5D47A] cursor-pointer"
                >
                  Open in Designer
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Reject Reason Modal */}
      {rejectModalTpl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80">
          <div className="panel-obsidian rounded-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="font-display text-xl font-semibold text-[#F8F5ED]">
              Reject "{rejectModalTpl.title}"
            </h3>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Explain what the designer should adjust..."
              className="w-full px-3 py-2.5 rounded-lg bg-[#151412] border border-[#F8F5ED]/15 text-xs text-[#F8F5ED] focus:border-[#D4AF37] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setRejectModalTpl(null)}
                className="px-4 py-2 rounded-lg text-xs text-[#A6A09A] cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  await handleStatusChange(
                    rejectModalTpl,
                    'rejected',
                    rejectReason.trim() || 'Please refine layout alignment and typography.'
                  );
                  setRejectModalTpl(null);
                }}
                className="px-4 py-2 rounded-lg bg-rose-500/25 border border-rose-500/40 text-xs text-rose-200 font-semibold cursor-pointer"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-full bg-[#171511] border border-[#D4AF37]/50 text-xs font-medium text-[#F5D47A] shadow-xl inline-flex items-center gap-2">
          <CheckCircle2 className="w-3.5 h-3.5" />
          {toast}
        </div>
      )}
    </div>
  );
}
