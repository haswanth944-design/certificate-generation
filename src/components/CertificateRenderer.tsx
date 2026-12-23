import { useEffect, useRef } from 'react';
import type { CertificateTemplate } from '../types.ts';
import { renderCertificateToCanvas } from '../lib/pdfGenerator.ts';
import { getCanvasDimensions, SAMPLE_VALUES } from '../lib/templates.ts';

interface CertificateRendererProps {
  template: CertificateTemplate;
  values?: Record<string, string>;
  scale?: number;
  className?: string;
}

/**
 * Renders a pixel-accurate certificate preview via the shared Canvas2D engine
 * so thumbnails, bulk previews, verification cards, and exported PDFs match identically.
 */
export function CertificateRenderer({
  template,
  values = SAMPLE_VALUES,
  scale = 1,
  className = '',
}: CertificateRendererProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const dims = getCanvasDimensions(template.orientation);

  useEffect(() => {
    let active = true;
    renderCertificateToCanvas(template, values, scale)
      .then((canvas) => {
        if (!active || !containerRef.current) return;
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        canvas.style.display = 'block';
        canvas.style.borderRadius = 'inherit';
        containerRef.current.innerHTML = '';
        containerRef.current.appendChild(canvas);
      })
      .catch((err) => {
        console.warn('Preview render failed:', err);
      });
    return () => {
      active = false;
    };
  }, [template, values, scale]);

  return (
    <div
      ref={containerRef}
      className={`w-full overflow-hidden bg-[#14120E] ${className}`}
      style={{ aspectRatio: `${dims.width} / ${dims.height}` }}
      aria-label={`${template.title} certificate preview`}
    />
  );
}
