import { lazy, Suspense, useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  FileSpreadsheet,
  Layers,
  Leaf,
  QrCode,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { BrandMark } from './BrandMark.tsx';
import { CertificateRenderer } from './CertificateRenderer.tsx';
import { STARTER_PRESETS } from '../lib/templates.ts';
import type { CertificateTemplate, UserProfile } from '../types.ts';

const GoldenStageEnvironment = lazy(() =>
  import('./GoldenStageEnvironment.tsx').then((m) => ({ default: m.GoldenStageEnvironment }))
);

interface LandingPageProps {
  user: UserProfile | null;
  authLoading: boolean;
  onSignIn: () => void;
  onEnterWorkspace: () => void;
  onOpenVerify: (certId?: string) => void;
}

export function LandingPage({
  user,
  authLoading,
  onSignIn,
  onEnterWorkspace,
  onOpenVerify,
}: LandingPageProps) {
  const showcaseTemplates = useMemo<CertificateTemplate[]>(
    () =>
      STARTER_PRESETS.map((p, idx) => ({
        ...p,
        id: `showcase-${idx}`,
        status: 'published',
        creatorId: 'studio',
        creatorName: 'CertiForge Studio',
      })),
    []
  );

  return (
    <div className="min-h-screen bg-[#080808] text-[#F8F5ED] overflow-x-clip">
      {/* Top Bar — clean 3-zone contract */}
      <header className="fixed top-0 inset-x-0 z-40 border-b border-[#D4AF37]/15 bg-[#080808]/75 backdrop-blur-md">
        <div className="max-w-[1380px] mx-auto h-16 px-6 md:px-10 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 text-lg font-display font-semibold tracking-wide text-[#F8F5ED] whitespace-nowrap shrink-0"
          >
            <BrandMark className="w-7 h-7" />
            <span>CertiForge 3D</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm text-[#CFC8BC]">
            <a href="#features" className="hover:text-[#F5D47A] transition-colors whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#workflow" className="hover:text-[#F5D47A] transition-colors whitespace-nowrap shrink-0">
              Workflow
            </a>
            <a href="#templates" className="hover:text-[#F5D47A] transition-colors whitespace-nowrap shrink-0">
              Templates
            </a>
            <button
              onClick={() => onOpenVerify()}
              className="hover:text-[#F5D47A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Verify
            </button>
          </nav>

          <button
            onClick={user ? onEnterWorkspace : onSignIn}
            disabled={authLoading}
            className="btn-gold inline-flex items-center gap-2 px-5 py-2 rounded-full text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <span>{user ? 'Open Studio' : authLoading ? 'Loading...' : 'Get Started'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Hero Section with Full-Screen Cinematic Golden Award Stage */}
      <section id="top" className="relative min-h-screen w-full flex items-center overflow-hidden bg-[#090604]">
        {/* Full-screen edge-to-edge 3D Cinematic Golden Stage */}
        <div className="absolute inset-0 w-full h-full z-0">
          <Suspense fallback={<div className="w-full h-full bg-[#090604]" />}>
            <GoldenStageEnvironment variant="hero" />
          </Suspense>
        </div>

        {/* Seamless radial golden glow + subtle architectural grid */}
        <div
          className="pointer-events-none absolute inset-0 z-[1]"
          style={{
            background:
              'radial-gradient(ellipse 60% 65% at 72% 52%, rgba(212,175,55,0.14) 0%, rgba(140,104,32,0.05) 42%, rgba(8,8,8,0) 75%)',
          }}
        />
        {/* Smooth directional vignette for sharp typography legibility without any hard seam */}
        <div
          className="pointer-events-none absolute inset-0 z-[1]"
          style={{
            background:
              'linear-gradient(90deg, rgba(8,8,8,0.88) 0%, rgba(8,8,8,0.68) 32%, rgba(8,8,8,0.18) 58%, rgba(8,8,8,0) 100%)',
          }}
        />
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-32 z-[1]"
          style={{
            background: 'linear-gradient(to top, #080808 0%, rgba(8,8,8,0.5) 45%, rgba(8,8,8,0) 100%)',
          }}
        />
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-28 z-[1]"
          style={{
            background: 'linear-gradient(to bottom, rgba(8,8,8,0.72) 0%, rgba(8,8,8,0) 100%)',
          }}
        />

        {/* Semantic Hero Typography Overlay (no backdrop-blur over WebGL) */}
        <div className="relative z-10 max-w-[1380px] mx-auto w-full px-6 md:px-10 pt-28 pb-16 lg:pt-24 lg:pb-16">
          <div className="max-w-xl">
            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              className="text-xs tracking-[0.22em] uppercase text-[#D4AF37] mb-5 font-medium"
            >
              Enterprise Credential Automation
            </motion.p>

            <motion.h1
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
              className="font-display text-[clamp(2.75rem,5.2vw,4.75rem)] leading-[1.06] tracking-tight font-semibold mb-6"
            >
              <span className="text-gold-gradient block">CERTIFORGE</span>
              <span className="text-[#F8F5ED] block text-[0.58em] mt-2 font-medium leading-[1.2]">
                Design once. Generate{' '}
                <span className="italic text-[#F5D47A] font-normal">thousands.</span>
              </span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
              className="text-base md:text-lg text-[#A6A09A] leading-relaxed max-w-md mb-9"
            >
              Craft gold-standard certificates in a drag-and-drop studio, enforce admin review
              before publication, issue bulk PDFs &amp; ZIP archives from CSV, and verify every
              credential by QR code.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-wrap items-center gap-4 mb-14"
            >
              <button
                onClick={user ? onEnterWorkspace : onSignIn}
                className="btn-gold inline-flex items-center gap-2.5 px-7 py-3.5 rounded-full text-sm font-semibold whitespace-nowrap cursor-pointer"
              >
                <span>{user ? 'Open Dashboard' : 'Explore Platform'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                onClick={() => onOpenVerify()}
                className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-full text-sm font-medium border border-[#D4AF37]/40 text-[#F8F5ED] hover:border-[#F5D47A] hover:text-[#F5D47A] transition-colors whitespace-nowrap cursor-pointer bg-[#080808]/60"
              >
                <QrCode className="w-4 h-4 text-[#D4AF37]" />
                <span>Verify Certificate</span>
              </button>
            </motion.div>

            {/* Quiet Hero Proof Strip (no pills, no pulsing dots) */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.7, delay: 0.32 }}
              className="flex flex-wrap items-center gap-x-8 gap-y-3 pt-6 border-t border-[#D4AF37]/20 text-sm text-[#CFC8BC]"
            >
              <span className="inline-flex items-center gap-2">
                <Zap className="w-4 h-4 text-[#D4AF37]" />
                Automated PDF &amp; ZIP
              </span>
              <span className="inline-flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
                QR-Verified Records
              </span>
              <span className="inline-flex items-center gap-2">
                <Leaf className="w-4 h-4 text-[#D4AF37]" />
                Paperless Credentials
              </span>
            </motion.div>
          </div>
        </div>
      </section>

      <div className="gold-divider" />

      {/* Features Bento Grid */}
      <section id="features" className="max-w-[1380px] mx-auto px-6 md:px-10 py-24">
        <div className="max-w-2xl mb-14">
          <p className="text-xs tracking-[0.2em] uppercase text-[#D4AF37] mb-3 font-medium">
            Built for Institutions &amp; Events
          </p>
          <h2 className="font-display text-3xl md:text-5xl font-semibold leading-tight text-[#F8F5ED]">
            One studio connecting designers, reviewers, and educators.
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <article className="md:col-span-2 panel-obsidian rounded-2xl p-8 md:p-10 flex flex-col justify-between min-h-[260px]">
            <div>
              <Layers className="w-6 h-6 text-[#F5D47A] mb-5" />
              <h3 className="font-display text-2xl font-semibold text-[#F8F5ED] mb-3">
                01. Visual Certificate Designer Studio
              </h3>
              <p className="text-[#A6A09A] leading-relaxed max-w-xl">
                Position typography, crests, embossed gold seals, uploaded logos, signatures, and
                dynamic placeholders like <span className="font-mono text-[#F5D47A] text-sm">{'{{student_name}}'}</span>{' '}
                and <span className="font-mono text-[#F5D47A] text-sm">{'{{certificate_id}}'}</span> on
                landscape or portrait canvases with instant high-DPI preview.
              </p>
            </div>
            <div className="flex flex-wrap gap-6 pt-6 mt-8 border-t border-[#F8F5ED]/10 text-xs text-[#CFC8BC] tabular-nums">
              <span>4 Luxury Presets</span>
              <span aria-hidden="true">·</span>
              <span>Landscape &amp; Portrait</span>
              <span aria-hidden="true">·</span>
              <span>Drag, Resize &amp; Layers</span>
            </div>
          </article>

          <article className="panel-hairline rounded-2xl p-8 flex flex-col justify-between min-h-[260px]">
            <div>
              <ShieldCheck className="w-6 h-6 text-[#D4AF37] mb-5" />
              <h3 className="font-display text-2xl font-semibold text-[#F8F5ED] mb-3">
                02. Role-Gated Approvals
              </h3>
              <p className="text-[#A6A09A] leading-relaxed text-sm">
                Templates move cleanly through Draft, Pending Approval, Approved or Rejected with
                review feedback, and Published. Only approved and published designs appear in
                bulk issuance.
              </p>
            </div>
            <p className="text-xs text-[#D4AF37] pt-6 mt-6 border-t border-[#F8F5ED]/10">
              Admin · Designer · Teacher
            </p>
          </article>

          <article className="panel-hairline rounded-2xl p-8 flex flex-col justify-between min-h-[260px]">
            <div>
              <FileSpreadsheet className="w-6 h-6 text-[#D4AF37] mb-5" />
              <h3 className="font-display text-2xl font-semibold text-[#F8F5ED] mb-3">
                03. Smart CSV Bulk Engine
              </h3>
              <p className="text-[#A6A09A] leading-relaxed text-sm">
                Upload any spreadsheet to auto-detect headers, map columns to placeholders, catch
                duplicate or missing rows, and export genuine PDFs or a complete ZIP archive with
                a verification manifest CSV.
              </p>
            </div>
            <p className="text-xs text-[#D4AF37] pt-6 mt-6 border-t border-[#F8F5ED]/10">
              PapaParse · pdf-lib · JSZip
            </p>
          </article>

          <article className="md:col-span-2 panel-obsidian rounded-2xl p-8 md:p-10 flex flex-col justify-between min-h-[260px]">
            <div>
              <QrCode className="w-6 h-6 text-[#F5D47A] mb-5" />
              <h3 className="font-display text-2xl font-semibold text-[#F8F5ED] mb-3">
                04. Instant Public QR Verification
              </h3>
              <p className="text-[#A6A09A] leading-relaxed max-w-xl">
                Every issued certificate receives a unique verification ID embedded directly into
                the certificate QR code. Anyone—employers, universities, or students—can scan and
                confirm authenticity in seconds with zero account required.
              </p>
            </div>
            <div className="flex items-center justify-between flex-wrap gap-4 pt-6 mt-8 border-t border-[#F8F5ED]/10">
              <span className="font-mono text-xs text-[#A6A09A]">
                Zero recipient email exposure on public lookup
              </span>
              <button
                onClick={() => onOpenVerify()}
                className="text-sm text-[#F5D47A] hover:underline inline-flex items-center gap-1.5 cursor-pointer"
              >
                Try verification lookup
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </article>
        </div>
      </section>

      {/* Workflow Section */}
      <section id="workflow" className="border-y border-[#D4AF37]/15 bg-[#0D0C0A]">
        <div className="max-w-[1380px] mx-auto px-6 md:px-10 py-24">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-14">
            <div className="max-w-xl">
              <p className="text-xs tracking-[0.2em] uppercase text-[#D4AF37] mb-3 font-medium">
                End-to-End Pipeline
              </p>
              <h2 className="font-display text-3xl md:text-4xl font-semibold text-[#F8F5ED]">
                From blank canvas to verified ZIP archive in three steps.
              </h2>
            </div>
            <button
              onClick={user ? onEnterWorkspace : onSignIn}
              className="btn-gold inline-flex items-center gap-2 px-6 py-3 rounded-full text-sm font-semibold self-start md:self-auto cursor-pointer whitespace-nowrap"
            >
              Launch Free Workspace
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-10">
            {[
              {
                num: '01',
                title: 'Design & Submit',
                icon: Award,
                copy: 'Designers compose ornate certificates with logos, signatures, and dynamic placeholders, then submit for review.',
              },
              {
                num: '02',
                title: 'Approve & Publish',
                icon: CheckCircle2,
                copy: 'Administrators inspect live previews, leave feedback when revisions are needed, and publish trusted templates.',
              },
              {
                num: '03',
                title: 'Upload CSV & Issue',
                icon: FileSpreadsheet,
                copy: 'Teachers map CSV columns, validate duplicates, generate real PDFs + ZIP, and register every QR ID publicly.',
              },
            ].map((step) => {
              const Icon = step.icon;
              return (
                <div key={step.num} className="pt-6 border-t border-[#D4AF37]/30">
                  <div className="flex items-center justify-between mb-5">
                    <span className="font-display text-3xl text-[#D4AF37]/90 font-semibold tabular-nums">
                      {step.num}
                    </span>
                    <Icon className="w-5 h-5 text-[#F5D47A]" />
                  </div>
                  <h3 className="font-display text-xl font-semibold text-[#F8F5ED] mb-2">
                    {step.title}
                  </h3>
                  <p className="text-sm text-[#A6A09A] leading-relaxed">{step.copy}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Live Certificate Template Gallery with Subtle Golden Stage Backdrop */}
      <section id="templates" className="relative overflow-hidden bg-[#090604] border-b border-[#D4AF37]/15">
        <div className="pointer-events-none absolute inset-0 z-0 opacity-75">
          <Suspense fallback={null}>
            <GoldenStageEnvironment variant="showcase" />
          </Suspense>
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, #080808 0%, rgba(9,6,4,0.52) 22%, rgba(9,6,4,0.52) 78%, #080808 100%)',
            }}
          />
        </div>
        <div className="relative z-10 max-w-[1380px] mx-auto px-6 md:px-10 py-24">
        <div className="max-w-2xl mb-14">
          <p className="text-xs tracking-[0.2em] uppercase text-[#D4AF37] mb-3 font-medium">
            Curated Starter Library
          </p>
          <h2 className="font-display text-3xl md:text-4xl font-semibold text-[#F8F5ED] mb-3">
            Rendered live from the exact PDF generation engine.
          </h2>
          <p className="text-[#A6A09A] text-sm md:text-base">
            Every preview below is generated client-side using the same high-DPI canvas pipeline
            that powers your bulk PDF and ZIP exports.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7 items-start">
          {showcaseTemplates.map((tpl) => (
            <div key={tpl.id} className="panel-hairline rounded-2xl overflow-hidden flex flex-col">
              <div className="p-4 bg-[#0B0A09] flex items-center justify-center min-h-[240px]">
                <div className={tpl.orientation === 'portrait' ? 'w-3/5 mx-auto' : 'w-full'}>
                  <CertificateRenderer
                    template={tpl}
                    scale={1}
                    className="rounded-lg shadow-[0_18px_50px_-15px_rgba(0,0,0,0.8)]"
                  />
                </div>
              </div>
              <div className="p-6 flex-1 flex flex-col justify-between gap-4 border-t border-[#F8F5ED]/8">
                <div>
                  <p className="text-xs text-[#D4AF37] mb-1.5">
                    {tpl.category} · {tpl.orientation === 'landscape' ? 'Landscape' : 'Portrait'}
                  </p>
                  <h3 className="font-display text-lg font-semibold text-[#F8F5ED] mb-1">
                    {tpl.title}
                  </h3>
                  <p className="text-xs text-[#A6A09A] leading-relaxed">{tpl.description}</p>
                </div>
                <button
                  onClick={user ? onEnterWorkspace : onSignIn}
                  className="text-sm font-medium text-[#F5D47A] hover:text-[#F8F5ED] inline-flex items-center gap-1.5 transition-colors self-start cursor-pointer"
                >
                  Customize in Studio
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
        </div>
      </section>

      {/* Final Conversion CTA */}
      <section className="max-w-[1380px] mx-auto px-6 md:px-10 pb-24">
        <div className="panel-obsidian rounded-3xl p-10 md:p-16 text-center relative overflow-hidden">
          <div className="gold-halo absolute inset-0 pointer-events-none" />
          <div className="relative z-10 max-w-2xl mx-auto">
            <h2 className="font-display text-3xl md:text-5xl font-semibold text-[#F8F5ED] mb-4">
              Ready to automate your next ceremony?
            </h2>
            <p className="text-[#A6A09A] mb-8 text-base">
              Sign in or create an account to access your role-based dashboard, visual designer,
              bulk CSV generator, and live verification registry.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-4">
              <button
                onClick={user ? onEnterWorkspace : onSignIn}
                className="btn-gold inline-flex items-center gap-2 px-8 py-3.5 rounded-full text-sm font-semibold cursor-pointer"
              >
                {user ? 'Go to Workspace' : 'Start Free Demo'}
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                onClick={() => onOpenVerify()}
                className="inline-flex items-center gap-2 px-7 py-3.5 rounded-full text-sm font-medium border border-[#D4AF37]/35 text-[#F8F5ED] hover:border-[#F5D47A] transition-colors cursor-pointer"
              >
                Check a Certificate ID
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-[#D4AF37]/15 py-10">
        <div className="max-w-[1380px] mx-auto px-6 md:px-10 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-[#A6A09A]">
          <div className="inline-flex items-center gap-2 text-[#F8F5ED] font-display font-medium">
            <BrandMark className="w-5 h-5" />
            <span>CertiForge 3D</span>
          </div>
          <div className="flex items-center gap-6 text-xs">
            <a href="#features" className="hover:text-[#F5D47A] transition-colors">Features</a>
            <a href="#workflow" className="hover:text-[#F5D47A] transition-colors">Workflow</a>
            <a href="#templates" className="hover:text-[#F5D47A] transition-colors">Templates</a>
            <button onClick={() => onOpenVerify()} className="hover:text-[#F5D47A] transition-colors cursor-pointer">
              Verify
            </button>
          </div>
          <p className="text-xs">© {new Date().getFullYear()} CertiForge 3D. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
