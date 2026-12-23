import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export interface MonthlyMetric {
  month: string;
  issued: number;
}

interface AnalyticsBarChart3DProps {
  data: MonthlyMetric[];
  className?: string;
}

interface TooltipInfo {
  month: string;
  issued: number;
  share: string;
  x: number;
  y: number;
}

/**
 * Luminous 3D golden column chart with sweeping trend arrow and Raycaster hover tooltips,
 * directly inspired by the obsidian-and-gold 3D analytics plinth aesthetic.
 */
export function AnalyticsBarChart3D({ data, className = '' }: AnalyticsBarChart3DProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<TooltipInfo | null>(null);
  const [fallback, setFallback] = useState(false);

  const total = useMemo(() => data.reduce((sum, d) => sum + d.issued, 0), [data]);
  const maxVal = useMemo(() => Math.max(1, ...data.map((d) => d.issued)), [data]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setFallback(true);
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
        powerPreference: 'high-performance',
      });
    } catch {
      setFallback(true);
      return;
    }

    const width = Math.max(container.clientWidth, 300);
    const height = Math.max(container.clientHeight, 240);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 50);
    camera.position.set(0, 3.0, 9.8);
    camera.lookAt(0, 1.05, 0);

    const chartGroup = new THREE.Group();
    scene.add(chartGroup);

    // 1. Beveled obsidian plinth with glowing gold perimeter rim (matches image_5a9f5c4e.png!)
    const plinthShape = new THREE.Shape();
    const pw = 3.8;
    const pd = 1.35;
    const pr = 0.28;
    plinthShape.moveTo(-pw + pr, -pd);
    plinthShape.lineTo(pw - pr, -pd);
    plinthShape.quadraticCurveTo(pw, -pd, pw, -pd + pr);
    plinthShape.lineTo(pw, pd - pr);
    plinthShape.quadraticCurveTo(pw, pd, pw - pr, pd);
    plinthShape.lineTo(-pw + pr, pd);
    plinthShape.quadraticCurveTo(-pw, pd, -pw, pd - pr);
    plinthShape.lineTo(-pw, -pd + pr);
    plinthShape.quadraticCurveTo(-pw, -pd, -pw + pr, -pd);

    const plinthGeo = new THREE.ExtrudeGeometry(plinthShape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.06,
      bevelSegments: 4,
    });
    plinthGeo.rotateX(Math.PI / 2);

    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x12110f,
      metalness: 0.42,
      roughness: 0.28,
    });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.y = -0.05;
    chartGroup.add(plinth);

    // Glowing gold border rim around the plinth
    const rimPts = plinthShape.getPoints(48).map((p) => new THREE.Vector3(p.x, -0.03, p.y));
    const rimCurve = new THREE.CatmullRomCurve3(rimPts, true);
    const rimMat = new THREE.MeshPhysicalMaterial({
      color: 0xf5d47a,
      emissive: 0xd4af37,
      emissiveIntensity: 0.9,
      metalness: 0.92,
      roughness: 0.14,
    });
    const rimMesh = new THREE.Mesh(new THREE.TubeGeometry(rimCurve, 128, 0.032, 8, true), rimMat);
    chartGroup.add(rimMesh);

    // Backdrop translucent dark glass panel
    const backPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(7.2, 3.3),
      new THREE.MeshStandardMaterial({
        color: 0x0d0c0a,
        metalness: 0.25,
        roughness: 0.4,
        transparent: true,
        opacity: 0.72,
      })
    );
    backPanel.position.set(0, 1.62, -0.92);
    chartGroup.add(backPanel);

    const gridLines = new THREE.LineSegments(
      (() => {
        const pts: number[] = [];
        for (let i = 1; i <= 4; i++) {
          const gy = i * 0.68;
          pts.push(-3.3, gy, -0.89, 3.3, gy, -0.89);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        return g;
      })(),
      new THREE.LineBasicMaterial({ color: 0xd4af37, transparent: true, opacity: 0.15 })
    );
    chartGroup.add(gridLines);

    // 2. Luminous Gold Columns scaled from real Firestore monthly data
    const bars: Array<{
      mesh: THREE.Mesh;
      cap: THREE.Mesh;
      targetH: number;
      curH: number;
      mat: THREE.MeshPhysicalMaterial;
      datum: MonthlyMetric;
      baseX: number;
    }> = [];

    const barCount = Math.max(1, data.length);
    const spacing = 6.0 / barCount;
    const barW = Math.min(0.68, spacing * 0.58);
    const barD = 0.56;
    const maxColH = 2.65;
    const arrowControlPts: THREE.Vector3[] = [];

    data.forEach((d, idx) => {
      const bx = -((barCount - 1) * spacing) / 2 + idx * spacing;
      const ratio = total > 0 ? d.issued / maxVal : 0;
      const targetH = total > 0 ? Math.max(0.14, ratio * maxColH) : 0.1;

      const mat = new THREE.MeshPhysicalMaterial({
        color: 0xf5d47a,
        metalness: 0.78,
        roughness: 0.22,
        emissive: total > 0 ? 0xc48b20 : 0x453411,
        emissiveIntensity: total > 0 ? 0.55 + ratio * 0.55 : 0.2,
        clearcoat: 0.55,
      });

      const barGeo = new THREE.BoxGeometry(barW, 1, barD);
      const mesh = new THREE.Mesh(barGeo, mat);
      mesh.position.set(bx, 0.05, 0);
      mesh.scale.y = 0.05;
      mesh.userData = { barIndex: idx };
      chartGroup.add(mesh);

      const capMat = new THREE.MeshBasicMaterial({
        color: 0xfff0c2,
        transparent: true,
        opacity: total > 0 ? 0.92 : 0.35,
      });
      const cap = new THREE.Mesh(new THREE.BoxGeometry(barW * 0.96, 0.045, barD * 0.96), capMat);
      cap.position.set(bx, 0.09, 0);
      chartGroup.add(cap);

      bars.push({ mesh, cap, targetH, curH: 0.05, mat, datum: d, baseX: bx });
      arrowControlPts.push(new THREE.Vector3(bx, targetH + 0.32, 0.28));
    });

    // 3. Sweeping Luminous Golden Trend Arrow (only when real data exists)
    let arrowMesh: THREE.Mesh | null = null;
    let arrowHead: THREE.Mesh | null = null;
    if (total > 0 && arrowControlPts.length >= 2) {
      const aCurve = new THREE.CatmullRomCurve3(arrowControlPts);
      const arrowMat = new THREE.MeshPhysicalMaterial({
        color: 0xfff3c4,
        emissive: 0xf5b942,
        emissiveIntensity: 1.4,
        roughness: 0.1,
      });
      arrowMesh = new THREE.Mesh(new THREE.TubeGeometry(aCurve, 96, 0.036, 10, false), arrowMat);
      chartGroup.add(arrowMesh);

      const endPt = aCurve.getPoint(1);
      const tangent = aCurve.getTangent(1).normalize();
      arrowHead = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.26, 16), arrowMat);
      arrowHead.position.copy(endPt);
      arrowHead.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
      chartGroup.add(arrowHead);
    }

    // Studio Lighting
    scene.add(new THREE.HemisphereLight(0xfff1cc, 0x11131a, 0.9));
    const key = new THREE.DirectionalLight(0xffe19e, 2.5);
    key.position.set(3, 6, 6);
    scene.add(key);
    const warmPoint = new THREE.PointLight(0xf5c85b, 8.0, 12, 2);
    warmPoint.position.set(0, 2.2, 2.6);
    scene.add(warmPoint);

    // Raycasting for interactive bar hover tooltips
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    let hoveredIdx = -1;
    let targetRotY = -0.14;
    let lastCast = 0;

    const onPointerMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = (e.clientY - rect.top) / rect.height;
      targetRotY = (nx - 0.5) * 0.28;

      const now = performance.now();
      if (now - lastCast < 30) return;
      lastCast = now;

      mouse.x = nx * 2 - 1;
      mouse.y = -(ny * 2 - 1);
      raycaster.setFromCamera(mouse, camera);
      const hits = raycaster.intersectObjects(bars.map((b) => b.mesh), false);
      if (hits.length > 0) {
        const idx = hits[0].object.userData.barIndex as number;
        hoveredIdx = idx;
        const bar = bars[idx];
        renderer.domElement.style.cursor = 'pointer';
        setHovered({
          month: bar.datum.month,
          issued: bar.datum.issued,
          share: total > 0 ? `${Math.round((bar.datum.issued / total) * 100)}%` : '0%',
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
        });
      } else {
        hoveredIdx = -1;
        renderer.domElement.style.cursor = 'default';
        setHovered(null);
      }
    };

    const onPointerLeave = () => {
      hoveredIdx = -1;
      setHovered(null);
      targetRotY = -0.12;
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);

    const onResize = () => {
      if (!container) return;
      const nw = Math.max(container.clientWidth, 260);
      const nh = Math.max(container.clientHeight, 220);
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
          frameId = window.setTimeout(cb, 85);
        }
      };
      frameId = window.setTimeout(poll, 8);
    }

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);

      chartGroup.rotation.y = THREE.MathUtils.damp(chartGroup.rotation.y, targetRotY, 4.0, dt);

      bars.forEach((b, idx) => {
        const isHov = idx === hoveredIdx;
        b.curH = THREE.MathUtils.damp(b.curH, b.targetH * (isHov ? 1.07 : 1.0), 5.0, dt);
        b.mesh.scale.y = b.curH;
        b.mesh.position.y = b.curH / 2 + 0.02;
        b.cap.position.y = b.curH + 0.04;
        const targetEmissive = isHov ? 1.35 : total > 0 ? 0.55 + (b.datum.issued / maxVal) * 0.55 : 0.2;
        b.mat.emissiveIntensity = THREE.MathUtils.damp(b.mat.emissiveIntensity, targetEmissive, 8, dt);
      });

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
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      envTex.dispose();
      plinthGeo.dispose();
      plinthMat.dispose();
      rimMat.dispose();
      bars.forEach((b) => {
        b.mesh.geometry.dispose();
        b.mat.dispose();
      });
      if (arrowMesh) arrowMesh.geometry.dispose();
      if (arrowHead) arrowHead.geometry.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, [data, maxVal, total]);

  if (fallback) {
    return (
      <div className={`flex items-end justify-between gap-3 h-[240px] px-4 pb-6 pt-4 ${className}`}>
        {data.map((d) => {
          const hPct = total > 0 ? Math.max(8, Math.round((d.issued / maxVal) * 100)) : 8;
          return (
            <div key={d.month} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
              <div
                className="w-full rounded-t-md bg-gradient-to-t from-[#8C6820] to-[#F5D47A]"
                style={{ height: `${hPct}%` }}
                title={`${d.month}: ${d.issued}`}
              />
              <span className="text-[11px] text-[#A6A09A]">{d.month}</span>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className={`relative w-full h-[260px] ${className}`}>
      <div ref={mountRef} className="w-full h-full" />

      {/* Month Axis Labels */}
      <div className="pointer-events-none absolute bottom-1.5 left-8 right-8 flex justify-between text-[11px] text-[#A6A09A] font-medium">
        {data.map((d) => (
          <span key={d.month} className="text-center">
            {d.month}
          </span>
        ))}
      </div>

      {/* Empty real-data hint (no fake numbers!) */}
      {total === 0 && (
        <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full bg-[#14120F]/90 border border-[#D4AF37]/30 text-[11px] text-[#F5D47A] whitespace-nowrap">
          Issue certificates to illuminate live monthly columns
        </div>
      )}

      {/* Interactive Raycaster Hover Tooltip */}
      {hovered && (
        <div
          className="pointer-events-none absolute z-20 px-3.5 py-2 rounded-xl bg-[#11100E]/95 border border-[#D4AF37]/55 shadow-2xl text-xs whitespace-nowrap"
          style={{
            left: Math.min(Math.max(hovered.x + 12, 8), 320),
            top: Math.max(hovered.y - 54, 8),
          }}
        >
          <p className="font-semibold text-[#F5D47A]">{hovered.month}</p>
          <p className="text-[#F8F5ED] font-mono tabular-nums mt-0.5">
            {hovered.issued.toLocaleString()} issued · {hovered.share}
          </p>
        </div>
      )}
    </div>
  );
}
