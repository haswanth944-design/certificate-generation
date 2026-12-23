import { useMemo, useState } from 'react';
import Papa from 'papaparse';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Mail,
  UploadCloud,
} from 'lucide-react';
import type { CertificateTemplate, UserProfile } from '../types.ts';
import { DYNAMIC_PLACEHOLDERS } from '../types.ts';
import { CertificateRenderer } from './CertificateRenderer.tsx';
import {
  generateBulkZip,
  generateCertificatePdfBytes,
  sanitizeFileName,
  triggerBlobDownload,
} from '../lib/pdfGenerator.ts';
import { issueCertificateBatch } from '../lib/dbService.ts';
import { makeCertificateId } from '../firebase.ts';

export interface EmailCampaignDraft {
  template: CertificateTemplate;
  rows: Array<Record<string, string>>;
  eventName: string;
  organization: string;
  totalCsvRows: number;
  validCertificateCount: number;
  invalidCount: number;
  duplicateCount: number;
  emptyRowCount: number;
}

interface BulkGeneratorProps {
  user: UserProfile;
  publishedTemplates: CertificateTemplate[];
  onBatchComplete: () => void;
  onOpenVerify: (certId: string) => void;
  onStartEmailCampaign?: (draft: EmailCampaignDraft) => void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const SAMPLE_CSV = `student_name,email,event_name,organization,date
Haswanth Kasarla,haswanth.kasarla@example.com,SustainTech Sprint 2K26,Innovation for a Sustainable Future,28 Dec 2026
Priya Nair,priya.nair@example.com,SustainTech Sprint 2K26,Innovation for a Sustainable Future,28 Dec 2026
Marcus Chen,marcus.chen@example.com,SustainTech Sprint 2K26,Innovation for a Sustainable Future,28 Dec 2026`;

function autoDetectColumn(headers: string[], key: string): string {
  const lower = headers.map((h) => ({ raw: h, norm: h.toLowerCase().replace(/[^a-z0-9]/g, '') }));
  const patterns: Record<string, string[]> = {
    student_name: ['studentname', 'name', 'fullname', 'recipient', 'participant', 'student'],
    email: ['email', 'emailaddress', 'recipientemail', 'studentemail', 'mail', 'contactemail'],
    event_name: ['eventname', 'event', 'course', 'program', 'workshop', 'hackathon', 'title'],
    date: ['date', 'issuedate', 'completedon', 'day'],
    certificate_id: ['certificateid', 'certid', 'id', 'rollno', 'code', 'serial'],
    organization: ['organization', 'org', 'institution', 'department', 'issuer', 'theme', 'college'],
  };
  const candidates = patterns[key] || [key];
  for (const cand of candidates) {
    const exact = lower.find((h) => h.norm === cand);
    if (exact) return exact.raw;
  }
  for (const cand of candidates) {
    const partial = lower.find((h) => h.norm.includes(cand));
    if (partial) return partial.raw;
  }
  return '';
}

export function BulkGenerator({
  user,
  publishedTemplates,
  onBatchComplete,
  onOpenVerify,
  onStartEmailCampaign,
}: BulkGeneratorProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(publishedTemplates[0]?.id || '');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Array<Record<string, string>>>([]);
  const [emptyRowCount, setEmptyRowCount] = useState(0);
  const [fileName, setFileName] = useState<string>('');
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [defaultEvent, setDefaultEvent] = useState('SustainTech Sprint 2K26');
  const [defaultOrg, setDefaultOrg] = useState('Innovation for a Sustainable Future');
  const [defaultDate, setDefaultDate] = useState(
    new Date().toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' })
  );
  const [previewIdx, setPreviewIdx] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [preparingEmail, setPreparingEmail] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number; label: string } | null>(null);
  const [lastBatchResult, setLastBatchResult] = useState<{
    batchId: string;
    count: number;
    sampleCertId: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const selectedTemplate = useMemo(
    () => publishedTemplates.find((t) => t.id === selectedTemplateId) || publishedTemplates[0] || null,
    [publishedTemplates, selectedTemplateId]
  );

  // Process CSV text via PapaParse (keep empty rows counted explicitly instead of silently dropping)
  const parseCsvString = (csvText: string, label: string) => {
    setErrorMsg(null);
    Papa.parse<Record<string, string>>(csvText, {
      header: true,
      skipEmptyLines: false,
      transformHeader: (h) => h.trim(),
      complete: (results) => {
        const fields = results.meta.fields?.filter(Boolean) || [];
        const allRows = results.data || [];
        const nonEmptyRows = allRows.filter((r) =>
          Object.values(r).some((v) => String(v || '').trim() !== '')
        );
        const empties = Math.max(0, allRows.length - nonEmptyRows.length);
        if (fields.length === 0 || nonEmptyRows.length === 0) {
          setErrorMsg('No valid CSV headers or data rows detected.');
          return;
        }
        setHeaders(fields);
        setRawRows(nonEmptyRows);
        setEmptyRowCount(empties);
        setFileName(label);
        const detected: Record<string, string> = {};
        for (const p of DYNAMIC_PLACEHOLDERS) {
          const key = p.key.replace(/[{}]/g, '');
          detected[key] = autoDetectColumn(fields, key);
        }
        setMapping(detected);
        setPreviewIdx(0);
        setLastBatchResult(null);
        setStep(2);
      },
      error: (err: Error) => {
        setErrorMsg(`CSV parse failed: ${err.message}`);
      },
    });
  };

  const handleFile = (file: File) => {
    if (!file.name.toLowerCase().endsWith('.csv') && file.type !== 'text/csv') {
      setErrorMsg('Please upload a valid .csv spreadsheet file.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => parseCsvString(String(reader.result || ''), file.name);
    reader.readAsText(file);
  };

  // Resolved & validated certificate + email distribution rows
  const validation = useMemo(() => {
    const seenIds = new Set<string>();
    const seenNames = new Map<string, number>();
    const seenEmails = new Map<string, number>();
    const validRows: Array<Record<string, string>> = [];
    const emailEligibleRows: Array<Record<string, string>> = [];
    const issues: Array<{ row: number; message: string; severity: 'error' | 'warning' }> = [];
    let missingNameCount = 0;
    let missingEmailCount = 0;
    let invalidEmailCount = 0;
    let duplicateEmailCount = 0;

    rawRows.forEach((raw, idx) => {
      const studentName = String(raw[mapping.student_name] || '').trim();
      const rawEmail = mapping.email ? String(raw[mapping.email] || '').trim().toLowerCase() : '';
      const rawId = mapping.certificate_id ? String(raw[mapping.certificate_id] || '').trim() : '';
      let certId = rawId ? rawId.replace(/[^a-zA-Z0-9_-]/g, '-').toUpperCase() : makeCertificateId();
      if (certId.length < 4) certId = makeCertificateId();

      if (!studentName) {
        missingNameCount++;
        issues.push({
          row: idx + 1,
          message: 'Missing student_name (excluded from certificates & emails).',
          severity: 'error',
        });
        return;
      }

      if (seenIds.has(certId)) {
        issues.push({
          row: idx + 1,
          message: `Duplicate Certificate ID "${certId}" regenerated automatically.`,
          severity: 'warning',
        });
        certId = makeCertificateId();
      }
      seenIds.add(certId);

      const lowerName = studentName.toLowerCase();
      if (seenNames.has(lowerName)) {
        issues.push({
          row: idx + 1,
          message: `Duplicate student name "${studentName}" (matches row ${seenNames.get(lowerName)}).`,
          severity: 'warning',
        });
      } else {
        seenNames.set(lowerName, idx + 1);
      }

      let emailStatus: 'ok' | 'missing' | 'invalid' | 'duplicate' = 'ok';
      if (mapping.email) {
        if (!rawEmail) {
          emailStatus = 'missing';
          missingEmailCount++;
          issues.push({
            row: idx + 1,
            message: `${studentName}: Missing email address (certificate valid for ZIP, skipped from email campaign).`,
            severity: 'error',
          });
        } else if (!EMAIL_RE.test(rawEmail)) {
          emailStatus = 'invalid';
          invalidEmailCount++;
          issues.push({
            row: idx + 1,
            message: `${studentName}: Invalid email format "${rawEmail}".`,
            severity: 'error',
          });
        } else if (seenEmails.has(rawEmail)) {
          emailStatus = 'duplicate';
          duplicateEmailCount++;
          issues.push({
            row: idx + 1,
            message: `${studentName}: Duplicate email "${rawEmail}" (already on row ${seenEmails.get(rawEmail)}).`,
            severity: 'warning',
          });
        } else {
          seenEmails.set(rawEmail, idx + 1);
        }
      } else {
        emailStatus = 'missing';
      }

      const rowObj: Record<string, string> = {
        student_name: studentName,
        email: emailStatus === 'ok' ? rawEmail : rawEmail,
        event_name: String(raw[mapping.event_name] || defaultEvent).trim() || defaultEvent,
        organization: String(raw[mapping.organization] || defaultOrg).trim() || defaultOrg,
        date: String(raw[mapping.date] || defaultDate).trim() || defaultDate,
        certificate_id: certId,
        _emailValid: emailStatus === 'ok' ? 'true' : 'false',
      };

      validRows.push(rowObj);
      if (emailStatus === 'ok') {
        emailEligibleRows.push(rowObj);
      }
    });

    if (emptyRowCount > 0) {
      issues.unshift({
        row: 0,
        message: `${emptyRowCount} empty spreadsheet row${emptyRowCount === 1 ? '' : 's'} detected and excluded.`,
        severity: 'warning',
      });
    }

    return {
      validRows,
      emailEligibleRows,
      issues,
      missingNameCount,
      missingEmailCount,
      invalidEmailCount,
      duplicateEmailCount,
      invalidTotal: missingNameCount + missingEmailCount + invalidEmailCount + emptyRowCount,
    };
  }, [rawRows, mapping, defaultEvent, defaultOrg, defaultDate, emptyRowCount]);

  // Keep stable generated IDs across previews once step 3 is entered
  const [lockedRows, setLockedRows] = useState<Array<Record<string, string>>>([]);
  const activeRows = step === 3 && lockedRows.length > 0 ? lockedRows : validation.validRows;
  const previewRow = activeRows[Math.min(previewIdx, Math.max(0, activeRows.length - 1))] || null;

  const proceedToPreview = () => {
    if (validation.validRows.length === 0) {
      setErrorMsg('Map at least one valid recipient name column before continuing.');
      return;
    }
    setLockedRows(validation.validRows);
    setPreviewIdx(0);
    setErrorMsg(null);
    setStep(3);
  };

  const handleDownloadSampleCsv = () => {
    triggerBlobDownload(new Blob([SAMPLE_CSV], { type: 'text/csv;charset=utf-8;' }), 'certiforge_sample_roster.csv');
  };

  const handleDownloadSinglePdf = async () => {
    if (!selectedTemplate || !previewRow) return;
    setGenerating(true);
    setErrorMsg(null);
    try {
      const pdfBytes = await generateCertificatePdfBytes(selectedTemplate, previewRow);
      triggerBlobDownload(
        new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
        `${sanitizeFileName(previewRow.student_name)}_${sanitizeFileName(previewRow.certificate_id)}.pdf`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateAllZip = async () => {
    if (!selectedTemplate || activeRows.length === 0) return;
    setGenerating(true);
    setErrorMsg(null);
    setProgress({ current: 0, total: activeRows.length, label: 'Registering verification records...' });
    try {
      // 1. Persist batch + all public verification certificate records in Firestore
      const { batchId, count } = await issueCertificateBatch({
        template: selectedTemplate,
        rows: activeRows,
        eventName: defaultEvent,
        organization: defaultOrg,
        actor: user,
      });

      // 2. Render real high-DPI PDFs & bundle into ZIP with manifest CSV
      const zipBlob = await generateBulkZip(selectedTemplate, activeRows, (current, total, currentName) => {
        setProgress({ current, total, label: `Rendering PDF for ${currentName}` });
      });

      triggerBlobDownload(
        zipBlob,
        `${sanitizeFileName(defaultEvent || selectedTemplate.title)}_${count}_certificates.zip`
      );

      setLastBatchResult({
        batchId,
        count,
        sampleCertId: activeRows[0]?.certificate_id || '',
      });
      onBatchComplete();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Bulk generation failed.');
    } finally {
      setGenerating(false);
      setProgress(null);
    }
  };

  const handlePrepareEmailDistribution = async () => {
    if (!selectedTemplate || !onStartEmailCampaign) return;
    const eligible = activeRows.filter((r) => r._emailValid === 'true' && r.email);
    if (eligible.length === 0) {
      setErrorMsg(
        'No valid email addresses found in this CSV. Go back to Column Mapping and map the email column.'
      );
      return;
    }

    setPreparingEmail(true);
    setErrorMsg(null);
    setProgress({
      current: 0,
      total: eligible.length,
      label: 'Registering unique QR verification records in Firestore...',
    });
    try {
      // Ensure every certificate ID exists publicly in /certificates before email links go out
      if (!lastBatchResult) {
        const { batchId, count } = await issueCertificateBatch({
          template: selectedTemplate,
          rows: eligible,
          eventName: defaultEvent,
          organization: defaultOrg,
          actor: user,
        });
        setLastBatchResult({
          batchId,
          count,
          sampleCertId: eligible[0]?.certificate_id || '',
        });
        onBatchComplete();
      }

      onStartEmailCampaign({
        template: selectedTemplate,
        rows: eligible,
        eventName: defaultEvent,
        organization: defaultOrg,
        totalCsvRows: rawRows.length + emptyRowCount,
        validCertificateCount: activeRows.length,
        invalidCount: validation.invalidTotal,
        duplicateCount: validation.duplicateEmailCount,
        emptyRowCount,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not prepare email campaign.');
    } finally {
      setPreparingEmail(false);
      setProgress(null);
    }
  };

  if (publishedTemplates.length === 0) {
    return (
      <div className="panel-hairline rounded-2xl p-12 text-center">
        <FileSpreadsheet className="w-10 h-10 text-[#D4AF37] mx-auto mb-4" />
        <h3 className="font-display text-2xl font-semibold text-[#F8F5ED] mb-2">
          No Published Templates Available
        </h3>
        <p className="text-sm text-[#A6A09A] max-w-md mx-auto">
          Only templates approved and published by an Administrator can be used for bulk certificate
          generation. Ask an Admin to publish a template first.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 3-Step Horizontal Progress Indicator */}
      <div className="panel-obsidian rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-6 md:gap-10">
          {[
            { num: 1, title: 'Upload CSV' },
            { num: 2, title: 'Map Columns' },
            { num: 3, title: 'Generate & Export' },
          ].map((s) => {
            const active = step === s.num;
            const done = step > s.num;
            return (
              <button
                key={s.num}
                onClick={() => {
                  if (s.num === 1 || (s.num === 2 && rawRows.length > 0) || (s.num === 3 && lockedRows.length > 0)) {
                    setStep(s.num as 1 | 2 | 3);
                  }
                }}
                className="flex items-center gap-2.5 cursor-pointer"
              >
                <span
                  className={`w-7 h-7 rounded-full text-xs font-semibold flex items-center justify-center transition-colors ${
                    active
                      ? 'bg-[#D4AF37] text-[#080808]'
                      : done
                        ? 'bg-[#D4AF37]/25 text-[#F5D47A] border border-[#D4AF37]/50'
                        : 'bg-[#1A1711] text-[#A6A09A] border border-[#F8F5ED]/10'
                  }`}
                >
                  {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : s.num}
                </span>
                <span className={`text-xs md:text-sm font-medium whitespace-nowrap ${active ? 'text-[#F5D47A]' : 'text-[#A6A09A]'}`}>
                  {s.title}
                </span>
              </button>
            );
          })}
        </div>

        <button
          onClick={handleDownloadSampleCsv}
          className="text-xs text-[#F5D47A] hover:text-[#F8F5ED] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          Download Sample CSV
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* STEP 1: Select Template + Upload CSV */}
      {step === 1 && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <div className="lg:col-span-3 space-y-5">
            <div className="panel-hairline rounded-2xl p-6">
              <h3 className="font-display text-lg font-semibold text-[#F8F5ED] mb-4">
                1. Choose Published Template
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {publishedTemplates.map((tpl) => {
                  const active = selectedTemplate?.id === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      onClick={() => setSelectedTemplateId(tpl.id)}
                      className={`text-left rounded-xl p-3 border transition-colors cursor-pointer ${
                        active
                          ? 'border-[#D4AF37] bg-[#D4AF37]/10'
                          : 'border-[#F8F5ED]/10 bg-[#14120F] hover:border-[#D4AF37]/40'
                      }`}
                    >
                      <p className="text-sm font-semibold text-[#F8F5ED] truncate">{tpl.title}</p>
                      <p className="text-[11px] text-[#A6A09A] mt-0.5">
                        {tpl.category} · {tpl.orientation}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <label
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) handleFile(f);
              }}
              className={`block rounded-2xl border-2 border-dashed p-12 text-center cursor-pointer transition-colors ${
                isDragging
                  ? 'border-[#F5D47A] bg-[#D4AF37]/10'
                  : 'border-[#D4AF37]/30 bg-[#111111] hover:border-[#D4AF37]/60'
              }`}
            >
              <UploadCloud className="w-10 h-10 text-[#F5D47A] mx-auto mb-3" />
              <p className="text-base font-medium text-[#F8F5ED] mb-1">
                Drag &amp; drop your CSV file here
              </p>
              <p className="text-xs text-[#A6A09A] mb-5">
                or click to browse · Supports student_name, email, event_name, organization, date, certificate_id
              </p>
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFile(f);
                  e.target.value = '';
                }}
              />
              <span className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1C1812] border border-[#D4AF37]/30 text-xs text-[#F5D47A]">
                Select CSV File
              </span>
            </label>

            <div className="flex items-center justify-between text-xs text-[#A6A09A] px-1">
              <span>Want to test with 3 sample recipients (with emails)?</span>
              <button
                onClick={() => parseCsvString(SAMPLE_CSV, 'sample_3_recipients.csv')}
                className="text-[#F5D47A] hover:underline font-medium cursor-pointer"
              >
                Load 3-Row Sample CSV
              </button>
            </div>
          </div>

          <div className="lg:col-span-2 panel-obsidian rounded-2xl p-6 flex flex-col justify-between">
            <div>
              <p className="text-xs text-[#D4AF37] uppercase tracking-widest mb-2">Sample Preview</p>
              <h4 className="font-display text-lg font-semibold text-[#F8F5ED] mb-4">
                {selectedTemplate?.title}
              </h4>
              {selectedTemplate && (
                <div className="bg-[#080808] p-3 rounded-xl border border-[#F8F5ED]/8">
                  <CertificateRenderer template={selectedTemplate} scale={0.9} className="rounded-md" />
                </div>
              )}
            </div>
            <p className="text-xs text-[#A6A09A] mt-4">
              Orientation: <span className="text-[#F8F5ED] capitalize">{selectedTemplate?.orientation}</span> · Theme:{' '}
              <span className="text-[#F8F5ED]">{selectedTemplate?.theme}</span>
            </p>
          </div>
        </div>
      )}

      {/* STEP 2: Auto-Detect & Map CSV Columns + Validation */}
      {step === 2 && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <div className="lg:col-span-3 panel-obsidian rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-xl font-semibold text-[#F8F5ED]">
                  Map CSV Columns
                </h3>
                <p className="text-xs text-[#A6A09A] mt-0.5 tabular-nums">
                  {fileName} · {rawRows.length} rows detected · {headers.length} columns
                </p>
              </div>
              <button
                onClick={() => setStep(1)}
                className="text-xs text-[#A6A09A] hover:text-[#F5D47A] inline-flex items-center gap-1 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Change File
              </button>
            </div>

            <div className="space-y-3">
              {DYNAMIC_PLACEHOLDERS.map((p) => {
                const key = p.key.replace(/[{}]/g, '');
                return (
                  <div key={key} className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center py-2.5 border-b border-[#F8F5ED]/8">
                    <div>
                      <p className="text-sm font-medium text-[#F8F5ED]">
                        {p.label}{' '}
                        {(key === 'student_name' || key === 'email') && (
                          <span className="text-[#F5D47A]">{key === 'student_name' ? '*' : '(for email)'}</span>
                        )}
                      </p>
                      <p className="font-mono text-[11px] text-[#D4AF37]">{p.key}</p>
                    </div>
                    <select
                      value={mapping[key] || ''}
                      onChange={(e) => setMapping((prev) => ({ ...prev, [key]: e.target.value }))}
                      className="w-full px-3 py-2 rounded-lg bg-[#151412] border border-[#F8F5ED]/15 focus:border-[#D4AF37] focus:outline-none text-xs text-[#F8F5ED]"
                    >
                      <option value="">
                        {key === 'certificate_id'
                          ? 'Auto-generate unique IDs'
                          : key === 'email'
                            ? 'Not mapped (ZIP export only)'
                            : 'Use default fallback'}
                      </option>
                      {headers.map((h) => (
                        <option key={h} value={h} className="bg-[#151412]">
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>

            {/* Fallback Defaults */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <label className="text-[11px] text-[#A6A09A]">
                Default Event Name
                <input
                  value={defaultEvent}
                  onChange={(e) => setDefaultEvent(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg bg-[#151412] border border-[#F8F5ED]/10 text-xs text-[#F8F5ED]"
                />
              </label>
              <label className="text-[11px] text-[#A6A09A]">
                Default Organization
                <input
                  value={defaultOrg}
                  onChange={(e) => setDefaultOrg(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg bg-[#151412] border border-[#F8F5ED]/10 text-xs text-[#F8F5ED]"
                />
              </label>
              <label className="text-[11px] text-[#A6A09A]">
                Default Issue Date
                <input
                  value={defaultDate}
                  onChange={(e) => setDefaultDate(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg bg-[#151412] border border-[#F8F5ED]/10 text-xs text-[#F8F5ED]"
                />
              </label>
            </div>

            <div className="pt-3 flex justify-end">
              <button
                onClick={proceedToPreview}
                className="btn-gold inline-flex items-center gap-2 px-6 py-2.5 rounded-lg text-sm font-semibold cursor-pointer"
              >
                <span>Preview {validation.validRows.length} Certificates</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Validation Summary */}
          <div className="lg:col-span-2 panel-hairline rounded-2xl p-6 space-y-4">
            <h4 className="font-display text-lg font-semibold text-[#F8F5ED]">
              Validation Report
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2.5 tabular-nums">
              <div className="rounded-xl bg-[#151412] border border-[#F8F5ED]/8 p-3.5">
                <p className="text-[11px] text-[#A6A09A]">Valid Certificates</p>
                <p className="font-display text-2xl font-semibold text-emerald-400 mt-0.5">
                  {validation.validRows.length}
                </p>
              </div>
              <div className="rounded-xl bg-[#151412] border border-[#D4AF37]/25 p-3.5">
                <p className="text-[11px] text-[#A6A09A]">Email-Ready</p>
                <p className="font-display text-2xl font-semibold text-[#F5D47A] mt-0.5">
                  {validation.emailEligibleRows.length}
                </p>
              </div>
              <div className="rounded-xl bg-[#151412] border border-[#F8F5ED]/8 p-3">
                <p className="text-[11px] text-[#A6A09A]">Missing / Bad Email</p>
                <p className="font-display text-xl font-semibold text-rose-300 mt-0.5">
                  {validation.missingEmailCount + validation.invalidEmailCount}
                </p>
              </div>
              <div className="rounded-xl bg-[#151412] border border-[#F8F5ED]/8 p-3">
                <p className="text-[11px] text-[#A6A09A]">Duplicate Emails</p>
                <p className="font-display text-xl font-semibold text-amber-300 mt-0.5">
                  {validation.duplicateEmailCount}
                </p>
              </div>
              <div className="rounded-xl bg-[#151412] border border-[#F8F5ED]/8 p-3">
                <p className="text-[11px] text-[#A6A09A]">Missing Names</p>
                <p className="font-display text-xl font-semibold text-rose-300 mt-0.5">
                  {validation.missingNameCount}
                </p>
              </div>
              <div className="rounded-xl bg-[#151412] border border-[#F8F5ED]/8 p-3">
                <p className="text-[11px] text-[#A6A09A]">Empty Rows</p>
                <p className="font-display text-xl font-semibold text-[#CFC8BC] mt-0.5">
                  {emptyRowCount}
                </p>
              </div>
            </div>

            {validation.issues.length === 0 ? (
              <div className="rounded-xl bg-emerald-950/25 border border-emerald-500/25 p-4 text-xs text-emerald-200 flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  All records passed validation{mapping.email ? ' with unique valid emails' : ''} and unique IDs.
                </span>
              </div>
            ) : (
              <ul className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {validation.issues.map((issue, idx) => (
                  <li
                    key={idx}
                    className={`rounded-lg px-3 py-2 text-xs border ${
                      issue.severity === 'error'
                        ? 'border-rose-500/30 bg-rose-950/20 text-rose-200'
                        : 'border-amber-500/30 bg-amber-950/20 text-amber-200'
                    }`}
                  >
                    {issue.row > 0 ? `Row ${issue.row}: ` : ''}
                    {issue.message}
                  </li>
                ))}
              </ul>
            )}

            <div className="pt-2 border-t border-[#F8F5ED]/8">
              <p className="text-xs text-[#A6A09A] mb-2">Sample Detected Recipients</p>
              <div className="space-y-1.5 text-xs">
                {validation.validRows.slice(0, 4).map((r) => (
                  <div key={r.certificate_id} className="flex items-center justify-between gap-2 text-[#CFC8BC]">
                    <div className="min-w-0">
                      <p className="truncate text-[#F8F5ED]">{r.student_name}</p>
                      {r.email && (
                        <p className={`text-[10px] truncate ${r._emailValid === 'true' ? 'text-[#A6A09A]' : 'text-rose-300'}`}>
                          {r.email}
                        </p>
                      )}
                    </div>
                    <span className="font-mono text-[10px] text-[#D4AF37] shrink-0">{r.certificate_id}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STEP 3: Preview Personalized Output + Real PDF / ZIP Generation */}
      {step === 3 && selectedTemplate && previewRow && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 panel-obsidian rounded-2xl p-5 md:p-6 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#F8F5ED]">
                  Personalized Certificate Preview
                </h3>
                <p className="text-xs text-[#A6A09A] tabular-nums">
                  Record {previewIdx + 1} of {activeRows.length} · ID:{' '}
                  <span className="font-mono text-[#F5D47A]">{previewRow.certificate_id}</span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPreviewIdx((i) => Math.max(0, i - 1))}
                  disabled={previewIdx === 0}
                  className="p-2 rounded-lg border border-[#F8F5ED]/15 text-[#F8F5ED] hover:border-[#D4AF37] disabled:opacity-30 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setPreviewIdx((i) => Math.min(activeRows.length - 1, i + 1))}
                  disabled={previewIdx >= activeRows.length - 1}
                  className="p-2 rounded-lg border border-[#F8F5ED]/15 text-[#F8F5ED] hover:border-[#D4AF37] disabled:opacity-30 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="bg-[#080808] p-4 rounded-xl border border-[#F8F5ED]/8 flex items-center justify-center">
              <div className={selectedTemplate.orientation === 'portrait' ? 'w-3/5 mx-auto' : 'w-full'}>
                <CertificateRenderer
                  template={selectedTemplate}
                  values={previewRow}
                  scale={1.25}
                  className="rounded-md shadow-2xl"
                />
              </div>
            </div>
          </div>

          <div className="panel-hairline rounded-2xl p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <h4 className="font-display text-xl font-semibold text-[#F8F5ED]">
                Export Batch
              </h4>
              <div className="space-y-2.5 text-xs text-[#CFC8BC]">
                <div className="flex justify-between">
                  <span className="text-[#A6A09A]">Recipient</span>
                  <span className="font-medium text-[#F8F5ED]">{previewRow.student_name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A6A09A]">Event</span>
                  <span className="truncate max-w-[160px] text-[#F8F5ED]">{previewRow.event_name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A6A09A]">Total PDFs</span>
                  <span className="font-mono text-[#F5D47A] tabular-nums">{activeRows.length}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A6A09A]">Verification</span>
                  <span className="text-emerald-400">Unique QR Embedded</span>
                </div>
              </div>

              {progress && (
                <div className="rounded-xl bg-[#151412] border border-[#D4AF37]/30 p-4 space-y-2">
                  <div className="flex justify-between text-[11px] text-[#F5D47A] tabular-nums">
                    <span className="truncate pr-2">{progress.label}</span>
                    <span>
                      {progress.current}/{progress.total}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#24211B] overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#8C6820] to-[#F5D47A] transition-all duration-200"
                      style={{
                        width: `${Math.round((progress.current / Math.max(progress.total, 1)) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {lastBatchResult && (
                <div className="rounded-xl bg-emerald-950/25 border border-emerald-500/30 p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-emerald-300 text-xs font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{lastBatchResult.count} Certificates Issued &amp; Downloaded</span>
                  </div>
                  <p className="text-[11px] text-[#CFC8BC]">
                    Batch <span className="font-mono">{lastBatchResult.batchId}</span> saved with live QR records.
                  </p>
                  {lastBatchResult.sampleCertId && (
                    <button
                      onClick={() => onOpenVerify(lastBatchResult.sampleCertId)}
                      className="text-xs text-[#F5D47A] hover:underline cursor-pointer"
                    >
                      Verify sample ID {lastBatchResult.sampleCertId} →
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              {onStartEmailCampaign && (
                <button
                  onClick={handlePrepareEmailDistribution}
                  disabled={generating || preparingEmail || activeRows.filter((r) => r._emailValid === 'true').length === 0}
                  className="btn-gold w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-45"
                >
                  <Mail className="w-4 h-4" />
                  <span>
                    {preparingEmail
                      ? 'Preparing Campaign...'
                      : `Email Certificates via SMTP (${activeRows.filter((r) => r._emailValid === 'true').length})`}
                  </span>
                </button>
              )}

              <button
                onClick={handleGenerateAllZip}
                disabled={generating || preparingEmail}
                className={`${
                  onStartEmailCampaign
                    ? 'w-full border border-[#D4AF37]/40 text-[#F5D47A] hover:bg-[#D4AF37]/10'
                    : 'btn-gold w-full'
                } inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors`}
              >
                <Archive className="w-4 h-4" />
                <span>{generating ? 'Generating Batch...' : `Issue & Download ZIP (${activeRows.length})`}</span>
              </button>

              <button
                onClick={handleDownloadSinglePdf}
                disabled={generating || preparingEmail}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-medium border border-[#F8F5ED]/15 text-[#CFC8BC] hover:border-[#F5D47A] hover:text-[#F8F5ED] transition-colors cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Current PDF Only</span>
              </button>

              <button
                onClick={() => setStep(2)}
                disabled={generating || preparingEmail}
                className="w-full text-xs text-[#A6A09A] hover:text-[#F5D47A] py-2 cursor-pointer"
              >
                Back to Column Mapping
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
