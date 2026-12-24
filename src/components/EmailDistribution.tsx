import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Info,
  Loader2,
  Mail,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  CertificateTemplate,
  EmailCampaign,
  EmailDeliveryStatus,
  EmailRecipient,
  UserProfile,
} from '../types.ts';
import type { EmailCampaignDraft } from './BulkGenerator.tsx';
import { auth, formatShortDate } from '../firebase.ts';
import {
  applyWebhookEventsToCampaign,
  createEmailCampaign,
  listCampaignRecipients,
  listEmailCampaignsForRole,
  recalcCampaignCounts,
  updateCampaignRecipient,
  type VerifiedWebhookEventDTO,
} from '../lib/dbService.ts';
import {
  buildVerifyUrl,
  generateCertificatePdfBytes,
  getDefaultVerifyBaseUrl,
  getSavedVerifyBaseUrl,
  normalizeBaseUrl,
  sanitizeFileName,
  saveVerifyBaseUrl,
  triggerBlobDownload,
} from '../lib/pdfGenerator.ts';
import JSZip from 'jszip';

interface EmailDistributionProps {
  user: UserProfile;
  publishedTemplates: CertificateTemplate[];
  pendingDraft: EmailCampaignDraft | null;
  onClearPendingDraft: () => void;
  onGoToBulk: () => void;
  onOpenVerify: (certId: string) => void;
  onDataChanged: () => void;
}

interface EmailProviderStatus {
  configured: boolean;
  provider?: 'smtp' | 'resend';
  host?: string;
  port?: number;
  fromDomain: string | null;
  webhookConfigured: boolean;
}

const DEFAULT_SUBJECT = 'Your Official Certificate — {{event_name}}';
const DEFAULT_BODY = `Dear {{student_name}},

Congratulations! Please find attached your official certificate for {{event_name}}, presented by {{organization}}.

You can verify the authenticity of this credential anytime using the verification link below or by scanning the QR code on the PDF certificate.

Certificate ID: {{certificate_id}}
Issue Date: {{date}}

Warm regards,
{{organization}}`;

const EMAIL_PLACEHOLDERS = [
  '{{student_name}}',
  '{{email}}',
  '{{event_name}}',
  '{{organization}}',
  '{{date}}',
  '{{certificate_id}}',
  '{{verify_url}}',
] as const;

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function interpolateEmailTemplate(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    return vars[key] ?? '';
  });
}

function formatDateTime(ts: unknown): string {
  if (!ts) return '—';
  if (typeof ts === 'string') {
    const d = new Date(ts);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  }
  return formatShortDate(ts);
}

function statusBadgeStyle(status: EmailDeliveryStatus): string {
  switch (status) {
    case 'delivered':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35';
    case 'sent':
      return 'bg-sky-500/15 text-sky-300 border-sky-500/35';
    case 'processing':
      return 'bg-[#D4AF37]/20 text-[#F5D47A] border-[#D4AF37]/45';
    case 'failed':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/35';
    default:
      return 'bg-[#1D1A15] text-[#CFC8BC] border-[#F8F5ED]/12';
  }
}

