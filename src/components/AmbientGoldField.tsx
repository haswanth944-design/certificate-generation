import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

function createSoftParticleTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  g.addColorStop(0, 'rgba(245, 212, 122, 0.95)');
  g.addColorStop(0.35, 'rgba(212, 175, 55, 0.45)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Lightweight, low-GPU ambient Three.js background with drifting gold dust
 * and delicate rotating geometric gold rings for the authenticated workspace.
 */
export function AmbientGoldField() {
  const mountRef = useRef<HTMLDivElement>(null);
  const [disabled, setDisabled] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setDisabled(true);
      return;
    }

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'low-power',
      });
    } catch {
      setDisabled(true);
      return;
    }

    const w = Math.max(window.innerWidth, 320);
    const h = Math.max(window.innerHeight, 320);
    const isMobile = w < 768;

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(w, h);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 60);
    camera.position.z = 16;

    // Subtle floating gold dust particles (reduced count on mobile)
    const count = isMobile ? 65 : 130;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 32;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 20;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 14 - 4;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const pTex = createSoftParticleTex();
    const pMat = new THREE.PointsMaterial({
      size: 0.24,
      map: pTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.5,
    });
    const points = new THREE.Points(pGeo, pMat);
    scene.add(points);

    // Architectural hairline golden orbital rings drifting in deep background
    const ringMat1 = new THREE.MeshBasicMaterial({
      color: 0xd4af37,
      transparent: true,
      opacity: 0.08,
      depthWrite: false,
    });
    const ringMat2 = new THREE.MeshBasicMaterial({
      color: 0xf5d47a,
      transparent: true,
      opacity: 0.055,
      depthWrite: false,
    });
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(9.5, 0.025, 8, 128), ringMat1);
    ring1.position.set(8.5, 4.5, -9);
    ring1.rotation.set(0.7, 0.4, 0.2);

    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(12.2, 0.02, 8, 128), ringMat2);
    ring2.position.set(-9, -4.5, -12);
    ring2.rotation.set(-0.5, 0.6, 0.35);

    scene.add(ring1, ring2);

    const onResize = () => {
      const nw = Math.max(window.innerWidth, 320);
      const nh = Math.max(window.innerHeight, 320);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    window.addEventListener('resize', onResize);

    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync?.(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.ALREADY_SIGNALED;
        if (state === gl.UNSIGNALED) frameId = window.setTimeout(poll, 8);
        else {
          if (sync) gl.deleteSync?.(sync);
          frameId = window.setTimeout(cb, 110);
        }
      };
      frameId = window.setTimeout(poll, 8);
    }

    const tick = () => {
      if (disposed) return;
      const t = clock.getElapsedTime();
      points.rotation.y = t * 0.018;
      points.position.y = Math.sin(t * 0.14) * 0.45;
      ring1.rotation.z = t * 0.04;
      ring1.rotation.x = 0.7 + Math.sin(t * 0.12) * 0.08;
      ring2.rotation.z = -t * 0.03;
      ring2.rotation.y = 0.6 + Math.cos(t * 0.1) * 0.08;

      renderer.render(scene, camera);
      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      pGeo.dispose();
      pTex.dispose();
      pMat.dispose();
      ring1.geometry.dispose();
      ring2.geometry.dispose();
      ringMat1.dispose();
      ringMat2.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, []);

  if (disabled) return null;

  return (
    <div
      ref={mountRef}
      className="fixed inset-0 z-0 pointer-events-none opacity-90"
      aria-hidden="true"
    />
  );
}
