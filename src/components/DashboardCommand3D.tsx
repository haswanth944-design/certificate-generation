import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Award } from 'lucide-react';

interface DashboardCommand3DProps {
  totalCertificates: number;
  publishedCount: number;
  pendingCount: number;
  activeUsers: number;
  className?: string;
}

function createMiniCertTexture(maxAniso: number, total: number, published: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 362;
  const ctx = c.getContext('2d')!;

  const g = ctx.createRadialGradient(256, 181, 20, 256, 181, 300);
  g.addColorStop(0, '#1D1810');
  g.addColorStop(1, '#0A0907');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 362);

  ctx.strokeStyle = '#D4AF37';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, 476, 326);
  ctx.strokeStyle = 'rgba(245, 212, 122, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(28, 28, 456, 306);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#F5D47A';
  ctx.font = '700 36px "Playfair Display", Georgia, serif';
  ctx.fillText('CertiForge 3D', 256, 122);

  ctx.fillStyle = 'rgba(248, 245, 237, 0.72)';
  ctx.font = '500 13px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('CREDENTIAL COMMAND CORE', 256, 152);

  ctx.fillStyle = '#D4AF37';
  ctx.fillRect(176, 174, 160, 2);

  ctx.fillStyle = '#F8F5ED';
  ctx.font = '600 44px "JetBrains Mono", monospace';
  ctx.fillText(total.toLocaleString(), 256, 234);

  ctx.fillStyle = '#A6A09A';
  ctx.font = '500 13px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`${published} PUBLISHED TEMPLATES`, 256, 266);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, maxAniso);
  return tex;
}

function createDotTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255, 240, 190, 1)');
  g.addColorStop(0.35, 'rgba(212, 175, 55, 0.75)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function DashboardCommand3D({
  totalCertificates,
  publishedCount,
  pendingCount,
  className = '',
}: DashboardCommand3DProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [fallback, setFallback] = useState(false);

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

    const w = Math.max(container.clientWidth, 260);
    const h = Math.max(container.clientHeight, 220);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.22;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(36, w / h, 0.1, 60);
    camera.position.set(0.4, 2.25, 7.6);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.05;
    controls.enableZoom = false; // keep dashboard page scrolling fluid
    controls.enablePan = false;
    controls.minPolarAngle = Math.PI * 0.25;
    controls.maxPolarAngle = Math.PI * 0.58;
    controls.target.set(0, 0.25, 0);

    // Materials
    const goldMat = new THREE.MeshPhysicalMaterial({
      color: 0xd4af37,
      metalness: 0.96,
      roughness: 0.2,
      clearcoat: 0.4,
    });
    const brightGoldMat = new THREE.MeshPhysicalMaterial({
      color: 0xf5d47a,
      metalness: 0.95,
      roughness: 0.12,
      emissive: 0x6b4d12,
      emissiveIntensity: 0.55,
    });
    const obsidianMat = new THREE.MeshStandardMaterial({
      color: 0x11100e,
      metalness: 0.38,
      roughness: 0.35,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xf5d47a,
      metalness: 0.1,
      roughness: 0.15,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
    });

    const coreGroup = new THREE.Group();
    scene.add(coreGroup);

    // 1. Matte Obsidian Circular Base with Glowing Gold Rim
    const basePts = [
      new THREE.Vector2(0, -1.35),
      new THREE.Vector2(2.35, -1.35),
      new THREE.Vector2(2.25, -1.18),
      new THREE.Vector2(1.85, -1.08),
      new THREE.Vector2(1.85, -0.94),
      new THREE.Vector2(0, -0.94),
    ];
    const baseMesh = new THREE.Mesh(new THREE.LatheGeometry(basePts, 64), obsidianMat);
    coreGroup.add(baseMesh);

    const baseRing = new THREE.Mesh(new THREE.TorusGeometry(2.26, 0.028, 12, 96), brightGoldMat);
    baseRing.rotation.x = Math.PI / 2;
    baseRing.position.y = -1.17;
    coreGroup.add(baseRing);

    const innerBaseRing = new THREE.Mesh(new THREE.TorusGeometry(1.82, 0.02, 10, 80), goldMat);
    innerBaseRing.rotation.x = Math.PI / 2;
    innerBaseRing.position.y = -0.93;
    coreGroup.add(innerBaseRing);

    // 2. Architectural Translucent Wireframe Cube (inspired by image_33a95445.png)
    const cubeGeo = new THREE.BoxGeometry(1.65, 1.65, 1.65);
    const cubeGlass = new THREE.Mesh(cubeGeo, glassMat);
    cubeGlass.position.set(0, 0.25, 0);
    coreGroup.add(cubeGlass);

    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(cubeGeo),
      new THREE.LineBasicMaterial({ color: 0xf5d47a, transparent: true, opacity: 0.45 })
    );
    edges.position.copy(cubeGlass.position);
    coreGroup.add(edges);

    // 3. Floating 3D Certificate Stack inside/hovering with the core
    const certStack = new THREE.Group();
    certStack.position.set(0, 0.3, 0.15);
    const stackCount = Math.min(5, Math.max(2, publishedCount + 1));
    const faceTex = createMiniCertTexture(
      renderer.capabilities.getMaxAnisotropy(),
      totalCertificates,
      publishedCount
    );
    const faceMat = new THREE.MeshStandardMaterial({
      map: faceTex,
      roughness: 0.32,
      metalness: 0.22,
    });

    for (let i = 0; i < stackCount; i++) {
      const layer = new THREE.Group();
      const slab = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.84, 0.045), obsidianMat);
      const rim = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(2.64, 1.88, 0.05)),
        new THREE.LineBasicMaterial({
          color: i === stackCount - 1 ? 0xf5d47a : 0xd4af37,
          transparent: true,
          opacity: i === stackCount - 1 ? 0.95 : 0.35,
        })
      );
      layer.add(slab, rim);

      if (i === stackCount - 1) {
        const front = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.74), faceMat);
        front.position.z = 0.026;
        layer.add(front);
        const back = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.74), faceMat);
        back.position.z = -0.026;
        back.rotation.y = Math.PI;
        layer.add(back);

        // Mini embossed seal
        const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.05, 24), brightGoldMat);
        seal.rotation.x = Math.PI / 2;
        seal.position.set(0.88, -0.52, 0.04);
        layer.add(seal);
      }

      const depthOffset = (i - (stackCount - 1)) * 0.22;
      layer.position.set(-depthOffset * 0.25, depthOffset * 0.12, depthOffset);
      certStack.add(layer);
    }
    coreGroup.add(certStack);

    // 4. Gyroscopic Approval Status Rings
    const ringPublished = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.022, 12, 96), brightGoldMat);
    ringPublished.rotation.set(Math.PI * 0.35, Math.PI * 0.12, 0);
    ringPublished.position.y = 0.25;

    const ringPending = new THREE.Mesh(
      new THREE.TorusGeometry(2.52, 0.016, 12, 96, pendingCount > 0 ? Math.PI * 1.45 : Math.PI * 0.8),
      goldMat
    );
    ringPending.rotation.set(-Math.PI * 0.22, Math.PI * 0.3, 0.2);
    ringPending.position.y = 0.25;
    coreGroup.add(ringPublished, ringPending);

    // 5. Flowing Golden Stream Ribbon (inspired by image_33a95445.png)
    const streamCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-4.2, -0.65, -0.8),
      new THREE.Vector3(-2.1, -0.15, 1.3),
      new THREE.Vector3(0.1, 0.45, -1.6),
      new THREE.Vector3(2.2, 0.9, 1.1),
      new THREE.Vector3(4.2, 0.3, -0.5),
    ]);
    const streamTube = new THREE.Mesh(
      new THREE.TubeGeometry(streamCurve, 96, 0.02, 8, false),
      brightGoldMat
    );
    coreGroup.add(streamTube);

    // 6. Floating Champagne Dust Particles
    const ptCount = window.innerWidth < 768 ? 70 : 140;
    const ptPos = new Float32Array(ptCount * 3);
    for (let i = 0; i < ptCount; i++) {
      ptPos[i * 3] = (Math.random() - 0.5) * 9.5;
      ptPos[i * 3 + 1] = (Math.random() - 0.4) * 5.2;
      ptPos[i * 3 + 2] = (Math.random() - 0.5) * 5.2;
    }
    const ptGeo = new THREE.BufferGeometry();
    ptGeo.setAttribute('position', new THREE.BufferAttribute(ptPos, 3));
    const dotTex = createDotTexture();
    const ptMat = new THREE.PointsMaterial({
      size: 0.16,
      map: dotTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.8,
    });
    const dust = new THREE.Points(ptGeo, ptMat);
    scene.add(dust);

    // Studio Lights
    scene.add(new THREE.HemisphereLight(0xfff1cc, 0x161926, 1.0));
    const key = new THREE.DirectionalLight(0xffe1a0, 2.8);
    key.position.set(4, 6, 5);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xd4af37, 2.2);
    rim.position.set(-5, 2, -4);
    scene.add(rim);
    const coreGlow = new THREE.PointLight(0xf5d47a, 6.5, 9, 2);
    coreGlow.position.set(0, 0.4, 2.1);
    scene.add(coreGlow);

    const onResize = () => {
      if (!container) return;
      const nw = Math.max(container.clientWidth, 240);
      const nh = Math.max(container.clientHeight, 200);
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
      const t = clock.getElapsedTime();

      certStack.position.y = 0.28 + Math.sin(t * 0.95) * 0.1;
      certStack.rotation.y = Math.sin(t * 0.42) * 0.18;
      certStack.rotation.x = Math.cos(t * 0.55) * 0.04;

      edges.rotation.y = t * 0.18;
      edges.rotation.x = Math.sin(t * 0.25) * 0.12;
      cubeGlass.rotation.copy(edges.rotation);

      ringPublished.rotation.z = t * 0.26;
      ringPending.rotation.z = -t * 0.34;
      dust.rotation.y = t * 0.04;

      controls.update();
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
      controls.dispose();
      envTex.dispose();
      faceTex.dispose();
      dotTex.dispose();
      cubeGeo.dispose();
      ptGeo.dispose();
      goldMat.dispose();
      brightGoldMat.dispose();
      obsidianMat.dispose();
      glassMat.dispose();
      faceMat.dispose();
      ptMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, [totalCertificates, publishedCount, pendingCount]);

  if (fallback) {
    return (
      <div className={`flex flex-col items-center justify-center p-6 text-center ${className}`}>
        <Award className="w-10 h-10 text-[#F5D47A] mb-2" />
        <p className="font-display text-2xl font-semibold text-gold-gradient tabular-nums">
          {totalCertificates.toLocaleString()}
        </p>
        <p className="text-xs text-[#A6A09A]">{publishedCount} Published · {pendingCount} Pending</p>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      className={`w-full h-full cursor-grab active:cursor-grabbing ${className}`}
      title="Drag to orbit 3D credential sculpture"
    />
  );
}