export function EmailDistribution({
  user,
  publishedTemplates,
  pendingDraft,
  onClearPendingDraft,
  onGoToBulk,
  onOpenVerify,
  onDataChanged,
}: EmailDistributionProps) {
  const [resendStatus, setResendStatus] = useState<EmailProviderStatus | null>(null);
  const [campaigns, setCampaigns] = useState<EmailCampaign[]>([]);
  const [loadingCampaigns, setLoadingCampaigns] = useState(true);
  const [activeCampaignId, setActiveCampaignId] = useState<string>('');
  const [recipients, setRecipients] = useState<EmailRecipient[]>([]);
  const [loadingRecipients, setLoadingRecipients] = useState(false);

  // Draft editor state (when arriving from Bulk Generator)
  const [campaignName, setCampaignName] = useState('');
  const [verifyBaseUrl, setVerifyBaseUrl] = useState(() => getSavedVerifyBaseUrl());
  const [subject, setSubject] = useState(DEFAULT_SUBJECT);
  const [body, setBody] = useState(DEFAULT_BODY);
  const [draftPreviewIdx, setDraftPreviewIdx] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Runtime queue & filters
  const [sending, setSending] = useState(false);
  const [sendBanner, setSendBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [syncingEvents, setSyncingEvents] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | EmailDeliveryStatus>('all');
  const [detailRecipient, setDetailRecipient] = useState<EmailRecipient | null>(null);
  const cancelQueueRef = useRef(false);

  // Fetch server SMTP status (no secrets exposed)
  useEffect(() => {
    fetch('/api/email/status')
      .then((r) => r.json())
      .then((data: EmailProviderStatus) => setResendStatus(data))
      .catch(() =>
        setResendStatus({ configured: false, provider: 'smtp', fromDomain: null, webhookConfigured: false })
      );
  }, []);

  // Pre-fill draft editor when coming from BulkGenerator
  useEffect(() => {
    if (pendingDraft) {
      setCampaignName(`${pendingDraft.eventName || pendingDraft.template.title} Distribution`);
      setSubject(DEFAULT_SUBJECT);
      setBody(DEFAULT_BODY);
      setDraftPreviewIdx(0);
      setErrorMsg(null);
      setSendBanner(null);
    }
  }, [pendingDraft]);

  const refreshCampaigns = useCallback(async () => {
    setLoadingCampaigns(true);
    try {
      const list = await listEmailCampaignsForRole(user);
      setCampaigns(list);
      setActiveCampaignId((prev) => {
        if (prev && list.some((c) => c.id === prev)) return prev;
        return list[0]?.id || '';
      });
    } catch (err) {
      console.error('Could not load email campaigns:', err);
    } finally {
      setLoadingCampaigns(false);
    }
  }, [user]);

  useEffect(() => {
    refreshCampaigns();
  }, [refreshCampaigns]);

  const activeCampaign = useMemo(
    () => campaigns.find((c) => c.id === activeCampaignId) || null,
    [campaigns, activeCampaignId]
  );

  const loadRecipients = useCallback(
    async (campaignId: string) => {
      if (!campaignId) {
        setRecipients([]);
        return;
      }
      setLoadingRecipients(true);
      try {
        const list = await listCampaignRecipients(campaignId, user);
        setRecipients(list);
      } catch (err) {
        console.error('Could not load recipients:', err);
      } finally {
        setLoadingRecipients(false);
      }
    },
    [user]
  );

  useEffect(() => {
    if (!pendingDraft && activeCampaignId) {
      loadRecipients(activeCampaignId);
    }
  }, [activeCampaignId, pendingDraft, loadRecipients]);

  const isCampaignOwner = Boolean(activeCampaign && activeCampaign.teacherId === user.uid);
  const canSendCurrent = Boolean(
    activeCampaign && (isCampaignOwner || user.role === 'admin') && user.role !== 'designer'
  );

  const activeTemplate = useMemo(() => {
    if (pendingDraft) return pendingDraft.template;
    if (!activeCampaign) return null;
    return publishedTemplates.find((t) => t.id === activeCampaign.templateId) || publishedTemplates[0] || null;
  }, [pendingDraft, activeCampaign, publishedTemplates]);

  // Compute live KPI counts straight from loaded recipients for accuracy
  const kpis = useMemo(() => {
    const counts = { total: recipients.length, pending: 0, processing: 0, sent: 0, delivered: 0, failed: 0 };
    for (const r of recipients) {
      if (r.status === 'delivered') counts.delivered++;
      else if (r.status === 'sent') counts.sent++;
      else if (r.status === 'processing') counts.processing++;
      else if (r.status === 'failed') counts.failed++;
      else counts.pending++;
    }
    const processed = counts.sent + counts.delivered + counts.failed;
    const pct = counts.total > 0 ? Math.round((processed / counts.total) * 100) : 0;
    return { ...counts, processed, pct };
  }, [recipients]);

  const filteredRecipients = useMemo(() => {
    return recipients.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          r.recipientName.toLowerCase().includes(q) ||
          r.recipientEmail.toLowerCase().includes(q) ||
          r.certificateId.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [recipients, statusFilter, searchQuery]);

  // Sync verified Resend webhook delivery events into Firestore
  const handleSyncWebhookEvents = useCallback(
    async (silent = false) => {
      if (!activeCampaign || !isCampaignOwner || recipients.length === 0) return;
      if (!silent) setSyncingEvents(true);
      try {
        const idToken = await auth.currentUser?.getIdToken();
        if (!idToken) return;
        const resp = await fetch(
          `/api/email/events?campaignId=${encodeURIComponent(activeCampaign.id)}`,
          { headers: { Authorization: `Bearer ${idToken}` } }
        );
        if (!resp.ok) return;
        const data = (await resp.json()) as { events?: VerifiedWebhookEventDTO[] };
        const events = data.events || [];
        if (events.length === 0) {
          if (!silent) setSendBanner('No new verified webhook delivery events yet.');
          return;
        }
        const { updatedCount, recipients: nextList } = await applyWebhookEventsToCampaign(
          activeCampaign.id,
          events,
          recipients
        );
        if (updatedCount > 0) {
          setRecipients(nextList);
          await refreshCampaigns();
          if (!silent) setSendBanner(`Synced ${updatedCount} verified delivery status update${updatedCount === 1 ? '' : 's'}.`);
        } else if (!silent) {
          setSendBanner('All recipient statuses are already up to date.');
        }
      } catch (err) {
        if (!silent) {
          setErrorMsg(err instanceof Error ? err.message : 'Failed to sync delivery events.');
        }
      } finally {
        if (!silent) setSyncingEvents(false);
      }
    },
    [activeCampaign, isCampaignOwner, recipients, refreshCampaigns]
  );

  // Auto-poll webhook events only when webhook provider is enabled
  useEffect(() => {
    if (
      !resendStatus?.webhookConfigured ||
      pendingDraft ||
      !activeCampaign ||
      !isCampaignOwner ||
      sending ||
      kpis.sent === 0
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      handleSyncWebhookEvents(true);
    }, 12000);
    return () => window.clearInterval(timer);
  }, [resendStatus?.webhookConfigured, pendingDraft, activeCampaign, isCampaignOwner, sending, kpis.sent, handleSyncWebhookEvents]);

  // Controlled batch email sender (2 concurrent, 600ms delay between batches)
  const runBatchSend = async (
    campaign: EmailCampaign,
    template: CertificateTemplate,
    allRecipients: EmailRecipient[],
    targets: EmailRecipient[],
    isRetryRun: boolean
  ) => {
    if (targets.length === 0) return;
    setSending(true);
    setErrorMsg(null);
    cancelQueueRef.current = false;

    const currentList = allRecipients.map((r) => ({ ...r }));
    const idxById = new Map(currentList.map((r, i) => [r.id, i]));

    const setLocalRecipient = (id: string, patch: Partial<EmailRecipient>) => {
      const i = idxById.get(id);
      if (i === undefined) return;
      currentList[i] = { ...currentList[i], ...patch };
      setRecipients([...currentList]);
    };

    try {
      await recalcCampaignCounts(campaign.id, currentList, 'processing');
      const CONCURRENCY = 1;

      for (let i = 0; i < targets.length; i += CONCURRENCY) {
        if (cancelQueueRef.current) {
          setSendBanner('Queue paused safely. Click "Resume Pending" anytime to continue.');
          break;
        }
        const pair = targets.slice(i, i + CONCURRENCY);
        setSendBanner(
          `Sending batch ${Math.floor(i / CONCURRENCY) + 1} of ${Math.ceil(targets.length / CONCURRENCY)} (${Math.min(i + pair.length, targets.length)}/${targets.length})...`
        );

        await Promise.all(
          pair.map(async (target) => {
            const nextRetry = isRetryRun ? target.retryCount + 1 : target.retryCount;
            setLocalRecipient(target.id, { status: 'processing', errorMessage: '' });
            await updateCampaignRecipient(campaign.id, target.id, {
              status: 'processing',
              errorMessage: '',
            });

            try {
              const idToken = await auth.currentUser?.getIdToken();
              if (!idToken) throw new Error('Session expired. Please sign in again.');

              const rowValues: Record<string, string> = {
                student_name: target.recipientName,
                email: target.recipientEmail,
                event_name: target.eventName,
                organization: target.organization,
                date: target.issueDate,
                certificate_id: target.certificateId,
              };
              const normalizedBase = normalizeBaseUrl(verifyBaseUrl) || getSavedVerifyBaseUrl();
              const verifyUrl = buildVerifyUrl(target.certificateId, normalizedBase);
              const vars = { ...rowValues, verify_url: verifyUrl };

              const pdfBytes = await generateCertificatePdfBytes(template, rowValues);
              const pdfBase64 = uint8ToBase64(pdfBytes);
              const filename =
                target.filename ||
                `${sanitizeFileName(target.recipientName)}_Certificate_${sanitizeFileName(target.eventName)}.pdf`;

              const personalizedSubject = interpolateEmailTemplate(campaign.subject || DEFAULT_SUBJECT, vars);
              const personalizedBody = interpolateEmailTemplate(campaign.body || DEFAULT_BODY, vars);
              const idempotencyKey = `${campaign.id}-${target.id}-r${nextRetry}`;

              const resp = await fetch('/api/email/send', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({
                  campaignId: campaign.id,
                  recipientId: target.id,
                  recipientEmail: target.recipientEmail,
                  recipientName: target.recipientName,
                  eventName: target.eventName,
                  organization: target.organization,
                  certificateId: target.certificateId,
                  subject: personalizedSubject,
                  body: personalizedBody,
                  verifyUrl,
                  filename,
                  pdfBase64,
                  idempotencyKey,
                  isRetry: isRetryRun,
                }),
              });

              const rawText = await resp.text();
              let data: {
                ok?: boolean;
                resendMessageId?: string;
                sentAt?: string;
                error?: string;
              } = {};
              if (rawText) {
                try {
                  data = JSON.parse(rawText);
                } catch {
                  throw new Error(`HTTP ${resp.status}: ${rawText.slice(0, 140) || 'Unexpected server response'}`);
                }
              }

              if (!resp.ok || !data.ok) {
                throw new Error(data.error || `Server error (${resp.status})`);
              }

              const sentAt = data.sentAt || new Date().toISOString();
              setLocalRecipient(target.id, {
                status: 'sent',
                resendMessageId: data.resendMessageId || '',
                sentAt,
                errorMessage: '',
                retryCount: nextRetry,
              });
              await updateCampaignRecipient(campaign.id, target.id, {
                status: 'sent',
                resendMessageId: data.resendMessageId || '',
                sentAt,
                errorMessage: '',
                retryCount: nextRetry,
              });
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Send failed';
              setLocalRecipient(target.id, {
                status: 'failed',
                errorMessage: msg.slice(0, 400),
                retryCount: nextRetry,
              });
              await updateCampaignRecipient(campaign.id, target.id, {
                status: 'failed',
                errorMessage: msg.slice(0, 400),
                retryCount: nextRetry,
              });
            }
          })
        );

        await recalcCampaignCounts(campaign.id, currentList);
        if (i + CONCURRENCY < targets.length && !cancelQueueRef.current) {
          await new Promise((r) => setTimeout(r, 350));
        }
      }

      const finalSummary = await recalcCampaignCounts(campaign.id, currentList);
      await refreshCampaigns();
      onDataChanged();

      if (!cancelQueueRef.current) {
        setSendBanner(
          `Finished: ${finalSummary.sentCount + finalSummary.deliveredCount} accepted by SMTP server, ${finalSummary.failedCount} failed, ${finalSummary.pendingCount} pending.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Campaign batch runner stopped unexpectedly.');
    } finally {
      setSending(false);
    }
  };

  // Confirmed send from pre-send preview
  const handleConfirmSendCampaign = async () => {
    if (!pendingDraft) return;
    if (!resendStatus?.configured) {
      setConfirmOpen(false);
      setErrorMsg(
        'SMTP is not configured yet. Add SMTP_USER and SMTP_APP_PASSWORD in AI Studio Settings → Secrets before sending.'
      );
      return;
    }

    setConfirmOpen(false);
    setErrorMsg(null);
    setSendBanner('Creating campaign record in Firestore...');

    try {
      const { campaign, recipients: createdRecipients } = await createEmailCampaign({
        template: pendingDraft.template,
        rows: pendingDraft.rows,
        campaignName: campaignName.trim() || `${pendingDraft.eventName} Distribution`,
        eventName: pendingDraft.eventName,
        organization: pendingDraft.organization,
        subject: subject.trim() || DEFAULT_SUBJECT,
        body: body.trim() || DEFAULT_BODY,
        totalCsvRows: pendingDraft.totalCsvRows,
        invalidRecipients: pendingDraft.invalidCount,
        duplicateRecipients: pendingDraft.duplicateCount,
        actor: user,
      });

      setCampaigns((prev) => [campaign, ...prev]);
      setActiveCampaignId(campaign.id);
      setRecipients(createdRecipients);
      const templateUsed = pendingDraft.template;
      onClearPendingDraft();

      await runBatchSend(campaign, templateUsed, createdRecipients, createdRecipients, false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create email campaign.');
      setSendBanner(null);
    }
  };

  const handleRetrySingle = async (rec: EmailRecipient) => {
    if (!activeCampaign || !activeTemplate || sending) return;
    await runBatchSend(activeCampaign, activeTemplate, recipients, [rec], true);
  };

  const handleRetryAllFailed = async () => {
    if (!activeCampaign || !activeTemplate || sending) return;
    const failed = recipients.filter((r) => r.status === 'failed');
    if (failed.length === 0) return;
    await runBatchSend(activeCampaign, activeTemplate, recipients, failed, true);
  };

  const handleResumePending = async () => {
    if (!activeCampaign || !activeTemplate || sending) return;
    const pending = recipients.filter((r) => r.status === 'pending');
    if (pending.length === 0) return;
    await runBatchSend(activeCampaign, activeTemplate, recipients, pending, false);
  };

  const handleDownloadRecipientPdf = async (rec: EmailRecipient) => {
    if (!activeTemplate) return;
    setDownloadingPdfId(rec.id);
    try {
      const pdfBytes = await generateCertificatePdfBytes(activeTemplate, {
        student_name: rec.recipientName,
        email: rec.recipientEmail,
        event_name: rec.eventName,
        organization: rec.organization,
        date: rec.issueDate,
        certificate_id: rec.certificateId,
      });
      triggerBlobDownload(
        new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
        rec.filename ||
          `${sanitizeFileName(rec.recipientName)}_Certificate_${sanitizeFileName(rec.eventName)}.pdf`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not generate PDF.');
    } finally {
      setDownloadingPdfId(null);
    }
  };

  const handleDownloadAllZip = async () => {
    if (!activeTemplate || !activeCampaign || recipients.length === 0) return;
    setDownloadingZip(true);
    try {
      const zip = new JSZip();
      for (const rec of recipients) {
        const pdfBytes = await generateCertificatePdfBytes(activeTemplate, {
          student_name: rec.recipientName,
          email: rec.recipientEmail,
          event_name: rec.eventName,
          organization: rec.organization,
          date: rec.issueDate,
          certificate_id: rec.certificateId,
        });
        zip.file(
          rec.filename ||
            `${sanitizeFileName(rec.recipientName)}_Certificate_${sanitizeFileName(rec.eventName)}.pdf`,
          pdfBytes
        );
      }
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
      triggerBlobDownload(blob, `${sanitizeFileName(activeCampaign.campaignName)}_certificates.zip`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not package ZIP.');
    } finally {
      setDownloadingZip(false);
    }
  };

  const handleExportReportCsv = () => {
    if (!activeCampaign || recipients.length === 0) return;
    const rows = recipients.map((r) => ({
      student_name: r.recipientName,
      email: r.recipientEmail,
      event_name: r.eventName,
      organization: r.organization,
      certificate_id: r.certificateId,
      filename: r.filename,
      status: r.status,
      smtp_message_id: r.resendMessageId || '',
      retry_count: r.retryCount,
      sent_at: r.sentAt ? String(r.sentAt) : '',
      delivered_at: r.deliveredAt ? String(r.deliveredAt) : '',
      error_message: r.errorMessage || '',
      verify_url: buildVerifyUrl(r.certificateId, normalizeBaseUrl(verifyBaseUrl) || undefined),
    }));
    const csv = Papa.unparse(rows);
    triggerBlobDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
      `${sanitizeFileName(activeCampaign.campaignName)}_delivery_report.csv`
    );
  };

  // Draft preview data
  const activeVerifyBaseUrl = normalizeBaseUrl(verifyBaseUrl) || getSavedVerifyBaseUrl();
  const isLocalOrPreviewUrl =
    /localhost|127\.0\.0\.1|ais-dev-|ais-pre-/i.test(activeVerifyBaseUrl);
  const draftSampleRow = pendingDraft?.rows[Math.min(draftPreviewIdx, Math.max(0, pendingDraft.rows.length - 1))] || null;
  const draftSampleVerifyUrl = useMemo(() => {
    if (!draftSampleRow) return '';
    return buildVerifyUrl(draftSampleRow.certificate_id || 'CF-SAMPLE', activeVerifyBaseUrl);
  }, [draftSampleRow, activeVerifyBaseUrl]);
  const draftSampleVars = useMemo(() => {
    if (!draftSampleRow) return {};
    return {
      ...draftSampleRow,
      verify_url: draftSampleVerifyUrl,
    };
  }, [draftSampleRow, draftSampleVerifyUrl]);
  const draftPreviewFilename = draftSampleRow
    ? `${sanitizeFileName(draftSampleRow.student_name)}_Certificate_${sanitizeFileName(draftSampleRow.event_name)}.pdf`
    : 'StudentName_Certificate_EventName.pdf';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-[#D4AF37] mb-1.5">
            Automated SMTP Delivery
          </p>
          <h2 className="font-display text-2xl md:text-3xl font-semibold text-[#F8F5ED]">
            Email <span className="text-gold-gradient">Distribution</span>
          </h2>
          <p className="text-xs text-[#A6A09A] mt-1">
            Personalized PDF certificates sent directly through your configured SMTP mail server.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!pendingDraft && (
            <button
              onClick={onGoToBulk}
              className="btn-gold inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              New Campaign from CSV
            </button>
          )}
          <button
            onClick={() => {
              refreshCampaigns();
              if (activeCampaignId) loadRecipients(activeCampaignId);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#F8F5ED]/12 text-xs text-[#CFC8BC] hover:border-[#D4AF37]/45 hover:text-[#F5D47A] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* SMTP Configuration Banner */}
      {resendStatus && !resendStatus.configured && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-950/25 px-4 py-3.5 text-xs text-amber-100 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-[#F5D47A] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-[#F5D47A]">SMTP configuration required before sending</p>
            <p className="text-amber-100/85 leading-relaxed">
              Add <span className="font-mono text-[#F8F5ED]">SMTP_USER</span> and{' '}
              <span className="font-mono text-[#F8F5ED]">SMTP_APP_PASSWORD</span> in AI Studio Settings → Secrets
              (with <span className="font-mono">SMTP_HOST</span> set to <span className="font-mono">smtp.gmail.com</span>).
              You can still preview emails and download PDFs below.
            </p>
          </div>
        </div>
      )}

      {resendStatus?.configured && (
        <div className="rounded-xl border border-[#D4AF37]/25 bg-[#16110B] px-4 py-3 text-xs text-[#CFC8BC] flex items-start gap-2.5">
          <Info className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Connected to SMTP server{' '}
            <span className="font-mono text-[#F5D47A]">
              {resendStatus.host || 'smtp.gmail.com'}:{resendStatus.port || 465}
            </span>
            . Sending directly with no external email API required.
          </p>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg(null)} className="text-rose-200 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {sendBanner && (
        <div className="rounded-xl border border-[#D4AF37]/35 bg-[#1A140C] px-4 py-3 text-xs text-[#F5D47A] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {sending ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
            <span>{sendBanner}</span>
          </div>
          {sending && (
            <button
              onClick={() => {
                cancelQueueRef.current = true;
              }}
              className="px-2.5 py-1 rounded border border-[#D4AF37]/40 text-[11px] hover:bg-[#D4AF37]/15 cursor-pointer"
            >
              Pause
            </button>
          )}
        </div>
      )}

      {/* PRE-SEND DRAFT COMPOSER & LIVE PREVIEW */}
      {pendingDraft && draftSampleRow && (
        <div className="space-y-6">
          {/* Pre-send Summary Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 tabular-nums">
            {[
              { label: 'Total CSV Records', value: pendingDraft.totalCsvRows, color: 'text-[#F8F5ED]' },
              { label: 'Valid Recipients', value: pendingDraft.rows.length, color: 'text-emerald-400' },
              { label: 'Invalid / Empty', value: pendingDraft.invalidCount, color: 'text-rose-300' },
              { label: 'Duplicate Emails', value: pendingDraft.duplicateCount, color: 'text-amber-300' },
              { label: 'Certs Generated', value: pendingDraft.validCertificateCount, color: 'text-[#F5D47A]' },
              { label: 'Emails to Send', value: pendingDraft.rows.length, color: 'text-[#F5D47A]' },
            ].map((s) => (
              <div key={s.label} className="panel-hairline rounded-xl p-4">
                <p className="text-[11px] text-[#A6A09A]">{s.label}</p>
                <p className={`font-display text-2xl font-semibold mt-1 ${s.color}`}>{s.value}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            {/* Editable Email Subject & Body */}
            <div className="lg:col-span-2 panel-obsidian rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-semibold text-[#F8F5ED]">Compose Campaign</h3>
                <button
                  onClick={onClearPendingDraft}
                  className="text-xs text-[#A6A09A] hover:text-[#F8F5ED] cursor-pointer"
                >
                  Discard Draft
                </button>
              </div>

              <label className="block text-xs text-[#A6A09A]">
                Campaign Name
                <input
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  maxLength={200}
                  className="mt-1.5 w-full px-3.5 py-2.5 rounded-lg bg-[#0D0A07] border border-[#F8F5ED]/12 focus:border-[#D4AF37] focus:outline-none text-xs text-[#F8F5ED]"
                />
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="verify-base-url" className="text-xs text-[#A6A09A]">
                    Verification Portal URL
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const def = getDefaultVerifyBaseUrl();
                      setVerifyBaseUrl(def);
                      saveVerifyBaseUrl('');
                    }}
                    className="text-[10px] text-[#D4AF37] hover:text-[#F5D47A] cursor-pointer"
                  >
                    Use Default URL
                  </button>
                </div>
                <input
                  id="verify-base-url"
                  type="url"
                  value={verifyBaseUrl}
                  onChange={(e) => {
                    const next = e.target.value;
                    setVerifyBaseUrl(next);
                    if (normalizeBaseUrl(next)) saveVerifyBaseUrl(next);
                  }}
                  onBlur={() => {
                    const saved = saveVerifyBaseUrl(verifyBaseUrl);
                    setVerifyBaseUrl(saved || getDefaultVerifyBaseUrl());
                  }}
                  placeholder="https://certificate-generation-team4.vercel.app"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0D0A07] border border-[#F8F5ED]/12 focus:border-[#D4AF37] focus:outline-none text-xs font-mono text-[#F8F5ED]"
                />
                {isLocalOrPreviewUrl ? (
                  <p className="text-[11px] text-[#F5D47A] leading-relaxed">
                    Currently using a preview/local URL. Enter your live Vercel URL above so emailed buttons and PDF QR codes work for recipients.
                  </p>
                ) : (
                  <p className="text-[11px] text-[#A6A09A] leading-relaxed">
                    Used for the email button and QR code printed inside each PDF certificate.
                  </p>
                )}
              </div>

              <label className="block text-xs text-[#A6A09A]">
                Email Subject
                <input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  maxLength={220}
                  className="mt-1.5 w-full px-3.5 py-2.5 rounded-lg bg-[#0D0A07] border border-[#F8F5ED]/12 focus:border-[#D4AF37] focus:outline-none text-xs text-[#F8F5ED]"
                />
              </label>

              <label className="block text-xs text-[#A6A09A]">
                Email Body
                <textarea
                  rows={8}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  maxLength={4000}
                  className="mt-1.5 w-full px-3.5 py-2.5 rounded-lg bg-[#0D0A07] border border-[#F8F5ED]/12 focus:border-[#D4AF37] focus:outline-none text-xs text-[#F8F5ED] leading-relaxed"
                />
              </label>

              <div className="space-y-1.5">
                <p className="text-[11px] text-[#A6A09A]">Insert placeholder into body:</p>
                <div className="flex flex-wrap gap-1.5">
                  {EMAIL_PLACEHOLDERS.map((ph) => (
                    <button
                      key={ph}
                      type="button"
                      onClick={() => setBody((prev) => `${prev}${prev.endsWith(' ') || prev.endsWith('\n') ? '' : ' '}${ph}`)}
                      className="px-2 py-1 rounded bg-[#18130E] border border-[#D4AF37]/25 font-mono text-[10px] text-[#F5D47A] hover:border-[#F5D47A] cursor-pointer"
                    >
                      {ph}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 space-y-2">
                <button
                  onClick={() => setConfirmOpen(true)}
                  disabled={sending}
                  className="btn-gold w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  SEND ALL CERTIFICATES ({pendingDraft.rows.length})
                </button>
                <p className="text-[11px] text-[#A6A09A] text-center">
                  No emails are sent until you confirm in the next dialog.
                </p>
              </div>
            </div>

            {/* Live Rendered Email Preview */}
            <div className="lg:col-span-3 panel-hairline rounded-2xl p-5 md:p-6 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                  <h3 className="font-display text-lg font-semibold text-[#F8F5ED]">
                    Live Email Preview
                  </h3>
                  <p className="text-xs text-[#A6A09A] tabular-nums">
                    Recipient {draftPreviewIdx + 1} of {pendingDraft.rows.length} · To:{' '}
                    <span className="text-[#F5D47A]">{draftSampleRow.email}</span>
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setDraftPreviewIdx((i) => Math.max(0, i - 1))}
                    disabled={draftPreviewIdx === 0}
                    className="p-1.5 rounded-lg border border-[#F8F5ED]/15 text-[#F8F5ED] disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setDraftPreviewIdx((i) => Math.min(pendingDraft.rows.length - 1, i + 1))}
                    disabled={draftPreviewIdx >= pendingDraft.rows.length - 1}
                    className="p-1.5 rounded-lg border border-[#F8F5ED]/15 text-[#F8F5ED] disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="rounded-xl bg-[#080808] border border-[#F8F5ED]/8 p-4 text-xs space-y-1.5">
                <p className="text-[#A6A09A]">
                  <span className="font-semibold text-[#CFC8BC]">To:</span> {draftSampleRow.student_name} &lt;{draftSampleRow.email}&gt;
                </p>
                <p className="text-[#A6A09A]">
                  <span className="font-semibold text-[#CFC8BC]">Subject:</span>{' '}
                  <span className="text-[#F8F5ED]">{interpolateEmailTemplate(subject, draftSampleVars)}</span>
                </p>
                <p className="text-[#A6A09A]">
                  <span className="font-semibold text-[#CFC8BC]">Attachment:</span>{' '}
                  <span className="font-mono text-[#F5D47A] break-all">{draftPreviewFilename}</span>
                </p>
                <p className="text-[#A6A09A]">
                  <span className="font-semibold text-[#CFC8BC]">Verify Link:</span>{' '}
                  <a
                    href={draftSampleVerifyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-sky-300 hover:text-sky-200 underline break-all"
                  >
                    {draftSampleVerifyUrl}
                  </a>
                </p>
              </div>

              {/* Rendered Black-and-Gold Email Card */}
              <div className="rounded-2xl border border-[#D4AF37]/35 bg-[#110D0A] overflow-hidden">
                <div className="p-6 border-b border-[#D4AF37]/20 bg-gradient-to-br from-[#18120B] to-[#0E0A07]">
                  <p className="text-[10px] tracking-[0.24em] uppercase text-[#D4AF37] font-bold">
                    CertiForge 3D
                  </p>
                  <h4 className="font-display text-2xl font-semibold text-[#F8F5ED] mt-1.5">
                    Official Certificate Issued
                  </h4>
                  <p className="text-xs text-[#CFC8BC] mt-1">
                    {draftSampleRow.event_name} · {draftSampleRow.organization}
                  </p>
                </div>

                <div className="p-6 space-y-5">
                  <p className="text-sm text-[#E8E2D6] whitespace-pre-line leading-relaxed">
                    {interpolateEmailTemplate(body, draftSampleVars)}
                  </p>

                  <div className="rounded-xl bg-[#090604] border border-[#F5D47A]/30 p-4 space-y-1.5">
                    <p className="text-[10px] uppercase tracking-widest text-[#A6A09A]">Recipient</p>
                    <p className="text-sm font-semibold text-[#F8F5ED]">{draftSampleRow.student_name}</p>
                    <p className="text-[10px] uppercase tracking-widest text-[#A6A09A] pt-2">
                      Certificate Verification ID
                    </p>
                    <p className="font-mono text-sm font-bold text-[#F5D47A]">
                      {draftSampleRow.certificate_id}
                    </p>
                    <p className="text-[11px] text-[#A6A09A] pt-1">
                      PDF Attached: <span className="text-[#E8E2D6] break-all">{draftPreviewFilename}</span>
                    </p>
                  </div>

                  <div className="text-center pt-1">
                    <a
                      href={draftSampleVerifyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-full bg-gradient-to-r from-[#F5D47A] to-[#D4AF37] text-[#080808] text-xs font-bold hover:brightness-105 transition"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Verify Certificate Authenticity
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CAMPAIGN MONITOR & HISTORY */}
      {!pendingDraft && (
        <div className="space-y-6">
          {loadingCampaigns ? (
            <div className="panel-hairline rounded-2xl p-12 text-center text-xs text-[#A6A09A]">
              Loading email campaigns...
            </div>
          ) : campaigns.length === 0 ? (
            <div className="panel-hairline rounded-2xl p-12 text-center space-y-3">
              <Mail className="w-10 h-10 text-[#D4AF37] mx-auto" />
              <h3 className="font-display text-2xl font-semibold text-[#F8F5ED]">
                No Email Campaigns Yet
              </h3>
              <p className="text-xs text-[#A6A09A] max-w-md mx-auto">
                Upload a CSV roster containing student emails in Bulk Generate, validate the records,
                and launch your first personalized certificate distribution campaign.
              </p>
              <button
                onClick={onGoToBulk}
                className="btn-gold inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold cursor-pointer mt-2"
              >
                <FileSpreadsheet className="w-4 h-4" />
                Open Bulk CSV Generator
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">
              {/* Campaign Selector Sidebar */}
              <div className="panel-hairline rounded-2xl p-4 space-y-2.5 xl:max-h-[760px] overflow-y-auto">
                <p className="text-[11px] uppercase tracking-widest text-[#D4AF37] px-2 pb-1">
                  {user.role === 'admin' ? 'All Platform Campaigns' : 'Your Campaigns'} ({campaigns.length})
                </p>
                {campaigns.map((c) => {
                  const selected = c.id === activeCampaignId;
                  return (
                    <button
                      key={c.id}
                      onClick={() => setActiveCampaignId(c.id)}
                      className={`w-full text-left rounded-xl p-3.5 border transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#D4AF37] bg-[#D4AF37]/10'
                          : 'border-[#F8F5ED]/8 bg-[#120E0B] hover:border-[#D4AF37]/35'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-[#F8F5ED] line-clamp-1">
                          {c.campaignName}
                        </p>
                        <span className="text-[10px] capitalize text-[#F5D47A] shrink-0">
                          {c.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#A6A09A] mt-1 truncate">
                        {c.validRecipients} recipients · {formatShortDate(c.createdAt)}
                      </p>
                      {user.role === 'admin' && c.teacherName && (
                        <p className="text-[10px] text-[#8A8279] mt-0.5 truncate">By {c.teacherName}</p>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Active Campaign Dashboard */}
              {activeCampaign && (
                <div className="xl:col-span-3 space-y-5 min-w-0">
                  {/* KPI Row */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 tabular-nums">
                    <div className="panel-obsidian rounded-xl p-4">
                      <p className="text-[11px] text-[#A6A09A]">Total Emails</p>
                      <p className="font-display text-2xl font-semibold text-[#F8F5ED] mt-1">{kpis.total}</p>
                    </div>
                    <div className="panel-hairline rounded-xl p-4">
                      <p className="text-[11px] text-[#A6A09A]">Pending</p>
                      <p className="font-display text-2xl font-semibold text-[#CFC8BC] mt-1">{kpis.pending}</p>
                    </div>
                    <div className="panel-hairline rounded-xl p-4">
                      <p className="text-[11px] text-[#A6A09A]">Sent (Accepted)</p>
                      <p className="font-display text-2xl font-semibold text-sky-300 mt-1">{kpis.sent}</p>
                    </div>
                    <div className="panel-hairline rounded-xl p-4">
                      <p className="text-[11px] text-[#A6A09A]">Delivered</p>
                      <p className="font-display text-2xl font-semibold text-emerald-400 mt-1">{kpis.delivered}</p>
                    </div>
                    <div className="panel-hairline rounded-xl p-4">
                      <p className="text-[11px] text-[#A6A09A]">Failed</p>
                      <p className="font-display text-2xl font-semibold text-rose-400 mt-1">{kpis.failed}</p>
                    </div>
                  </div>

                  {/* Animated Progress & Campaign Actions */}
                  <div className="panel-obsidian rounded-2xl p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="font-display text-xl font-semibold text-[#F8F5ED] truncate">
                          {activeCampaign.campaignName}
                        </h3>
                        <p className="text-xs text-[#A6A09A] mt-0.5">
                          {activeCampaign.eventName} · Template: {activeCampaign.templateTitle}
                        </p>
                      </div>
                      <span className="font-mono text-xs text-[#F5D47A] tabular-nums shrink-0">
                        {kpis.processed}/{kpis.total} processed ({kpis.pct}%)
                      </span>
                    </div>

                    <div className="h-2.5 w-full rounded-full bg-[#1C1712] overflow-hidden border border-[#D4AF37]/20">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${kpis.pct}%` }}
                        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                        className="h-full bg-gradient-to-r from-[#8C6820] via-[#D4AF37] to-[#F5D47A]"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      {canSendCurrent && kpis.pending > 0 && (
                        <button
                          onClick={handleResumePending}
                          disabled={sending}
                          className="btn-gold inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Resume Pending ({kpis.pending})
                        </button>
                      )}
                      {canSendCurrent && kpis.failed > 0 && (
                        <button
                          onClick={handleRetryAllFailed}
                          disabled={sending}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-500/15 border border-rose-500/35 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Retry All Failed ({kpis.failed})
                        </button>
                      )}
                      {isCampaignOwner && resendStatus?.webhookConfigured && (
                        <button
                          onClick={() => handleSyncWebhookEvents(false)}
                          disabled={syncingEvents || sending}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4AF37]/35 text-xs text-[#F5D47A] hover:bg-[#D4AF37]/10 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${syncingEvents ? 'animate-spin' : ''}`} />
                          Sync Delivery Events
                        </button>
                      )}
                      <button
                        onClick={handleDownloadAllZip}
                        disabled={downloadingZip || !activeTemplate || recipients.length === 0}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#F8F5ED]/15 text-xs text-[#CFC8BC] hover:border-[#D4AF37]/45 hover:text-[#F8F5ED] cursor-pointer disabled:opacity-50"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        {downloadingZip ? 'Zipping...' : 'Download All PDFs (ZIP)'}
                      </button>
                      <button
                        onClick={handleExportReportCsv}
                        disabled={recipients.length === 0}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#F8F5ED]/15 text-xs text-[#CFC8BC] hover:border-[#D4AF37]/45 hover:text-[#F8F5ED] cursor-pointer disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Export Report CSV
                      </button>
                    </div>
                  </div>

                  {/* Filter Bar */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="relative flex-1 max-w-sm">
                      <Search className="w-3.5 h-3.5 text-[#A6A09A] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search student, email, or cert ID..."
                        className="w-full pl-8 pr-3 py-2 rounded-lg bg-[#14120F] border border-[#F8F5ED]/10 text-xs text-[#F8F5ED] focus:border-[#D4AF37] focus:outline-none"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      {(['all', 'pending', 'processing', 'sent', 'delivered', 'failed'] as const).map((st) => (
                        <button
                          key={st}
                          onClick={() => setStatusFilter(st)}
                          className={`px-2.5 py-1.5 rounded-lg capitalize border transition-colors cursor-pointer ${
                            statusFilter === st
                              ? 'bg-[#D4AF37] text-[#080808] border-[#D4AF37] font-semibold'
                              : 'bg-[#120E0B] text-[#A6A09A] border-[#F8F5ED]/10 hover:text-[#F8F5ED]'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Recipient Table */}
                  <div className="panel-hairline rounded-2xl overflow-x-auto">
                    <table className="w-full text-left text-xs min-w-[680px]">
                      <thead className="border-b border-[#F8F5ED]/8 text-[#A6A09A]">
                        <tr>
                          <th className="py-3.5 px-4 font-medium">Student Name</th>
                          <th className="py-3.5 px-4 font-medium">Email</th>
                          <th className="py-3.5 px-4 font-medium">Certificate</th>
                          <th className="py-3.5 px-4 font-medium">Status</th>
                          <th className="py-3.5 px-4 font-medium text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F8F5ED]/6">
                        {loadingRecipients ? (
                          <tr>
                            <td colSpan={5} className="py-10 text-center text-[#A6A09A]">
                              Loading recipients...
                            </td>
                          </tr>
                        ) : filteredRecipients.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-10 text-center text-[#A6A09A]">
                              No recipients match this filter.
                            </td>
                          </tr>
                        ) : (
                          filteredRecipients.map((rec) => (
                            <tr key={rec.id} className="hover:bg-[#151412]/70">
                              <td className="py-3 px-4 font-medium text-[#F8F5ED]">
                                {rec.recipientName}
                              </td>
                              <td className="py-3 px-4 text-[#CFC8BC]">{rec.recipientEmail}</td>
                              <td className="py-3 px-4 font-mono text-[#F5D47A] whitespace-nowrap">
                                <button
                                  onClick={() => onOpenVerify(rec.certificateId)}
                                  className="hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                  {rec.certificateId}
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                              </td>
                              <td className="py-3 px-4">
                                <div className="flex flex-col items-start gap-1">
                                  <span
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium capitalize whitespace-nowrap ${statusBadgeStyle(rec.status)}`}
                                  >
                                    {rec.status === 'processing' && <Loader2 className="w-3 h-3 animate-spin" />}
                                    {rec.status === 'delivered' && <CheckCircle2 className="w-3 h-3" />}
                                    {rec.status === 'pending' && <Clock className="w-3 h-3" />}
                                    {rec.status}
                                  </span>
                                  {rec.status === 'failed' && rec.errorMessage && (
                                    <span className="text-[10px] text-rose-300/90 max-w-[240px] truncate" title={rec.errorMessage}>
                                      {rec.errorMessage}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    onClick={() => setDetailRecipient(rec)}
                                    title="View email details"
                                    className="p-1.5 rounded-lg border border-[#F8F5ED]/12 text-[#CFC8BC] hover:border-[#D4AF37]/45 hover:text-[#F5D47A] cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    onClick={() => handleDownloadRecipientPdf(rec)}
                                    disabled={downloadingPdfId === rec.id || !activeTemplate}
                                    title="Download certificate PDF"
                                    className="p-1.5 rounded-lg border border-[#F8F5ED]/12 text-[#CFC8BC] hover:border-[#D4AF37]/45 hover:text-[#F5D47A] cursor-pointer disabled:opacity-40"
                                  >
                                    {downloadingPdfId === rec.id ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Download className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  {canSendCurrent && rec.status === 'failed' && (
                                    <button
                                      onClick={() => handleRetrySingle(rec)}
                                      disabled={sending}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-[11px] font-medium text-rose-200 hover:bg-rose-500/25 cursor-pointer disabled:opacity-40"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                      Retry
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  <p className="text-[11px] text-[#8A8279]">
                    Note: <span className="text-sky-300 font-medium">Sent</span> confirms your SMTP mail server accepted the message and PDF attachment. Standard SMTP does not report inbox open/delivery receipts.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Confirmation Dialog before sending */}
      {confirmOpen && pendingDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80">
          <div className="panel-obsidian rounded-2xl max-w-md w-full p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] uppercase tracking-widest text-[#D4AF37]">Confirm Campaign Send</p>
                <h3 className="font-display text-2xl font-semibold text-[#F8F5ED] mt-1">
                  Send {pendingDraft.rows.length} Certificate Emails?
                </h3>
              </div>
              <button onClick={() => setConfirmOpen(false)} className="text-[#A6A09A] hover:text-[#F8F5ED] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-[#0B0805] border border-[#D4AF37]/20 p-4 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-[#A6A09A]">Campaign</span>
                <span className="text-[#F8F5ED] font-medium truncate">{campaignName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#A6A09A]">Valid Recipients</span>
                <span className="text-[#F5D47A] font-mono tabular-nums">{pendingDraft.rows.length}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#A6A09A]">Sender Domain</span>
                <span className="text-[#F8F5ED] font-mono">{resendStatus?.fromDomain || 'Not configured'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#A6A09A]">Batch Pacing</span>
                <span className="text-[#CFC8BC]">1 email / 350ms</span>
              </div>
            </div>

            <p className="text-xs text-[#A6A09A] leading-relaxed">
              Each recipient will receive a personalized email with their individual QR-verified PDF certificate attached.
              Duplicate sends are prevented using unique idempotency keys.
            </p>

            <div className="flex items-center justify-end gap-2.5">
              <button
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 rounded-lg text-xs text-[#A6A09A] hover:text-[#F8F5ED] cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmSendCampaign}
                className="btn-gold inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                SEND ALL CERTIFICATES
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Recipient Email Details Modal */}
      {detailRecipient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80">
          <div className="panel-obsidian rounded-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] uppercase tracking-widest text-[#D4AF37]">Recipient Delivery Details</p>
                <h3 className="font-display text-xl font-semibold text-[#F8F5ED] mt-1">
                  {detailRecipient.recipientName}
                </h3>
                <p className="text-xs text-[#A6A09A]">{detailRecipient.recipientEmail}</p>
              </div>
              <button
                onClick={() => setDetailRecipient(null)}
                className="text-[#A6A09A] hover:text-[#F8F5ED] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-[#0B0805] border border-[#F8F5ED]/10 p-4 space-y-2.5 text-xs">
              <div className="flex justify-between gap-3">
                <span className="text-[#A6A09A]">Status</span>
                <span className={`px-2 py-0.5 rounded border capitalize ${statusBadgeStyle(detailRecipient.status)}`}>
                  {detailRecipient.status}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#A6A09A]">Certificate ID</span>
                <span className="font-mono text-[#F5D47A]">{detailRecipient.certificateId}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#A6A09A]">PDF Filename</span>
                <span className="font-mono text-[#CFC8BC] text-right break-all">{detailRecipient.filename}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#A6A09A]">SMTP Message ID</span>
                <span className="font-mono text-[#CFC8BC] text-right break-all">
                  {detailRecipient.resendMessageId || '—'}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#A6A09A]">Sent At</span>
                <span className="text-[#CFC8BC] tabular-nums">{formatDateTime(detailRecipient.sentAt)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#A6A09A]">Delivered At</span>
                <span className="text-emerald-300 tabular-nums">{formatDateTime(detailRecipient.deliveredAt)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#A6A09A]">Retry Count</span>
                <span className="text-[#CFC8BC] tabular-nums">{detailRecipient.retryCount}</span>
              </div>
            </div>

            {detailRecipient.errorMessage && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-950/25 p-3.5 text-xs text-rose-200">
                <p className="font-semibold mb-1">Provider Note / Error</p>
                <p>{detailRecipient.errorMessage}</p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <button
                onClick={() => onOpenVerify(detailRecipient.certificateId)}
                className="inline-flex items-center gap-1.5 text-xs text-[#F5D47A] hover:underline cursor-pointer"
              >
                Open Verification Page
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => handleDownloadRecipientPdf(detailRecipient)}
                className="px-4 py-2 rounded-lg border border-[#D4AF37]/35 text-xs text-[#F5D47A] hover:bg-[#D4AF37]/10 cursor-pointer"
              >
                Download PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
