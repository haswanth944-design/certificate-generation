import { lazy, Suspense, useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Printer,
  QrCode,
  Search,
  ShieldAlert,
  ShieldX,
} from 'lucide-react';
import { BrandMark } from './BrandMark.tsx';
import { verifyCertificatePublic } from '../lib/dbService.ts';
import { buildVerifyUrl, generateQrDataUrl } from '../lib/pdfGenerator.ts';
import type { CertificateRecord } from '../types.ts';

const GoldenStageEnvironment = lazy(() =>
  import('./GoldenStageEnvironment.tsx').then((m) => ({ default: m.GoldenStageEnvironment }))
);

interface VerifyPageProps {
  initialCertId?: string;
  onBack: () => void;
}

export function VerifyPage({ initialCertId = '', onBack }: VerifyPageProps) {
  const [queryId, setQueryId] = useState(initialCertId);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [record, setRecord] = useState<CertificateRecord | null>(null);
  const [qrImg, setQrImg] = useState<string>('');

  const runLookup = async (idToCheck: string) => {
    const clean = idToCheck.trim().toUpperCase();
    if (!clean) return;
    setLoading(true);
    setSearched(true);
    try {
      const res = await verifyCertificatePublic(clean);
      setRecord(res);
      if (res) {
        const qr = await generateQrDataUrl(buildVerifyUrl(res.certificateId), '#14110B', '#FFFFFF');
        setQrImg(qr);
      } else {
        setQrImg('');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialCertId) {
      setQueryId(initialCertId);
      runLookup(initialCertId);
    }
  }, [initialCertId]);

  const isVerifiedSuccess = !loading && Boolean(record) && record?.status === 'valid';

  return (
    <div className="min-h-screen text-[#F8F5ED] flex flex-col relative overflow-x-hidden bg-[#090604]">
      <div className="fixed inset-0 z-0 pointer-events-none">
        <Suspense fallback={<div className="w-full h-full bg-[#090604]" />}>
          <GoldenStageEnvironment variant={isVerifiedSuccess ? 'verify' : 'dashboard'} />
        </Suspense>
        <div
          className="absolute inset-0"
          style={{
            background: isVerifiedSuccess
              ? 'radial-gradient(ellipse 72% 72% at 50% 48%, rgba(9,6,4,0.18) 0%, rgba(9,6,4,0.72) 100%)'
              : 'radial-gradient(ellipse 80% 80% at 50% 48%, rgba(9,6,4,0.28) 0%, rgba(9,6,4,0.78) 100%)',
          }}
        />
      </div>

      <header className="relative z-10 border-b border-[#D4AF37]/16 bg-[#090604]/76">
        <div className="max-w-5xl mx-auto h-16 px-6 flex items-center justify-between gap-4">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-2 text-sm text-[#CFC8BC] hover:text-[#F5D47A] transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <div className="inline-flex items-center gap-2 font-display font-semibold text-[#F8F5ED]">
            <BrandMark className="w-6 h-6" />
            <span>CertiForge Verification</span>
          </div>
          <div className="w-16" />
        </div>
      </header>

      <main className="relative z-10 flex-1 max-w-3xl w-full mx-auto px-6 py-16">
        <div className="text-center mb-10">
          <p className="text-xs uppercase tracking-[0.22em] text-[#D4AF37] mb-3">
            Public Credential Registry
          </p>
          <h1 className="font-display text-3xl md:text-5xl font-semibold text-[#F8F5ED] mb-3">
            Verify Certificate Authenticity
          </h1>
          <p className="text-sm text-[#A6A09A] max-w-lg mx-auto">
            Enter a unique Certificate ID or scan the QR code printed on any CertiForge 3D
            credential to confirm its issuance record instantly.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runLookup(queryId);
          }}
          className="flex flex-col sm:flex-row gap-3 mb-10"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#A6A09A] absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryId}
              onChange={(e) => setQueryId(e.target.value)}
              placeholder="e.g. CF-2026-A8K2M9"
              className="w-full pl-11 pr-4 py-3.5 rounded-xl bg-[#111111] border border-[#D4AF37]/25 focus:border-[#F5D47A] focus:outline-none text-sm font-mono tracking-wider text-[#F8F5ED] placeholder:text-[#A6A09A]/60"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !queryId.trim()}
            className="btn-gold px-7 py-3.5 rounded-xl text-sm font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {loading ? 'Checking...' : 'Verify ID'}
          </button>
        </form>

        {loading && (
          <div className="panel-obsidian rounded-2xl p-12 text-center">
            <QrCode className="w-8 h-8 text-[#D4AF37] mx-auto mb-3" />
            <p className="text-sm text-[#A6A09A]">Querying official issuance record...</p>
          </div>
        )}

        {!loading && searched && !record && (
          <div className="panel-hairline rounded-2xl p-10 text-center">
            <ShieldX className="w-10 h-10 text-rose-400 mx-auto mb-4" />
            <h2 className="font-display text-2xl font-semibold text-[#F8F5ED] mb-2">
              Certificate Not Found
            </h2>
            <p className="text-sm text-[#A6A09A] max-w-md mx-auto">
              No issued certificate matches <span className="font-mono text-[#F8F5ED]">{queryId}</span>.
              Check the ID printed beneath the QR code and try again.
            </p>
          </div>
        )}

        {!loading && record && (
          <div className="panel-obsidian rounded-2xl overflow-hidden">
            <div className="p-8 border-b border-[#D4AF37]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                {record.status === 'valid' ? (
                  <CheckCircle2 className="w-9 h-9 text-emerald-400 shrink-0" />
                ) : (
                  <ShieldAlert className="w-9 h-9 text-amber-400 shrink-0" />
                )}
                <div>
                  <p
                    className={`text-xs font-semibold uppercase tracking-[0.18em] ${
                      record.status === 'valid' ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {record.status === 'valid' ? 'Authentic & Verified' : 'Revoked Credential'}
                  </p>
                  <h2 className="font-display text-2xl md:text-3xl font-semibold text-[#F8F5ED]">
                    {record.studentName}
                  </h2>
                </div>
              </div>
              {qrImg && (
                <div className="bg-white p-2 rounded-lg shrink-0 self-start sm:self-center">
                  <img src={qrImg} alt="Verification QR" className="w-20 h-20 block" />
                </div>
              )}
            </div>

            <div className="p-8 grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm">
              <div>
                <p className="text-xs text-[#A6A09A] mb-1">Certificate ID</p>
                <p className="font-mono text-[#F5D47A] font-medium">{record.certificateId}</p>
              </div>
              <div>
                <p className="text-xs text-[#A6A09A] mb-1">Issue Date</p>
                <p className="text-[#F8F5ED] font-medium tabular-nums">{record.issueDate}</p>
              </div>
              <div>
                <p className="text-xs text-[#A6A09A] mb-1">Event / Achievement</p>
                <p className="text-[#F8F5ED] font-medium">{record.eventName}</p>
              </div>
              <div>
                <p className="text-xs text-[#A6A09A] mb-1">Issuing Organization</p>
                <p className="text-[#F8F5ED] font-medium">{record.organization}</p>
              </div>
              <div>
                <p className="text-xs text-[#A6A09A] mb-1">Template Design</p>
                <p className="text-[#F8F5ED]">{record.templateTitle}</p>
              </div>
              <div>
                <p className="text-xs text-[#A6A09A] mb-1">Issued By</p>
                <p className="text-[#F8F5ED]">{record.issuerName}</p>
              </div>
            </div>

            <div className="px-8 py-5 bg-[#0C0B09] border-t border-[#F8F5ED]/8 flex flex-wrap items-center justify-between gap-4">
              <p className="text-xs text-[#A6A09A]">
                Verified against official CertiForge 3D issuance ledger.
              </p>
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 text-xs font-medium text-[#F5D47A] hover:text-[#F8F5ED] transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Record
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
