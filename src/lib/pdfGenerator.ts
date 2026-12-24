import QRCode from 'qrcode';
import { PDFDocument } from 'pdf-lib';
import JSZip from 'jszip';
import type { CertificateTemplate } from '../types.ts';
import { getCanvasDimensions, interpolateText, THEME_PALETTES } from './templates.ts';

const VERIFY_BASE_URL_KEY = 'certiforge_verify_base_url';
const DEFAULT_PUBLIC_VERIFY_URL = 'https://certificate-generation-team4.vercel.app';

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

export function getDefaultVerifyBaseUrl(): string {
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_APP_URL
      ? normalizeBaseUrl(String(import.meta.env.VITE_APP_URL))
      : '';
  if (envUrl) return envUrl;
  return DEFAULT_PUBLIC_VERIFY_URL;
}

export function getSavedVerifyBaseUrl(): string {
  if (typeof window !== 'undefined') {
    try {
      const saved = normalizeBaseUrl(window.localStorage.getItem(VERIFY_BASE_URL_KEY) || '');
      if (saved && !/localhost|127\.0\.0\.1|ais-dev-|ais-pre-/i.test(saved)) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
  }
  return getDefaultVerifyBaseUrl();
}

export function saveVerifyBaseUrl(raw: string): string {
  const normalized = normalizeBaseUrl(raw);
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        window.localStorage.setItem(VERIFY_BASE_URL_KEY, normalized);
      } else {
        window.localStorage.removeItem(VERIFY_BASE_URL_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }
  return normalized;
}

export function buildVerifyUrl(certificateId: string, overrideBaseUrl?: string): string {
  const base =
    (overrideBaseUrl ? normalizeBaseUrl(overrideBaseUrl) : '') ||
    getSavedVerifyBaseUrl() ||
    DEFAULT_PUBLIC_VERIFY_URL;
  return `${base}/verify/${encodeURIComponent(certificateId)}`;
}

export async function generateQrDataUrl(text: string, darkColor = '#1C1710', lightColor = '#FFFFFF'): Promise<string> {
  return QRCode.toDataURL(text, {
    width: 320,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: { dark: darkColor, light: lightColor },
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function drawCornerRibbons(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  accent: string,
  darkTheme: boolean
) {
  ctx.save();

  // Top-left sweeping luxury black & gold diagonal ribbon
  const tlGrad = ctx.createLinearGradient(0, 0, w * 0.24, h * 0.28);
  tlGrad.addColorStop(0, '#0C0B09');
  tlGrad.addColorStop(1, '#1E1A13');
  ctx.fillStyle = tlGrad;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w * 0.22, 0);
  ctx.lineTo(0, h * 0.28);
  ctx.closePath();
  ctx.fill();

  const goldGrad = ctx.createLinearGradient(0, 0, w * 0.26, h * 0.32);
  goldGrad.addColorStop(0, '#F5D47A');
  goldGrad.addColorStop(0.5, accent);
  goldGrad.addColorStop(1, '#8C6820');
  ctx.fillStyle = goldGrad;
  ctx.beginPath();
  ctx.moveTo(w * 0.145, 0);
  ctx.lineTo(w * 0.18, 0);
  ctx.lineTo(0, h * 0.23);
  ctx.lineTo(0, h * 0.185);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(w * 0.195, 0);
  ctx.lineTo(w * 0.21, 0);
  ctx.lineTo(0, h * 0.27);
  ctx.lineTo(0, h * 0.25);
  ctx.closePath();
  ctx.fill();

  // Bottom-right matching obsidian & gold diagonal ribbon
  ctx.fillStyle = tlGrad;
  ctx.beginPath();
  ctx.moveTo(w, h);
  ctx.lineTo(w * 0.78, h);
  ctx.lineTo(w, h * 0.72);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = goldGrad;
  ctx.beginPath();
  ctx.moveTo(w * 0.855, h);
  ctx.lineTo(w * 0.82, h);
  ctx.lineTo(w, h * 0.77);
  ctx.lineTo(w, h * 0.815);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(w * 0.805, h);
  ctx.lineTo(w * 0.79, h);
  ctx.lineTo(w, h * 0.73);
  ctx.lineTo(w, h * 0.75);
  ctx.closePath();
  ctx.fill();

  // Inner subtle hairline border
  ctx.strokeStyle = darkTheme ? 'rgba(212, 175, 55, 0.55)' : 'rgba(184, 137, 36, 0.6)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  ctx.strokeStyle = darkTheme ? 'rgba(245, 212, 122, 0.3)' : 'rgba(140, 104, 32, 0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(34, 34, w - 68, h - 68);

  ctx.restore();
}

function drawOrnateBorder(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  accent: string
) {
  ctx.save();
  const goldGrad = ctx.createLinearGradient(0, 0, w, h);
  goldGrad.addColorStop(0, '#F5D47A');
  goldGrad.addColorStop(0.35, accent);
  goldGrad.addColorStop(0.65, '#8C6820');
  goldGrad.addColorStop(1, '#F5D47A');

  // Outer frame
  ctx.strokeStyle = goldGrad;
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  // Inner thin frame
  ctx.lineWidth = 1.5;
  ctx.strokeRect(36, 36, w - 72, h - 72);

  // Ornate corner brackets
  const corners: Array<[number, number, number, number]> = [
    [24, 24, 1, 1],
    [w - 24, 24, -1, 1],
    [24, h - 24, 1, -1],
    [w - 24, h - 24, -1, -1],
  ];
  for (const [cx, cy, dx, dy] of corners) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(dx, dy);
    ctx.strokeStyle = '#F5D47A';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, 68);
    ctx.lineTo(0, 0);
    ctx.lineTo(68, 0);
    ctx.stroke();

    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(14, 52);
    ctx.lineTo(14, 14);
    ctx.lineTo(52, 14);
    ctx.stroke();

    // Corner diamond flourish
    ctx.fillStyle = '#F5D47A';
    ctx.beginPath();
    ctx.moveTo(22, 14);
    ctx.lineTo(29, 22);
    ctx.lineTo(22, 30);
    ctx.lineTo(15, 22);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawCrest(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: string
) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const s = Math.min(w, h) * 0.44;
  ctx.save();
  ctx.translate(cx, cy);

  const grad = ctx.createLinearGradient(-s, -s, s, s);
  grad.addColorStop(0, '#F5D47A');
  grad.addColorStop(0.5, accent);
  grad.addColorStop(1, '#8C6820');

  // Laurel arcs left & right
  ctx.strokeStyle = grad;
  ctx.lineWidth = Math.max(2, s * 0.06);
  ctx.beginPath();
  ctx.arc(0, s * 0.05, s * 0.92, Math.PI * 0.65, Math.PI * 1.28);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, s * 0.05, s * 0.92, -Math.PI * 0.28, Math.PI * 0.35);
  ctx.stroke();

  // Laurel leaves
  ctx.fillStyle = grad;
  for (let i = 0; i < 6; i++) {
    const angle = Math.PI * 0.72 + i * 0.26;
    const lx = Math.cos(angle) * s * 0.92;
    const ly = s * 0.05 + Math.sin(angle) * s * 0.92;
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(angle - Math.PI * 0.3);
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.14, s * 0.055, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const rx = -lx;
    ctx.save();
    ctx.translate(rx, ly);
    ctx.rotate(-(angle - Math.PI * 0.3));
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.14, s * 0.055, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Stylized trophy cup
  ctx.beginPath();
  ctx.moveTo(-s * 0.38, -s * 0.42);
  ctx.lineTo(s * 0.38, -s * 0.42);
  ctx.quadraticCurveTo(s * 0.32, s * 0.16, 0, s * 0.22);
  ctx.quadraticCurveTo(-s * 0.32, s * 0.16, -s * 0.38, -s * 0.42);
  ctx.closePath();
  ctx.fill();

  // Handles
  ctx.lineWidth = Math.max(2, s * 0.07);
  ctx.beginPath();
  ctx.arc(-s * 0.38, -s * 0.18, s * 0.18, Math.PI * 0.5, Math.PI * 1.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(s * 0.38, -s * 0.18, s * 0.18, -Math.PI * 0.5, Math.PI * 0.5);
  ctx.stroke();

  // Stem & plinth
  ctx.fillRect(-s * 0.07, s * 0.18, s * 0.14, s * 0.22);
  ctx.fillRect(-s * 0.28, s * 0.38, s * 0.56, s * 0.11);

  ctx.restore();
}

function drawGoldSeal(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: string,
  label: string
) {
  const cx = x + w / 2;
  const cy = y + h * 0.42;
  const r = Math.min(w, h) * 0.34;
  ctx.save();
  ctx.translate(cx, cy);

  // Ribbons
  const ribGrad = ctx.createLinearGradient(-r, 0, r, r * 1.8);
  ribGrad.addColorStop(0, '#8C6820');
  ribGrad.addColorStop(0.5, accent);
  ribGrad.addColorStop(1, '#F5D47A');
  ctx.fillStyle = ribGrad;
  ctx.beginPath();
  ctx.moveTo(-r * 0.45, r * 0.3);
  ctx.lineTo(-r * 0.12, r * 0.3);
  ctx.lineTo(-r * 0.28, r * 1.6);
  ctx.lineTo(-r * 0.48, r * 1.38);
  ctx.lineTo(-r * 0.68, r * 1.6);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(r * 0.12, r * 0.3);
  ctx.lineTo(r * 0.45, r * 0.3);
  ctx.lineTo(r * 0.68, r * 1.6);
  ctx.lineTo(r * 0.48, r * 1.38);
  ctx.lineTo(r * 0.28, r * 1.6);
  ctx.closePath();
  ctx.fill();

  // Scalloped outer edge
  const medalGrad = ctx.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.1, 0, 0, r * 1.1);
  medalGrad.addColorStop(0, '#F5D47A');
  medalGrad.addColorStop(0.55, accent);
  medalGrad.addColorStop(1, '#705116');
  ctx.fillStyle = medalGrad;
  ctx.beginPath();
  const teeth = 24;
  for (let i = 0; i <= teeth * 2; i++) {
    const a = (i / (teeth * 2)) * Math.PI * 2;
    const rad = i % 2 === 0 ? r * 1.06 : r * 0.94;
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // Inner embossed ring
  ctx.strokeStyle = 'rgba(255, 245, 210, 0.7)';
  ctx.lineWidth = Math.max(1.5, r * 0.055);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.74, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#3B2B0A';
  ctx.font = `700 ${Math.max(8, Math.round(r * 0.26))}px "Playfair Display", Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label.slice(0, 10), 0, 0);

  ctx.restore();
}

export async function renderCertificateToCanvas(
  template: CertificateTemplate,
  values: Record<string, string>,
  scale = 2
): Promise<HTMLCanvasElement> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font loading timeout
    }
  }

  const base = getCanvasDimensions(template.orientation);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(base.width * scale);
  canvas.height = Math.round(base.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas context');

  ctx.scale(scale, scale);
  const w = base.width;
  const h = base.height;
  const palette = THEME_PALETTES[template.theme] || THEME_PALETTES['ivory-gold'];

  // Background fill with subtle luxury vignette
  ctx.fillStyle = template.backgroundColor || palette.bg;
  ctx.fillRect(0, 0, w, h);

  const bgGlow = ctx.createRadialGradient(w * 0.5, h * 0.45, w * 0.05, w * 0.5, h * 0.5, w * 0.65);
  if (palette.dark) {
    bgGlow.addColorStop(0, 'rgba(212, 175, 55, 0.09)');
    bgGlow.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
  } else {
    bgGlow.addColorStop(0, 'rgba(255, 252, 244, 0.5)');
    bgGlow.addColorStop(1, 'rgba(184, 137, 36, 0.14)');
  }
  ctx.fillStyle = bgGlow;
  ctx.fillRect(0, 0, w, h);

  // Subtle decorative border
  if (template.borderStyle === 'ribbon') {
    drawCornerRibbons(ctx, w, h, template.accentColor || palette.accent, palette.dark);
  } else if (template.borderStyle === 'ornate') {
    drawOrnateBorder(ctx, w, h, template.accentColor || palette.accent);
  } else if (template.borderStyle === 'double-line') {
    ctx.strokeStyle = template.accentColor || palette.accent;
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 24, w - 48, h - 48);
    ctx.lineWidth = 1;
    ctx.strokeRect(36, 36, w - 72, h - 72);
  } else {
    ctx.strokeStyle = template.accentColor || palette.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(30, 30, w - 60, h - 60);
  }

  // Render elements
  for (const el of template.elements) {
    const x = (el.x / 100) * w;
    const y = (el.y / 100) * h;
    const ew = (el.width / 100) * w;
    const eh = (el.height / 100) * h;

    ctx.save();
    ctx.globalAlpha = el.opacity ?? 1;

    if (el.type === 'crest') {
      drawCrest(ctx, x, y, ew, eh, el.color || template.accentColor);
    } else if (el.type === 'seal') {
      drawGoldSeal(ctx, x, y, ew, eh, el.color || template.accentColor, el.content || 'CERTIFIED');
    } else if (el.type === 'qr') {
      const certId = interpolateText(el.content || '{{certificate_id}}', values);
      const url = buildVerifyUrl(certId.includes('{{') ? 'CF-2026-SAMPLE' : certId);
      const qrSize = Math.min(ew, eh);
      const qx = x + (ew - qrSize) / 2;
      const qy = y + (eh - qrSize) / 2;
      const qrData = await generateQrDataUrl(url, '#14110B', '#FFFFFF');
      const qrImg = await loadImage(qrData);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(qx - 4, qy - 4, qrSize + 8, qrSize + 8);
      ctx.strokeStyle = template.accentColor || '#B88924';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(qx - 4, qy - 4, qrSize + 8, qrSize + 8);
      ctx.drawImage(qrImg, qx, qy, qrSize, qrSize);
    } else if (el.type === 'image' && el.imageUrl) {
      try {
        const img = await loadImage(el.imageUrl);
        const ratio = Math.min(ew / img.width, eh / img.height);
        const dw = img.width * ratio;
        const dh = img.height * ratio;
        ctx.drawImage(img, x + (ew - dw) / 2, y + (eh - dh) / 2, dw, dh);
      } catch {
        // skip corrupted image
      }
    } else if (el.type === 'signature') {
      if (el.imageUrl) {
        try {
          const img = await loadImage(el.imageUrl);
          const ratio = Math.min(ew / img.width, (eh * 0.65) / img.height);
          const dw = img.width * ratio;
          const dh = img.height * ratio;
          ctx.drawImage(img, x + (ew - dw) / 2, y + eh * 0.62 - dh, dw, dh);
        } catch {
          // ignore
        }
      } else {
        // Clean calligraphic stroke line fallback for authorized signatory
        ctx.fillStyle = el.color;
        ctx.font = `400 ${el.fontSize || 28}px "Great Vibes", cursive`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText('A. Vance', x + ew / 2, y + eh * 0.68);
      }
      ctx.strokeStyle = palette.dark ? 'rgba(212, 175, 55, 0.55)' : 'rgba(28, 23, 16, 0.45)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(x + ew * 0.08, y + eh * 0.72);
      ctx.lineTo(x + ew * 0.92, y + eh * 0.72);
      ctx.stroke();

      ctx.fillStyle = palette.dark ? '#CFC8BC' : '#4F4432';
      ctx.font = `600 11px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(interpolateText(el.content || 'Authorized Signatory', values).toUpperCase(), x + ew / 2, y + eh * 0.78);
    } else if (el.type === 'text') {
      let text = interpolateText(el.content, values);
      if (el.uppercase) text = text.toUpperCase();
      const fontStack =
        el.fontFamily === 'Playfair Display'
          ? '"Playfair Display", Georgia, serif'
          : el.fontFamily === 'Great Vibes'
            ? '"Great Vibes", cursive'
            : el.fontFamily === 'JetBrains Mono'
              ? '"JetBrains Mono", monospace'
              : '"Plus Jakarta Sans", system-ui, sans-serif';

      ctx.font = `${el.italic ? 'italic ' : ''}${el.fontWeight || '400'} ${el.fontSize}px ${fontStack}`;
      ctx.fillStyle = el.color;
      ctx.textBaseline = 'middle';

      let tx = x + ew / 2;
      if (el.align === 'left') {
        ctx.textAlign = 'left';
        tx = x;
      } else if (el.align === 'right') {
        ctx.textAlign = 'right';
        tx = x + ew;
      } else {
        ctx.textAlign = 'center';
      }

      const drawTrackedText = (str: string, drawX: number, drawY: number) => {
        if (!el.letterSpacing || el.letterSpacing === 0) {
          ctx.fillText(str, drawX, drawY, ew);
          return;
        }
        const chars = Array.from(str);
        const totalWidth =
          chars.reduce((acc, ch) => acc + ctx.measureText(ch).width, 0) +
          el.letterSpacing * Math.max(0, chars.length - 1);
        let curX =
          el.align === 'left'
            ? drawX
            : el.align === 'right'
              ? drawX - totalWidth
              : drawX - totalWidth / 2;
        const prevAlign = ctx.textAlign;
        ctx.textAlign = 'left';
        for (const ch of chars) {
          ctx.fillText(ch, curX, drawY);
          curX += ctx.measureText(ch).width + el.letterSpacing;
        }
        ctx.textAlign = prevAlign;
      };

      const lines = text.split('\n');
      const lineHeight = el.fontSize * 1.24;
      const startY = y + eh / 2 - ((lines.length - 1) * lineHeight) / 2;
      lines.forEach((line, idx) => {
        drawTrackedText(line, tx, startY + idx * lineHeight);
      });
    }

    ctx.restore();
  }

  return canvas;
}

export async function generateCertificatePdfBytes(
  template: CertificateTemplate,
  values: Record<string, string>
): Promise<Uint8Array> {
  const canvas = await renderCertificateToCanvas(template, values, 2.0);
  const jpgDataUrl = canvas.toDataURL('image/jpeg', 0.88);

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`Certificate — ${values.student_name || 'Recipient'}`);
  pdfDoc.setAuthor(values.organization || 'CertiForge 3D');
  pdfDoc.setSubject(values.event_name || template.title);
  pdfDoc.setCreator('CertiForge 3D');
  pdfDoc.setKeywords(['certificate', values.certificate_id || '', template.title]);

  const jpgBytes = await fetch(jpgDataUrl).then((r) => r.arrayBuffer());
  const embedded = await pdfDoc.embedJpg(jpgBytes);

  // Exact A4 dimensions in PDF points
  const pageWidth = template.orientation === 'landscape' ? 841.89 : 595.28;
  const pageHeight = template.orientation === 'landscape' ? 595.28 : 841.89;
  const page = pdfDoc.addPage([pageWidth, pageHeight]);
  page.drawImage(embedded, {
    x: 0,
    y: 0,
    width: pageWidth,
    height: pageHeight,
  });

  return pdfDoc.save();
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function sanitizeFileName(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'certificate';
}

export async function generateBulkZip(
  template: CertificateTemplate,
  rows: Array<Record<string, string>>,
  onProgress?: (current: number, total: number, currentName: string) => void
): Promise<Blob> {
  const zip = new JSZip();
  const manifestLines: string[] = ['certificate_id,student_name,event_name,organization,issue_date,verify_url'];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const name = row.student_name || `Recipient_${i + 1}`;
    const certId = row.certificate_id || `CF-${i + 1}`;
    onProgress?.(i + 1, rows.length, name);

    const pdfBytes = await generateCertificatePdfBytes(template, row);
    const fileName = `${sanitizeFileName(name)}_${sanitizeFileName(certId)}.pdf`;
    zip.file(fileName, pdfBytes);

    const esc = (v: string) => `"${(v || '').replace(/"/g, '""')}"`;
    manifestLines.push(
      [
        esc(certId),
        esc(name),
        esc(row.event_name || ''),
        esc(row.organization || ''),
        esc(row.date || ''),
        esc(buildVerifyUrl(certId)),
      ].join(',')
    );
  }

  zip.file('manifest_verification_links.csv', manifestLines.join('\n'));
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

export function compressImageFile(file: File, maxDim = 360): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas context unavailable'));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const isPng = file.type === 'image/png' || file.type === 'image/webp';
        resolve(canvas.toDataURL(isPng ? 'image/png' : 'image/jpeg', isPng ? undefined : 0.78));
      };
      img.onerror = reject;
      img.src = String(reader.result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
