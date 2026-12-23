import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Award,
  Box,
  Check,
  Copy,
  Download,
  Eye,
  Image as ImageIcon,
  Layers,
  PenTool,
  QrCode,
  Save,
  Send,
  Shield,
  Sliders,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import type {
  BorderStyle,
  CertificateElement,
  CertificateTemplate,
  CertificateTheme,
  FontChoice,
  UserProfile,
} from '../types.ts';
import { DYNAMIC_PLACEHOLDERS } from '../types.ts';
import {
  cloneElements,
  getCanvasDimensions,
  interpolateText,
  SAMPLE_VALUES,
  STARTER_PRESETS,
  THEME_PALETTES,
} from '../lib/templates.ts';
import {
  buildVerifyUrl,
  compressImageFile,
  generateCertificatePdfBytes,
  generateQrDataUrl,
  triggerBlobDownload,
} from '../lib/pdfGenerator.ts';
import { saveTemplate } from '../lib/dbService.ts';
import { makeDocId } from '../firebase.ts';

const Certificate3DPreview = lazy(() =>
  import('./Certificate3DPreview.tsx').then((m) => ({ default: m.Certificate3DPreview }))
);
const GoldenStageEnvironment = lazy(() =>
  import('./GoldenStageEnvironment.tsx').then((m) => ({ default: m.GoldenStageEnvironment }))
);

interface CertificateDesignerProps {
  user: UserProfile;
  initialTemplate?: CertificateTemplate | null;
  onBack: () => void;
  onSaved: (template: CertificateTemplate) => void;
}

const FONT_OPTIONS: FontChoice[] = [
  'Playfair Display',
  'Great Vibes',
  'Plus Jakarta Sans',
  'JetBrains Mono',
];

const COLOR_SWATCHES = [
  '#1C1710',
  '#4F4432',
  '#8C6820',
  '#D4AF37',
  '#F5D47A',
  '#F8F5ED',
  '#0D261F',
  '#0E192D',
];

export function CertificateDesigner({
  user,
  initialTemplate,
  onBack,
  onSaved,
}: CertificateDesignerProps) {
  const isNewRef = useRef(!initialTemplate);
  const [template, setTemplate] = useState<CertificateTemplate>(() => {
    if (initialTemplate) {
      return { ...initialTemplate, elements: cloneElements(initialTemplate.elements) };
    }
    const preset = STARTER_PRESETS[0];
    return {
      ...preset,
      id: makeDocId('TPL'),
      elements: cloneElements(preset.elements),
      status: 'draft',
      creatorId: user.uid,
      creatorName: user.displayName,
    };
  });

  const [selectedId, setSelectedId] = useState<string | null>(template.elements[0]?.id ?? null);
  const [inspectorTab, setInspectorTab] = useState<'style' | 'properties' | 'layers'>('style');
  const [previewSample, setPreviewSample] = useState(true);
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [sampleQr, setSampleQr] = useState<string>('');
  const [dragState, setDragState] = useState<{
    id: string;
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const canvasRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const sigInputRef = useRef<HTMLInputElement>(null);

  const dims = getCanvasDimensions(template.orientation);
  const palette = THEME_PALETTES[template.theme] || THEME_PALETTES['ivory-gold'];

  useEffect(() => {
    generateQrDataUrl(buildVerifyUrl(SAMPLE_VALUES.certificate_id), '#14110B', '#FFFFFF')
      .then(setSampleQr)
      .catch(() => {});
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2800);
  };

  const selectedEl = useMemo(
    () => template.elements.find((e) => e.id === selectedId) || null,
    [template.elements, selectedId]
  );

  // Pointer drag & resize handling on canvas
  useEffect(() => {
    if (!dragState) return;
    const onMove = (e: PointerEvent) => {
      if (!canvasRef.current) return;
      const rect = canvasRef.current.getBoundingClientRect();
      const dxPct = ((e.clientX - dragState.startX) / rect.width) * 100;
      const dyPct = ((e.clientY - dragState.startY) / rect.height) * 100;

      setTemplate((prev) => ({
        ...prev,
        elements: prev.elements.map((el) => {
          if (el.id !== dragState.id) return el;
          if (dragState.mode === 'move') {
            let nx = Math.max(0, Math.min(100 - el.width, dragState.origX + dxPct));
            let ny = Math.max(0, Math.min(100 - el.height, dragState.origY + dyPct));
            // Subtle snap to horizontal center
            const center = nx + el.width / 2;
            if (Math.abs(center - 50) < 1.2) {
              nx = 50 - el.width / 2;
            }
            return { ...el, x: Number(nx.toFixed(1)), y: Number(ny.toFixed(1)) };
          }
          const nw = Math.max(6, Math.min(100 - el.x, dragState.origW + dxPct));
          const nh = Math.max(3, Math.min(100 - el.y, dragState.origH + dyPct));
          return { ...el, width: Number(nw.toFixed(1)), height: Number(nh.toFixed(1)) };
        }),
      }));
    };
    const onUp = () => setDragState(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragState]);

  const updateElement = (id: string, patch: Partial<CertificateElement>) => {
    setTemplate((prev) => ({
      ...prev,
      elements: prev.elements.map((el) => (el.id === id ? { ...el, ...patch } : el)),
    }));
  };

  const addElement = (el: CertificateElement) => {
    setTemplate((prev) => ({ ...prev, elements: [...prev.elements, el] }));
    setSelectedId(el.id);
    setInspectorTab('style');
  };

  const handleAddText = (content = 'New Certificate Text', label = 'Text Block') => {
    addElement({
      id: `el-${Date.now()}`,
      type: 'text',
      label,
      content,
      x: 25,
      y: 45,
      width: 50,
      height: 7,
      fontFamily: 'Playfair Display',
      fontSize: 26,
      fontWeight: '600',
      italic: false,
      uppercase: false,
      color: palette.text,
      align: 'center',
      letterSpacing: 0.5,
      opacity: 1,
    });
  };

  const handleAddQr = () => {
    addElement({
      id: `el-${Date.now()}`,
      type: 'qr',
      label: 'Verification QR',
      content: '{{certificate_id}}',
      x: 82,
      y: 74,
      width: 11,
      height: 15,
      fontFamily: 'JetBrains Mono',
      fontSize: 10,
      fontWeight: '500',
      italic: false,
      uppercase: false,
      color: palette.accent,
      align: 'center',
      letterSpacing: 0,
      opacity: 1,
    });
  };

  const handleAddSeal = () => {
    addElement({
      id: `el-${Date.now()}`,
      type: 'seal',
      label: 'Gold Ribbon Seal',
      content: 'VERIFIED',
      x: 43,
      y: 76,
      width: 14,
      height: 17,
      fontFamily: 'Playfair Display',
      fontSize: 11,
      fontWeight: '700',
      italic: false,
      uppercase: true,
      color: palette.accent,
      align: 'center',
      letterSpacing: 1,
      opacity: 1,
    });
  };

  const handleAddCrest = () => {
    addElement({
      id: `el-${Date.now()}`,
      type: 'crest',
      label: 'Trophy Crest',
      content: 'trophy',
      x: 42,
      y: 10,
      width: 16,
      height: 15,
      fontFamily: 'Playfair Display',
      fontSize: 24,
      fontWeight: '600',
      italic: false,
      uppercase: false,
      color: palette.accent,
      align: 'center',
      letterSpacing: 0,
      opacity: 1,
    });
  };

  const handleUploadAsset = async (file: File, kind: 'image' | 'signature') => {
    try {
      const dataUrl = await compressImageFile(file, kind === 'signature' ? 320 : 280);
      addElement({
        id: `el-${Date.now()}`,
        type: kind,
        label: kind === 'signature' ? 'Uploaded Signature' : 'Logo / Image',
        content: kind === 'signature' ? 'Authorized Signatory' : file.name.slice(0, 40),
        x: kind === 'signature' ? 62 : 12,
        y: kind === 'signature' ? 76 : 12,
        width: kind === 'signature' ? 22 : 14,
        height: kind === 'signature' ? 11 : 12,
        fontFamily: 'Plus Jakarta Sans',
        fontSize: 14,
        fontWeight: '500',
        italic: false,
        uppercase: false,
        color: palette.text,
        align: 'center',
        letterSpacing: 0,
        opacity: 1,
        imageUrl: dataUrl,
      });
      showToast(kind === 'signature' ? 'Signature added to canvas.' : 'Logo added to canvas.');
    } catch {
      showToast('Could not read that image file.');
    }
  };

  const moveLayer = (id: string, dir: 'up' | 'down') => {
    setTemplate((prev) => {
      const idx = prev.elements.findIndex((e) => e.id === id);
      if (idx === -1) return prev;
      const target = dir === 'up' ? idx + 1 : idx - 1;
      if (target < 0 || target >= prev.elements.length) return prev;
      const copy = [...prev.elements];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return { ...prev, elements: copy };
    });
  };

  const duplicateElement = (id: string) => {
    const orig = template.elements.find((e) => e.id === id);
    if (!orig) return;
    addElement({
      ...orig,
      id: `el-${Date.now()}`,
      label: `${orig.label} Copy`,
      x: Math.min(90, orig.x + 3),
      y: Math.min(90, orig.y + 3),
    });
  };

  const removeElement = (id: string) => {
    setTemplate((prev) => ({
      ...prev,
      elements: prev.elements.filter((e) => e.id !== id),
    }));
    if (selectedId === id) setSelectedId(null);
  };

  const handleSave = async (targetStatus: 'draft' | 'pending' | 'published') => {
    if (!template.title.trim()) {
      showToast('Please enter a template title.');
      return;
    }
    setSaving(true);
    try {
      const next: CertificateTemplate = {
        ...template,
        status: targetStatus,
        rejectionReason: '',
      };
      const saved = await saveTemplate(next, isNewRef.current, user);
      isNewRef.current = false;
      setTemplate(saved);
      onSaved(saved);
      showToast(
        targetStatus === 'published'
          ? 'Template published and ready for bulk generation.'
          : targetStatus === 'pending'
            ? 'Submitted to Admin approval queue.'
            : 'Draft saved securely.'
      );
    } catch {
      showToast('Failed to save template. Check permissions.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportSamplePdf = async () => {
    setExporting(true);
    try {
      const bytes = await generateCertificatePdfBytes(template, SAMPLE_VALUES);
      triggerBlobDownload(
        new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
        `${template.title.replace(/[^a-zA-Z0-9_-]/g, '_')}_sample.pdf`
      );
      showToast('Sample PDF generated.');
    } catch {
      showToast('PDF export failed.');
    } finally {
      setExporting(false);
    }
  };

  const applyTheme = (themeKey: CertificateTheme) => {
    const p = THEME_PALETTES[themeKey];
    setTemplate((prev) => ({
      ...prev,
      theme: themeKey,
      backgroundColor: p.bg,
      accentColor: p.accent,
      elements: prev.elements.map((el) => {
        if (el.type === 'text') {
          return { ...el, color: el.fontSize >= 24 && el.content.includes('event') ? p.accent : p.text };
        }
        if (el.type === 'crest' || el.type === 'seal') {
          return { ...el, color: p.accent };
        }
        return el;
      }),
    }));
  };

  const applyPreset = (presetIdx: number) => {
    const preset = STARTER_PRESETS[presetIdx];
    if (!preset) return;
    setTemplate((prev) => ({
      ...prev,
      title: prev.title || preset.title,
      orientation: preset.orientation,
      theme: preset.theme,
      backgroundColor: preset.backgroundColor,
      accentColor: preset.accentColor,
      borderStyle: preset.borderStyle,
      elements: cloneElements(preset.elements),
    }));
    showToast(`Applied "${preset.title}" layout.`);
  };

  return (
    <div className="min-h-screen bg-[#090604] text-[#F8F5ED] flex flex-col relative overflow-x-hidden">
      {/* Default Full-Page 3D Golden Award Stage Background */}
      <div className="fixed inset-0 w-full h-full z-0 pointer-events-none">
        <Suspense fallback={<div className="w-full h-full bg-[#090604]" />}>
          <GoldenStageEnvironment variant="dashboard" />
        </Suspense>
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 85% 85% at 50% 45%, rgba(9,6,4,0.28) 0%, rgba(9,6,4,0.74) 100%)',
          }}
        />
      </div>

      {/* Studio Header */}
      <header className="relative z-20 h-16 border-b border-[#D4AF37]/20 bg-[#0B0705]/80 px-4 md:px-6 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={onBack}
            className="p-2 rounded-lg text-[#A6A09A] hover:text-[#F5D47A] hover:bg-[#171511] transition-colors cursor-pointer shrink-0"
            title="Back to dashboard"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <input
            type="text"
            value={template.title}
            onChange={(e) => setTemplate((prev) => ({ ...prev, title: e.target.value }))}
            className="bg-transparent border-b border-transparent focus:border-[#D4AF37] focus:outline-none font-display text-base md:text-lg font-semibold text-[#F8F5ED] min-w-[140px] max-w-[300px] truncate"
            placeholder="Untitled Template"
          />
          <span className="hidden lg:inline text-xs text-[#A6A09A] whitespace-nowrap">
            · {template.status.charAt(0).toUpperCase() + template.status.slice(1)}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* 2D Edit / 3D Museum Frame Preview Switch */}
          <div className="inline-flex items-center bg-[#14120F] border border-[#D4AF37]/30 rounded-lg p-0.5 text-xs">
            <button
              onClick={() => setViewMode('2d')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === '2d'
                  ? 'bg-[#D4AF37] text-[#080808] font-semibold'
                  : 'text-[#A6A09A] hover:text-[#F8F5ED]'
              }`}
            >
              2D Edit
            </button>
            <button
              onClick={() => setViewMode('3d')}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === '3d'
                  ? 'bg-[#D4AF37] text-[#080808] font-semibold'
                  : 'text-[#A6A09A] hover:text-[#F8F5ED]'
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              3D Preview
            </button>
          </div>

          <button
            onClick={() => setPreviewSample((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
              previewSample
                ? 'border-[#D4AF37]/50 text-[#F5D47A] bg-[#D4AF37]/10'
                : 'border-[#F8F5ED]/15 text-[#A6A09A] hover:text-[#F8F5ED]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{previewSample ? 'Sample Data' : 'Placeholders'}</span>
          </button>

          <button
            onClick={handleExportSamplePdf}
            disabled={exporting}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-[#F8F5ED]/15 text-[#F8F5ED] hover:border-[#D4AF37] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? 'Exporting...' : 'PDF'}
          </button>

          <button
            onClick={() => handleSave('draft')}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[#D4AF37]/35 text-[#F8F5ED] hover:border-[#F5D47A] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Save Draft</span>
          </button>

          {user.role === 'admin' ? (
            <button
              onClick={() => handleSave('published')}
              disabled={saving}
              className="btn-gold inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Publish'}
            </button>
          ) : (
            <button
              onClick={() => handleSave('pending')}
              disabled={saving}
              className="btn-gold inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              {saving ? 'Sending...' : 'Submit'}
            </button>
          )}
        </div>
      </header>

      {/* Main 3-Pane Studio Workspace */}
      <div className="relative z-10 flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Left Tool Rail */}
        <aside className="lg:w-[88px] border-b lg:border-b-0 lg:border-r border-[#D4AF37]/15 bg-[#0C0806]/78 p-2 lg:py-4 flex lg:flex-col items-center gap-2 overflow-x-auto shrink-0">
          <button
            onClick={() => handleAddText('Certificate Subtitle', 'Text Block')}
            className="flex flex-col items-center justify-center gap-1 w-16 h-14 rounded-xl text-[#CFC8BC] hover:bg-[#1A1711] hover:text-[#F5D47A] transition-colors cursor-pointer shrink-0"
          >
            <Type className="w-4 h-4" />
            <span className="text-[11px]">Text</span>
          </button>
          <button
            onClick={() => imageInputRef.current?.click()}
            className="flex flex-col items-center justify-center gap-1 w-16 h-14 rounded-xl text-[#CFC8BC] hover:bg-[#1A1711] hover:text-[#F5D47A] transition-colors cursor-pointer shrink-0"
          >
            <ImageIcon className="w-4 h-4" />
            <span className="text-[11px]">Image</span>
          </button>
          <button
            onClick={() => sigInputRef.current?.click()}
            className="flex flex-col items-center justify-center gap-1 w-16 h-14 rounded-xl text-[#CFC8BC] hover:bg-[#1A1711] hover:text-[#F5D47A] transition-colors cursor-pointer shrink-0"
          >
            <PenTool className="w-4 h-4" />
            <span className="text-[11px]">Signature</span>
          </button>
          <button
            onClick={handleAddCrest}
            className="flex flex-col items-center justify-center gap-1 w-16 h-14 rounded-xl text-[#CFC8BC] hover:bg-[#1A1711] hover:text-[#F5D47A] transition-colors cursor-pointer shrink-0"
          >
            <Award className="w-4 h-4" />
            <span className="text-[11px]">Crest</span>
          </button>
          <button
            onClick={handleAddSeal}
            className="flex flex-col items-center justify-center gap-1 w-16 h-14 rounded-xl text-[#CFC8BC] hover:bg-[#1A1711] hover:text-[#F5D47A] transition-colors cursor-pointer shrink-0"
          >
            <Shield className="w-4 h-4" />
            <span className="text-[11px]">Seal</span>
          </button>
          <button
            onClick={handleAddQr}
            className="flex flex-col items-center justify-center gap-1 w-16 h-14 rounded-xl text-[#CFC8BC] hover:bg-[#1A1711] hover:text-[#F5D47A] transition-colors cursor-pointer shrink-0"
          >
            <QrCode className="w-4 h-4" />
            <span className="text-[11px]">QR Code</span>
          </button>

          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleUploadAsset(f, 'image');
              e.target.value = '';
            }}
          />
          <input
            ref={sigInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleUploadAsset(f, 'signature');
              e.target.value = '';
            }}
          />
        </aside>

        {/* Center Interactive Canvas Stage */}
        <main className="flex-1 bg-transparent p-4 md:p-8 flex flex-col items-center justify-center overflow-auto relative">
          {viewMode === '3d' ? (
            <div className="w-full h-full min-h-[480px] flex-1 flex flex-col">
              <Suspense
                fallback={
                  <div className="flex-1 flex items-center justify-center text-sm text-[#F5D47A]">
                    Initializing interactive 3D museum frame...
                  </div>
                }
              >
                <Certificate3DPreview
                  template={template}
                  values={previewSample ? SAMPLE_VALUES : undefined}
                  className="flex-1"
                />
              </Suspense>
            </div>
          ) : (
            <>
              {/* Quick Dynamic Placeholder Bar */}
              <div className="mb-4 flex flex-wrap items-center justify-center gap-1.5 max-w-4xl">
                <span className="text-[11px] text-[#A6A09A] mr-1">Insert Field:</span>
                {DYNAMIC_PLACEHOLDERS.map((p) => (
                  <button
                    key={p.key}
                    onClick={() => handleAddText(p.key, p.label)}
                    className="px-2.5 py-1 rounded-md text-[11px] font-mono bg-[#14120F] border border-[#D4AF37]/20 text-[#F5D47A] hover:border-[#F5D47A] transition-colors cursor-pointer"
                  >
                    {p.key}
                  </button>
                ))}
              </div>

              {/* Interactive Draggable Certificate Surface */}
              <div
                className="w-full flex items-center justify-center"
                style={{ maxWidth: template.orientation === 'landscape' ? '920px' : '540px' }}
              >
                <div
                  ref={canvasRef}
                  onClick={() => setSelectedId(null)}
                  className="relative w-full overflow-hidden rounded-sm shadow-[0_30px_90px_-20px_rgba(0,0,0,0.95)] select-none touch-none"
                  style={{
                    aspectRatio: `${dims.width} / ${dims.height}`,
                    backgroundColor: template.backgroundColor,
                    containerType: 'inline-size',
                  }}
                >
                  {/* Border & Ribbon Visual Decoration */}
                  {template.borderStyle === 'ribbon' && (
                    <>
                      <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 1000 707" preserveAspectRatio="none">
                        <polygon points="0,0 220,0 0,200" fill="#0C0B09" />
                        <polygon points="145,0 180,0 0,162 0,130" fill={template.accentColor} />
                        <polygon points="195,0 210,0 0,192 0,178" fill="#F5D47A" />
                        <polygon points="1000,707 780,707 1000,507" fill="#0C0B09" />
                        <polygon points="855,707 820,707 1000,545 1000,577" fill={template.accentColor} />
                        <polygon points="805,707 790,707 1000,515 1000,529" fill="#F5D47A" />
                      </svg>
                      <div
                        className="absolute inset-[2.2%] pointer-events-none border-2"
                        style={{ borderColor: template.accentColor }}
                      />
                      <div
                        className="absolute inset-[3.1%] pointer-events-none border"
                        style={{ borderColor: `${template.accentColor}66` }}
                      />
                    </>
                  )}
                  {template.borderStyle === 'ornate' && (
                    <>
                      <div
                        className="absolute inset-[2.4%] pointer-events-none border-[3px]"
                        style={{ borderColor: template.accentColor }}
                      />
                      <div
                        className="absolute inset-[3.6%] pointer-events-none border"
                        style={{ borderColor: '#F5D47A88' }}
                      />
                    </>
                  )}
                  {template.borderStyle === 'double-line' && (
                    <>
                      <div
                        className="absolute inset-[2.4%] pointer-events-none border-2"
                        style={{ borderColor: template.accentColor }}
                      />
                      <div
                        className="absolute inset-[3.5%] pointer-events-none border"
                        style={{ borderColor: template.accentColor }}
                      />
                    </>
                  )}
                  {template.borderStyle === 'minimal' && (
                    <div
                      className="absolute inset-[3%] pointer-events-none border"
                      style={{ borderColor: template.accentColor }}
                    />
                  )}

                  {/* Subtle center vertical alignment guide while dragging */}
                  {dragState && (
                    <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-px border-l border-dashed border-[#D4AF37]/50 pointer-events-none" />
                  )}

                  {/* Draggable & Resizable Elements */}
                  {template.elements.map((el) => {
                    const isSelected = el.id === selectedId;
                    const displayText = previewSample
                      ? interpolateText(el.content, SAMPLE_VALUES)
                      : el.content;
                    const fontFamily =
                      el.fontFamily === 'Playfair Display'
                        ? '"Playfair Display", Georgia, serif'
                        : el.fontFamily === 'Great Vibes'
                          ? '"Great Vibes", cursive'
                          : el.fontFamily === 'JetBrains Mono'
                            ? '"JetBrains Mono", monospace'
                            : '"Plus Jakarta Sans", sans-serif';

                    // Responsive font sizing relative to canvas width
                    const scaleFactor = template.orientation === 'landscape' ? 920 / 1120 : 540 / 792;
                    const computedSize = Math.max(8, el.fontSize * scaleFactor);

                    return (
                      <div
                        key={el.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedId(el.id);
                        }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelectedId(el.id);
                          setDragState({
                            id: el.id,
                            mode: 'move',
                            startX: e.clientX,
                            startY: e.clientY,
                            origX: el.x,
                            origY: el.y,
                            origW: el.width,
                            origH: el.height,
                          });
                        }}
                        style={{
                          left: `${el.x}%`,
                          top: `${el.y}%`,
                          width: `${el.width}%`,
                          height: `${el.height}%`,
                          opacity: el.opacity ?? 1,
                        }}
                        className={`absolute flex items-center justify-center cursor-move transition-shadow ${
                          isSelected
                            ? 'ring-2 ring-[#F5D47A] shadow-[0_0_0_1px_rgba(8,8,8,0.6)] z-20'
                            : 'hover:ring-1 hover:ring-[#D4AF37]/60 z-10'
                        }`}
                      >
                        {el.type === 'text' && (
                          <div
                            className="w-full px-1 leading-tight whitespace-pre-wrap break-words"
                            style={{
                              fontFamily,
                              fontSize: `clamp(8px, ${((el.fontSize / dims.width) * 100).toFixed(2)}cqi, ${computedSize * 1.15}px)`,
                              fontWeight: el.fontWeight,
                              fontStyle: el.italic ? 'italic' : 'normal',
                              textTransform: el.uppercase ? 'uppercase' : 'none',
                              color: el.color,
                              textAlign: el.align,
                              letterSpacing: `${el.letterSpacing * 0.6}px`,
                            }}
                          >
                            {displayText}
                          </div>
                        )}

                        {el.type === 'crest' && (
                          <svg viewBox="0 0 120 100" className="w-full h-full pointer-events-none">
                            <path
                              d="M36 22 H84 Q80 62 60 66 Q40 62 36 22 Z"
                              fill={el.color}
                            />
                            <path d="M36 32 Q18 32 22 50 Q26 60 40 58" fill="none" stroke={el.color} strokeWidth="5" />
                            <path d="M84 32 Q102 32 98 50 Q94 60 80 58" fill="none" stroke={el.color} strokeWidth="5" />
                            <rect x="54" y="64" width="12" height="16" fill={el.color} />
                            <rect x="40" y="78" width="40" height="8" rx="2" fill={el.color} />
                          </svg>
                        )}

                        {el.type === 'seal' && (
                          <svg viewBox="0 0 100 120" className="w-full h-full pointer-events-none">
                            <polygon points="36,56 20,114 35,103 45,115 48,60" fill="#8C6820" />
                            <polygon points="64,56 80,114 65,103 55,115 52,60" fill={el.color} />
                            <circle cx="50" cy="46" r="30" fill={el.color} />
                            <circle cx="50" cy="46" r="24" fill="none" stroke="#F5D47A" strokeWidth="2.5" />
                            <text x="50" y="50" textAnchor="middle" fill="#3B2B0A" fontSize="9" fontWeight="700" fontFamily="Playfair Display">
                              {(el.content || 'SEAL').slice(0, 8)}
                            </text>
                          </svg>
                        )}

                        {el.type === 'qr' && (
                          <div
                            className="w-full h-full bg-white p-1 flex items-center justify-center border"
                            style={{ borderColor: template.accentColor }}
                          >
                            {sampleQr ? (
                              <img src={sampleQr} alt="QR Code" className="w-full h-full object-contain pointer-events-none" />
                            ) : (
                              <QrCode className="w-8 h-8 text-[#1C1710]" />
                            )}
                          </div>
                        )}

                        {el.type === 'image' && el.imageUrl && (
                          <img
                            src={el.imageUrl}
                            alt={el.label}
                            className="w-full h-full object-contain pointer-events-none"
                          />
                        )}

                        {el.type === 'signature' && (
                          <div className="w-full h-full flex flex-col justify-end items-center pointer-events-none px-1">
                            {el.imageUrl ? (
                              <img src={el.imageUrl} alt="Signature" className="max-h-[62%] max-w-full object-contain mb-0.5" />
                            ) : (
                              <span style={{ fontFamily: '"Great Vibes", cursive', color: el.color, fontSize: `${Math.max(12, el.fontSize * 0.65)}px` }}>
                                A. Vance
                              </span>
                            )}
                            <div className="w-full border-t" style={{ borderColor: palette.dark ? 'rgba(212,175,55,0.6)' : 'rgba(28,23,16,0.5)' }} />
                            <span className="text-[9px] uppercase tracking-wider mt-0.5" style={{ color: palette.muted }}>
                              {displayText}
                            </span>
                          </div>
                        )}

                        {/* Resize Handle */}
                        {isSelected && (
                          <div
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              setDragState({
                                id: el.id,
                                mode: 'resize',
                                startX: e.clientX,
                                startY: e.clientY,
                                origX: el.x,
                                origY: el.y,
                                origW: el.width,
                                origH: el.height,
                              });
                            }}
                            className="absolute -right-1.5 -bottom-1.5 w-3.5 h-3.5 rounded-full bg-[#F5D47A] border border-[#080808] cursor-se-resize"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <p className="mt-4 text-xs text-[#A6A09A]">
                Drag elements to position · Drag gold corner dot to resize · {dims.width} × {dims.height}px base
              </p>
            </>
          )}

          {toast && (
            <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-full bg-[#171511] border border-[#D4AF37]/50 text-xs font-medium text-[#F5D47A] shadow-xl">
              {toast}
            </div>
          )}
        </main>

        {/* Right Inspector Panel */}
        <aside className="lg:w-[320px] border-t lg:border-t-0 lg:border-l border-[#F8F5ED]/8 bg-[#0E0D0B] flex flex-col shrink-0">
          {/* Inspector Tabs */}
          <div className="grid grid-cols-3 border-b border-[#F8F5ED]/8">
            {[
              { id: 'style', label: 'Style', icon: Sliders },
              { id: 'properties', label: 'Canvas', icon: Upload },
              { id: 'layers', label: 'Layers', icon: Layers },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setInspectorTab(tab.id as typeof inspectorTab)}
                  className={`py-3 text-xs font-medium inline-flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                    inspectorTab === tab.id
                      ? 'border-[#D4AF37] text-[#F5D47A] bg-[#161410]'
                      : 'border-transparent text-[#A6A09A] hover:text-[#F8F5ED]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="p-5 overflow-y-auto flex-1 space-y-5">
            {inspectorTab === 'style' && (
              <>
                {!selectedEl ? (
                  <p className="text-xs text-[#A6A09A] py-8 text-center">
                    Click any element on the certificate to edit its text, font, color, or position.
                  </p>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#F8F5ED]">{selectedEl.label}</span>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => duplicateElement(selectedEl.id)}
                          className="p-1.5 rounded text-[#A6A09A] hover:text-[#F5D47A] hover:bg-[#1A1711] cursor-pointer"
                          title="Duplicate"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => removeElement(selectedEl.id)}
                          className="p-1.5 rounded text-[#A6A09A] hover:text-rose-400 hover:bg-[#1A1711] cursor-pointer"
                          title="Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {(selectedEl.type === 'text' || selectedEl.type === 'signature' || selectedEl.type === 'seal') && (
                      <div>
                        <label className="block text-[11px] text-[#A6A09A] mb-1.5">
                          {selectedEl.type === 'seal' ? 'Seal Label' : 'Content / Placeholder'}
                        </label>
                        <textarea
                          rows={2}
                          value={selectedEl.content}
                          onChange={(e) => updateElement(selectedEl.id, { content: e.target.value })}
                          className="w-full px-3 py-2 rounded-lg bg-[#151412] border border-[#F8F5ED]/10 focus:border-[#D4AF37] focus:outline-none text-xs text-[#F8F5ED]"
                        />
                      </div>
                    )}

                    {selectedEl.type === 'text' && (
                      <>
                        <div>
                          <label className="block text-[11px] text-[#A6A09A] mb-1.5">Font Family</label>
                          <select
                            value={selectedEl.fontFamily}
                            onChange={(e) => updateElement(selectedEl.id, { fontFamily: e.target.value as FontChoice })}
                            className="w-full px-3 py-2 rounded-lg bg-[#151412] border border-[#F8F5ED]/10 focus:border-[#D4AF37] focus:outline-none text-xs text-[#F8F5ED]"
                          >
                            {FONT_OPTIONS.map((f) => (
                              <option key={f} value={f} className="bg-[#151412]">
                                {f}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <div className="flex items-center justify-between text-[11px] text-[#A6A09A] mb-1.5">
                            <span>Font Size</span>
                            <span className="font-mono text-[#F5D47A] tabular-nums">{selectedEl.fontSize}px</span>
                          </div>
                          <input
                            type="range"
                            min={10}
                            max={96}
                            value={selectedEl.fontSize}
                            onChange={(e) => updateElement(selectedEl.id, { fontSize: Number(e.target.value) })}
                            className="w-full accent-[#D4AF37]"
                          />
                        </div>

                        <div>
                          <div className="flex items-center justify-between text-[11px] text-[#A6A09A] mb-1.5">
                            <span>Letter Spacing</span>
                            <span className="font-mono text-[#F5D47A] tabular-nums">{selectedEl.letterSpacing}px</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={12}
                            step={0.5}
                            value={selectedEl.letterSpacing}
                            onChange={(e) => updateElement(selectedEl.id, { letterSpacing: Number(e.target.value) })}
                            className="w-full accent-[#D4AF37]"
                          />
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => updateElement(selectedEl.id, { align: 'left' })}
                            className={`flex-1 py-2 rounded-lg border text-xs flex justify-center cursor-pointer ${
                              selectedEl.align === 'left' ? 'border-[#D4AF37] text-[#F5D47A] bg-[#D4AF37]/10' : 'border-[#F8F5ED]/10 text-[#A6A09A]'
                            }`}
                          >
                            <AlignLeft className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => updateElement(selectedEl.id, { align: 'center' })}
                            className={`flex-1 py-2 rounded-lg border text-xs flex justify-center cursor-pointer ${
                              selectedEl.align === 'center' ? 'border-[#D4AF37] text-[#F5D47A] bg-[#D4AF37]/10' : 'border-[#F8F5ED]/10 text-[#A6A09A]'
                            }`}
                          >
                            <AlignCenter className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => updateElement(selectedEl.id, { align: 'right' })}
                            className={`flex-1 py-2 rounded-lg border text-xs flex justify-center cursor-pointer ${
                              selectedEl.align === 'right' ? 'border-[#D4AF37] text-[#F5D47A] bg-[#D4AF37]/10' : 'border-[#F8F5ED]/10 text-[#A6A09A]'
                            }`}
                          >
                            <AlignRight className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                          <button
                            onClick={() =>
                              updateElement(selectedEl.id, {
                                fontWeight: selectedEl.fontWeight === '700' ? '400' : '700',
                              })
                            }
                            className={`py-2 rounded-lg border text-xs font-bold cursor-pointer ${
                              selectedEl.fontWeight === '700' ? 'border-[#D4AF37] text-[#F5D47A] bg-[#D4AF37]/10' : 'border-[#F8F5ED]/10 text-[#A6A09A]'
                            }`}
                          >
                            Bold
                          </button>
                          <button
                            onClick={() => updateElement(selectedEl.id, { italic: !selectedEl.italic })}
                            className={`py-2 rounded-lg border text-xs italic cursor-pointer ${
                              selectedEl.italic ? 'border-[#D4AF37] text-[#F5D47A] bg-[#D4AF37]/10' : 'border-[#F8F5ED]/10 text-[#A6A09A]'
                            }`}
                          >
                            Italic
                          </button>
                          <button
                            onClick={() => updateElement(selectedEl.id, { uppercase: !selectedEl.uppercase })}
                            className={`py-2 rounded-lg border text-xs cursor-pointer ${
                              selectedEl.uppercase ? 'border-[#D4AF37] text-[#F5D47A] bg-[#D4AF37]/10' : 'border-[#F8F5ED]/10 text-[#A6A09A]'
                            }`}
                          >
                            Caps
                          </button>
                        </div>
                      </>
                    )}

                    {/* Color Picker */}
                    <div>
                      <label className="block text-[11px] text-[#A6A09A] mb-2">Color</label>
                      <div className="flex flex-wrap items-center gap-2">
                        {COLOR_SWATCHES.map((hex) => (
                          <button
                            key={hex}
                            onClick={() => updateElement(selectedEl.id, { color: hex })}
                            className={`w-6 h-6 rounded-full border cursor-pointer transition-transform ${
                              selectedEl.color.toLowerCase() === hex.toLowerCase()
                                ? 'border-[#F5D47A] scale-110 ring-2 ring-[#D4AF37]/40'
                                : 'border-[#F8F5ED]/25'
                            }`}
                            style={{ backgroundColor: hex }}
                            title={hex}
                          />
                        ))}
                        <input
                          type="color"
                          value={selectedEl.color}
                          onChange={(e) => updateElement(selectedEl.id, { color: e.target.value })}
                          className="w-7 h-7 rounded bg-transparent border-0 cursor-pointer"
                          title="Custom color"
                        />
                      </div>
                    </div>

                    {/* Numeric Position */}
                    <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[#F8F5ED]/8">
                      {[
                        { key: 'x', label: 'X (%)' },
                        { key: 'y', label: 'Y (%)' },
                        { key: 'width', label: 'Width (%)' },
                        { key: 'height', label: 'Height (%)' },
                      ].map((f) => (
                        <label key={f.key} className="text-[11px] text-[#A6A09A]">
                          {f.label}
                          <input
                            type="number"
                            step={0.5}
                            value={selectedEl[f.key as 'x' | 'y' | 'width' | 'height']}
                            onChange={(e) =>
                              updateElement(selectedEl.id, {
                                [f.key]: Number(e.target.value),
                              } as Partial<CertificateElement>)
                            }
                            className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#151412] border border-[#F8F5ED]/10 text-xs font-mono text-[#F8F5ED] tabular-nums"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {inspectorTab === 'properties' && (
              <div className="space-y-5">
                <div>
                  <label className="block text-[11px] text-[#A6A09A] mb-1.5">Category</label>
                  <input
                    type="text"
                    value={template.category}
                    onChange={(e) => setTemplate((prev) => ({ ...prev, category: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg bg-[#151412] border border-[#F8F5ED]/10 focus:border-[#D4AF37] focus:outline-none text-xs text-[#F8F5ED]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-[#A6A09A] mb-1.5">Description</label>
                  <textarea
                    rows={2}
                    value={template.description || ''}
                    onChange={(e) => setTemplate((prev) => ({ ...prev, description: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg bg-[#151412] border border-[#F8F5ED]/10 focus:border-[#D4AF37] focus:outline-none text-xs text-[#F8F5ED]"
                    placeholder="Optional note for reviewers..."
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-[#A6A09A] mb-2">Orientation</label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['landscape', 'portrait'] as const).map((o) => (
                      <button
                        key={o}
                        onClick={() => setTemplate((prev) => ({ ...prev, orientation: o }))}
                        className={`py-2 rounded-lg border text-xs font-medium capitalize cursor-pointer ${
                          template.orientation === o
                            ? 'border-[#D4AF37] text-[#F5D47A] bg-[#D4AF37]/10'
                            : 'border-[#F8F5ED]/10 text-[#A6A09A]'
                        }`}
                      >
                        {o}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-[#A6A09A] mb-2">Luxury Theme</label>
                  <div className="grid grid-cols-2 gap-2">
                    {(Object.keys(THEME_PALETTES) as CertificateTheme[]).map((key) => {
                      const p = THEME_PALETTES[key];
                      return (
                        <button
                          key={key}
                          onClick={() => applyTheme(key)}
                          className={`p-2.5 rounded-lg border text-left cursor-pointer transition-colors ${
                            template.theme === key ? 'border-[#D4AF37] bg-[#D4AF37]/10' : 'border-[#F8F5ED]/10 hover:border-[#D4AF37]/40'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 mb-1">
                            <span className="w-3 h-3 rounded-full border border-white/20" style={{ backgroundColor: p.bg }} />
                            <span className="w-3 h-3 rounded-full" style={{ backgroundColor: p.accent }} />
                          </div>
                          <span className="text-[11px] text-[#F8F5ED] block">{p.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-[#A6A09A] mb-2">Border Style</label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['ribbon', 'ornate', 'double-line', 'minimal'] as BorderStyle[]).map((b) => (
                      <button
                        key={b}
                        onClick={() => setTemplate((prev) => ({ ...prev, borderStyle: b }))}
                        className={`py-2 rounded-lg border text-xs capitalize cursor-pointer ${
                          template.borderStyle === b
                            ? 'border-[#D4AF37] text-[#F5D47A] bg-[#D4AF37]/10'
                            : 'border-[#F8F5ED]/10 text-[#A6A09A]'
                        }`}
                      >
                        {b.replace('-', ' ')}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-[#A6A09A] mb-2">Custom Background</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={template.backgroundColor}
                      onChange={(e) => setTemplate((prev) => ({ ...prev, backgroundColor: e.target.value }))}
                      className="w-9 h-8 rounded bg-transparent cursor-pointer"
                    />
                    <span className="font-mono text-xs text-[#CFC8BC]">{template.backgroundColor}</span>
                  </div>
                </div>

                <div className="pt-3 border-t border-[#F8F5ED]/8">
                  <label className="block text-[11px] text-[#A6A09A] mb-2">Load Starter Layout</label>
                  <div className="space-y-1.5">
                    {STARTER_PRESETS.map((p, idx) => (
                      <button
                        key={p.presetKey}
                        onClick={() => applyPreset(idx)}
                        className="w-full text-left px-3 py-2 rounded-lg bg-[#151412] border border-[#F8F5ED]/8 hover:border-[#D4AF37]/50 text-xs text-[#F8F5ED] cursor-pointer transition-colors"
                      >
                        {p.title}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {inspectorTab === 'layers' && (
              <div className="space-y-1.5">
                {[...template.elements].reverse().map((el) => (
                  <div
                    key={el.id}
                    onClick={() => setSelectedId(el.id)}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border cursor-pointer text-xs ${
                      el.id === selectedId
                        ? 'border-[#D4AF37] bg-[#D4AF37]/10 text-[#F5D47A]'
                        : 'border-[#F8F5ED]/8 bg-[#151412] text-[#CFC8BC] hover:border-[#D4AF37]/30'
                    }`}
                  >
                    <span className="truncate">{el.label}</span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          moveLayer(el.id, 'up');
                        }}
                        className="p-1 hover:text-[#F5D47A] cursor-pointer"
                        title="Bring forward"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          moveLayer(el.id, 'down');
                        }}
                        className="p-1 hover:text-[#F5D47A] cursor-pointer"
                        title="Send back"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          removeElement(el.id);
                        }}
                        className="p-1 hover:text-rose-400 cursor-pointer"
                        title="Remove"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
