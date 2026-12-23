import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type GoldenStageVariant = 'hero' | 'backdrop' | 'showcase' | 'verify' | 'dashboard';

interface GoldenStageEnvironmentProps {
  variant?: GoldenStageVariant;
  className?: string;
}

const _dummy = new THREE.Object3D();

function createSparkleStarTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  // Soft golden core halo
  const halo = ctx.createRadialGradient(64, 64, 1, 64, 64, 52);
  halo.addColorStop(0, 'rgba(255, 248, 220, 1)');
  halo.addColorStop(0.18, 'rgba(245, 212, 122, 0.85)');
  halo.addColorStop(0.45, 'rgba(212, 175, 55, 0.25)');
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, 128, 128);

  // Crisp 4-point award-ceremony star flare
  ctx.fillStyle = '#FFF9E6';
  ctx.beginPath();
  ctx.moveTo(64, 6);
  ctx.quadraticCurveTo(67, 61, 122, 64);
  ctx.quadraticCurveTo(67, 67, 64, 122);
  ctx.quadraticCurveTo(61, 67, 6, 64);
  ctx.quadraticCurveTo(61, 61, 64, 6);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBokehDotTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  g.addColorStop(0, 'rgba(255, 244, 200, 1)');
  g.addColorStop(0.32, 'rgba(245, 206, 108, 0.8)');
  g.addColorStop(0.68, 'rgba(180, 130, 42, 0.18)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLightBeamTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  // Horizontal soft falloff multiplied by vertical rising falloff
  const img = ctx.createImageData(128, 512);
  for (let y = 0; y < 512; y++) {
    const ny = y / 511; // 0 top, 1 bottom
    // Brightest near podium (bottom) and gently rising to top
    const vFade = Math.sin(Math.pow(ny, 0.72) * Math.PI);
    const boost = 0.35 + 0.65 * Math.pow(ny, 1.3);
    for (let x = 0; x < 128; x++) {
      const nx = (x / 127) * 2 - 1;
      const hFade = Math.exp(-(nx * nx) * 4.8);
      const a = Math.max(0, Math.min(1, vFade * hFade * boost));
      const idx = (y * 128 + x) * 4;
      img.data[idx] = 248;
      img.data[idx + 1] = 198;
      img.data[idx + 2] = 98;
      img.data[idx + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRadialGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(256, 256, 8, 256, 256, 248);
  g.addColorStop(0, 'rgba(255, 232, 165, 0.92)');
  g.addColorStop(0.28, 'rgba(222, 175, 68, 0.45)');
  g.addColorStop(0.6, 'rgba(140, 96, 28, 0.12)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCertificateFaceTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 724;
  const ctx = c.getContext('2d')!;

  const bg = ctx.createRadialGradient(512, 330, 40, 512, 362, 620);
  bg.addColorStop(0, '#221A10');
  bg.addColorStop(0.55, '#120E09');
  bg.addColorStop(1, '#090705');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);

  // Subtle horizontal brushed sheen lines
  ctx.strokeStyle = 'rgba(245, 212, 122, 0.04)';
  ctx.lineWidth = 1;
  for (let y = 0; y < c.height; y += 6) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(c.width, y);
    ctx.stroke();
  }

  const fg = ctx.createLinearGradient(0, 0, 1024, 724);
  fg.addColorStop(0, '#FFE7A3');
  fg.addColorStop(0.35, '#D4AF37');
  fg.addColorStop(0.68, '#9A7222');
  fg.addColorStop(1, '#FFE7A3');

  ctx.strokeStyle = fg;
  ctx.lineWidth = 6;
  ctx.strokeRect(36, 36, 952, 652);
  ctx.lineWidth = 2;
  ctx.strokeRect(56, 56, 912, 612);

  // Ornamental corner brackets
  const corners: Array<[number, number, number, number]> = [
    [36, 36, 1, 1],
    [988, 36, -1, 1],
    [36, 688, 1, -1],
    [988, 688, -1, -1],
  ];
  for (const [cx, cy, dx, dy] of corners) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(dx, dy);
    ctx.strokeStyle = '#F5D47A';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 86);
    ctx.lineTo(0, 0);
    ctx.lineTo(86, 0);
    ctx.stroke();
    ctx.fillStyle = '#FFE4A0';
    ctx.beginPath();
    ctx.moveTo(28, 18);
    ctx.lineTo(38, 28);
    ctx.lineTo(28, 38);
    ctx.lineTo(18, 28);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Laurel wreath arcs
  const drawLaurelSide = (flip: number) => {
    ctx.save();
    ctx.translate(512, 470);
    ctx.scale(flip, 1);
    ctx.strokeStyle = fg;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, -10, 172, Math.PI * 0.62, Math.PI * 1.12);
    ctx.stroke();
    ctx.fillStyle = fg;
    for (let i = 0; i < 8; i++) {
      const a = Math.PI * 0.66 + i * 0.19;
      const lx = Math.cos(a) * 172;
      const ly = -10 + Math.sin(a) * 172;
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(a - Math.PI * 0.28);
      ctx.beginPath();
      ctx.ellipse(0, 0, 21, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  };
  drawLaurelSide(1);
  drawLaurelSide(-1);

  ctx.textAlign = 'center';
  ctx.fillStyle = fg;
  ctx.font = '700 84px "Playfair Display", Georgia, serif';
  ctx.fillText('Certificate', 512, 232);

  ctx.fillStyle = '#FFE4A0';
  ctx.font = 'italic 400 42px "Playfair Display", Georgia, serif';
  ctx.fillText('of Achievement', 512, 296);

  // Divider with center diamond
  ctx.strokeStyle = fg;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(280, 336);
  ctx.lineTo(486, 336);
  ctx.moveTo(538, 336);
  ctx.lineTo(744, 336);
  ctx.stroke();
  ctx.fillStyle = '#FFE4A0';
  ctx.beginPath();
  ctx.moveTo(512, 326);
  ctx.lineTo(522, 336);
  ctx.lineTo(512, 346);
  ctx.lineTo(502, 336);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(248, 245, 237, 0.82)';
  ctx.font = '500 21px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('DESIGN ONCE  ·  GENERATE THOUSANDS  ·  VERIFIED FOREVER', 512, 386);

  ctx.strokeStyle = 'rgba(245, 212, 122, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(150, 588);
  ctx.lineTo(350, 588);
  ctx.moveTo(674, 588);
  ctx.lineTo(874, 588);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 228, 160, 0.9)';
  ctx.font = '500 18px "JetBrains Mono", monospace';
  ctx.fillText('CERT-2026-GOLD', 250, 620);
  ctx.fillText('QR VERIFIED', 774, 620);

  // Crisp QR hint stamp
  ctx.fillStyle = 'rgba(245, 212, 122, 0.22)';
  ctx.fillRect(820, 496, 68, 68);
  ctx.strokeStyle = '#D4AF37';
  ctx.lineWidth = 2;
  ctx.strokeRect(820, 496, 68, 68);
  for (let r = 0; r < 5; r++) {
    for (let col = 0; col < 5; col++) {
      if ((r + col) % 2 === 0 || (r === 0 && col < 3)) {
        ctx.fillStyle = '#FFE4A0';
        ctx.fillRect(828 + col * 10, 504 + r * 10, 8, 8);
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, maxAniso);
  return tex;
}

function createSheenTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 256, 0);
  g.addColorStop(0, 'rgba(255, 240, 190, 0)');
  g.addColorStop(0.45, 'rgba(255, 240, 190, 0.12)');
  g.addColorStop(0.5, 'rgba(255, 248, 224, 0.42)');
  g.addColorStop(0.55, 'rgba(255, 240, 190, 0.12)');
  g.addColorStop(1, 'rgba(255, 240, 190, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Cinematic Golden Award-Ceremony 3D Environment inspired directly by the glowing golden
 * podium, rising vertical sunlight rays, concentric sparkling arches, and multi-depth
 * golden particles. Used exclusively in Hero, Sign-In, Showcase, and Verification Success.
 */
export function GoldenStageEnvironment({
  variant = 'hero',
  className = '',
}: GoldenStageEnvironmentProps) {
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

    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;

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
        powerPreference: variant === 'showcase' ? 'default' : 'high-performance',
      });
    } catch {
      setFallback(true);
      return;
    }

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 260);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = variant === 'showcase' ? 1.0 : 1.18;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, variant === 'showcase' ? 1.5 : 2)
    );
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setFallback(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x090604, 0.055);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 80);
    camera.position.set(0, 0.75, 11.4);
    camera.lookAt(0, 0.0, 0);

    // Disposable resource tracking arrays
    const geos: THREE.BufferGeometry[] = [];
    const mats: THREE.Material[] = [];
    const texs: THREE.Texture[] = [];

    const starTex = createSparkleStarTexture();
    const bokehTex = createBokehDotTexture();
    const beamTex = createLightBeamTexture();
    const glowTex = createRadialGlowTexture();
    texs.push(starTex, bokehTex, beamTex, glowTex);

    // Materials
    const brushedGoldMat = new THREE.MeshPhysicalMaterial({
      color: 0xd9a841,
      metalness: 0.96,
      roughness: 0.24,
      clearcoat: 0.35,
      clearcoatRoughness: 0.18,
    });
    const brightGoldMat = new THREE.MeshPhysicalMaterial({
      color: 0xffdf88,
      metalness: 0.98,
      roughness: 0.14,
      emissive: 0x7c5412,
      emissiveIntensity: 0.55,
    });
    const darkGoldMat = new THREE.MeshStandardMaterial({
      color: 0x8b601b,
      metalness: 0.88,
      roughness: 0.36,
    });
    const obsidianMat = new THREE.MeshStandardMaterial({
      color: 0x100c09,
      metalness: 0.35,
      roughness: 0.48,
    });
    const stageFloorMat = new THREE.MeshStandardMaterial({
      color: 0x0a0705,
      metalness: 0.28,
      roughness: 0.62,
    });
    mats.push(brushedGoldMat, brightGoldMat, darkGoldMat, obsidianMat, stageFloorMat);

    // Root stage group for responsive framing
    const stageGroup = new THREE.Group();
    const applyFraming = (w: number, h: number) => {
      const aspect = w / Math.max(h, 1);
      if (variant === 'hero' && w >= 1024) {
        stageGroup.position.set(THREE.MathUtils.clamp(aspect * 1.4, 1.85, 2.85), -0.32, 0);
        stageGroup.scale.setScalar(THREE.MathUtils.clamp(aspect * 0.56, 0.9, 1.04));
        camera.position.set(0, 0.62, 11.4);
      } else if (variant === 'hero') {
        stageGroup.position.set(0, -0.55, 0);
        stageGroup.scale.setScalar(0.76);
        camera.position.set(0, 0.8, 13.0);
      } else if (variant === 'dashboard') {
        // Full-page animated golden podium + concentric sparkling arches behind dashboards
        stageGroup.position.set(0, -0.38, -1.35);
        stageGroup.scale.setScalar(w < 768 ? 0.92 : THREE.MathUtils.clamp(aspect * 0.72, 1.08, 1.38));
        camera.position.set(0, 0.52, 11.4);
      } else if (variant === 'verify') {
        stageGroup.position.set(0, -0.25, -1.6);
        stageGroup.scale.setScalar(w < 768 ? 0.85 : 1.15);
        camera.position.set(0, 0.6, 11.8);
      } else if (variant === 'showcase') {
        stageGroup.position.set(0, -0.2, -3.5);
        stageGroup.scale.setScalar(1.35);
        camera.position.set(0, 0.4, 12.2);
      } else {
        // backdrop (sign-in / register)
        stageGroup.position.set(0, -0.55, -1.8);
        stageGroup.scale.setScalar(w < 768 ? 0.9 : 1.18);
        camera.position.set(0, 0.55, 11.8);
      }
      camera.lookAt(0, -0.05, 0);
    };
    applyFraming(width, height);
    scene.add(stageGroup);

    // -----------------------------------------------------------------
    // 1. SOLID GOLDEN AWARD PODIUM (matches reference image centerpiece)
    // -----------------------------------------------------------------
    const podiumGroup = new THREE.Group();
    podiumGroup.position.set(0, -2.18, 0);

    const podiumRadius = 2.68;
    const podiumHeight = 0.44;
    const podiumBodyGeo = new THREE.CylinderGeometry(podiumRadius, podiumRadius * 1.015, podiumHeight, 72);
    const podiumBody = new THREE.Mesh(podiumBodyGeo, brushedGoldMat);
    podiumBody.position.y = podiumHeight / 2;
    podiumGroup.add(podiumBody);
    geos.push(podiumBodyGeo);

    // Radiant golden top disc of the podium
    const topCapGeo = new THREE.CircleGeometry(podiumRadius - 0.03, 72);
    const topCapMat = new THREE.MeshPhysicalMaterial({
      color: 0xffdf94,
      metalness: 0.72,
      roughness: 0.22,
      emissive: 0xa4711d,
      emissiveIntensity: 0.75,
    });
    const topCap = new THREE.Mesh(topCapGeo, topCapMat);
    topCap.rotation.x = -Math.PI / 2;
    topCap.position.y = podiumHeight + 0.005;
    podiumGroup.add(topCap);
    geos.push(topCapGeo);
    mats.push(topCapMat);

    // Illuminated pulsing golden trim rings hugging the podium edge
    const edgeRimGeo = new THREE.TorusGeometry(podiumRadius, 0.042, 16, 96);
    const edgeRimMat = new THREE.MeshBasicMaterial({
      color: 0xffebb0,
      transparent: true,
      opacity: 0.92,
    });
    const edgeRimTop = new THREE.Mesh(edgeRimGeo, edgeRimMat);
    edgeRimTop.rotation.x = Math.PI / 2;
    edgeRimTop.position.y = podiumHeight;
    podiumGroup.add(edgeRimTop);

    const edgeRimBotGeo = new THREE.TorusGeometry(podiumRadius * 1.03, 0.03, 14, 96);
    const edgeRimBotMat = new THREE.MeshBasicMaterial({
      color: 0xe6b54b,
      transparent: true,
      opacity: 0.72,
    });
    const edgeRimBot = new THREE.Mesh(edgeRimBotGeo, edgeRimBotMat);
    edgeRimBot.rotation.x = Math.PI / 2;
    edgeRimBot.position.y = 0.025;
    podiumGroup.add(edgeRimBot);
    geos.push(edgeRimGeo, edgeRimBotGeo);
    mats.push(edgeRimMat, edgeRimBotMat);

    // Slowly rotating ornamental dashed orbit rings around the podium base
    const orbitBaseGroup = new THREE.Group();
    const outerRingGeo = new THREE.TorusGeometry(podiumRadius + 0.65, 0.015, 10, 128);
    const outerRingMat = new THREE.MeshBasicMaterial({
      color: 0xf5d47a,
      transparent: true,
      opacity: 0.36,
    });
    const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
    outerRing.rotation.x = Math.PI / 2;
    outerRing.position.y = 0.04;
    orbitBaseGroup.add(outerRing);
    geos.push(outerRingGeo);
    mats.push(outerRingMat);

    // Small glowing bead nodes rotating on outer base ring
    const nodeGeo = new THREE.SphereGeometry(0.045, 10, 10);
    const nodeMat = new THREE.MeshBasicMaterial({ color: 0xfff0c2 });
    const baseBeads = new THREE.InstancedMesh(nodeGeo, nodeMat, 12);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      _dummy.position.set(
        Math.cos(a) * (podiumRadius + 0.65),
        0.05,
        Math.sin(a) * (podiumRadius + 0.65)
      );
      _dummy.scale.setScalar(i % 2 === 0 ? 1.15 : 0.65);
      _dummy.updateMatrix();
      baseBeads.setMatrixAt(i, _dummy.matrix);
    }
    baseBeads.instanceMatrix.needsUpdate = true;
    orbitBaseGroup.add(baseBeads);
    podiumGroup.add(orbitBaseGroup);
    geos.push(nodeGeo);
    mats.push(nodeMat);

    // Warm radial floor illumination glow & seamless espresso stage floor
    const floorGlowGeo = new THREE.PlaneGeometry(11.5, 11.5);
    const floorGlowMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.72,
    });
    const floorGlow = new THREE.Mesh(floorGlowGeo, floorGlowMat);
    floorGlow.rotation.x = -Math.PI / 2;
    floorGlow.position.y = 0.01;
    podiumGroup.add(floorGlow);

    const floorGeo = new THREE.CircleGeometry(48, 64);
    const floor = new THREE.Mesh(floorGeo, stageFloorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.02;
    podiumGroup.add(floor);
    geos.push(floorGlowGeo, floorGeo);
    mats.push(floorGlowMat);

    stageGroup.add(podiumGroup);

    // -----------------------------------------------------------------
    // 2. CONCENTRIC GLOWING GOLDEN ARCH RINGS + 4-POINT STAR SPARKLES
    // -----------------------------------------------------------------
    const archGroup = new THREE.Group();
    archGroup.position.set(0, 0.25, -1.65);

    const archConfigs = [
      { r: 3.35, tube: 0.036, z: 0.0, opacity: 0.75, stars: isMobile ? 10 : 18 },
      { r: 4.15, tube: 0.048, z: -0.35, opacity: 0.85, stars: isMobile ? 12 : 22 },
      { r: 5.05, tube: 0.032, z: -0.75, opacity: 0.62, stars: isMobile ? 14 : 26 },
      { r: 5.95, tube: 0.022, z: -1.2, opacity: 0.42, stars: isMobile ? 12 : 20 },
    ];

    interface TwinkleStar {
      sprite: THREE.Sprite;
      baseScale: number;
      phase: number;
      speed: number;
    }
    const twinkleStars: TwinkleStar[] = [];
    const archMeshes: THREE.Mesh[] = [];

    archConfigs.forEach((cfg, idx) => {
      const ringGeo = new THREE.TorusGeometry(cfg.r, cfg.tube, 14, 140);
      const ringMat = new THREE.MeshBasicMaterial({
        color: idx % 2 === 0 ? 0xffdf90 : 0xdcb04c,
        transparent: true,
        opacity: variant === 'showcase' ? cfg.opacity * 0.45 : cfg.opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.position.z = cfg.z;
      archGroup.add(ringMesh);
      archMeshes.push(ringMesh);
      geos.push(ringGeo);
      mats.push(ringMat);

      // Softer outer glow halo hugging each golden arch
      const haloGeo = new THREE.TorusGeometry(cfg.r, cfg.tube * 3.6, 8, 120);
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0xd49b32,
        transparent: true,
        opacity: variant === 'showcase' ? 0.05 : 0.14,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.position.z = cfg.z;
      archGroup.add(haloMesh);
      geos.push(haloGeo);
      mats.push(haloMat);

      // Crisp 4-point star sparkles and golden bokeh dots clinging to the ring
      for (let s = 0; s < cfg.stars; s++) {
        const angle = (s / cfg.stars) * Math.PI * 2 + idx * 0.4;
        const isStar = s % 2 === 0;
        const spMat = new THREE.SpriteMaterial({
          map: isStar ? starTex : bokehTex,
          color: isStar ? 0xfff3c8 : 0xffcf70,
          transparent: true,
          opacity: variant === 'showcase' ? 0.4 : 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(spMat);
        sprite.position.set(
          Math.cos(angle) * cfg.r,
          Math.sin(angle) * cfg.r,
          cfg.z + 0.08
        );
        const baseScale = isStar
          ? 0.28 + Math.random() * 0.28
          : 0.14 + Math.random() * 0.14;
        sprite.scale.setScalar(baseScale);
        ringMesh.add(sprite);
        mats.push(spMat);
        twinkleStars.push({
          sprite,
          baseScale,
          phase: Math.random() * Math.PI * 2,
          speed: 1.4 + Math.random() * 2.2,
        });
      }
    });

    stageGroup.add(archGroup);

    // -----------------------------------------------------------------
    // 3. ANIMATED VERTICAL GOLDEN SUNLIGHT BEAMS (curtain behind podium)
    // -----------------------------------------------------------------
    const beamGroup = new THREE.Group();
    beamGroup.position.set(0, 0.35, -1.05);

    interface BeamInfo {
      mesh: THREE.Mesh;
      mat: THREE.MeshBasicMaterial;
      baseOpacity: number;
      baseX: number;
      phase: number;
      speed: number;
    }
    const beams: BeamInfo[] = [];
    const beamCount = isMobile ? 10 : variant === 'showcase' ? 10 : 18;
    const beamBaseGeo = new THREE.PlaneGeometry(1, 1);
    geos.push(beamBaseGeo);

    for (let i = 0; i < beamCount; i++) {
      const frac = i / Math.max(beamCount - 1, 1);
      const bx = (frac - 0.5) * 5.2 + (Math.random() - 0.5) * 0.18;
      const bw = 0.22 + Math.random() * 0.42;
      const bh = 3.6 + (1 - Math.abs(frac - 0.5) * 1.4) * 2.4 + Math.random() * 0.6;
      const baseOpacity =
        (variant === 'showcase' ? 0.08 : 0.16) +
        (1 - Math.abs(frac - 0.5) * 1.6) * (variant === 'showcase' ? 0.08 : 0.22);

      const mat = new THREE.MeshBasicMaterial({
        map: beamTex,
        color: i % 3 === 0 ? 0xffe4a0 : 0xf0be54,
        transparent: true,
        opacity: Math.max(0.05, baseOpacity),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(beamBaseGeo, mat);
      mesh.position.set(bx, -2.0 + bh / 2, (Math.random() - 0.5) * 0.8);
      mesh.scale.set(bw, bh, 1);
      beamGroup.add(mesh);
      mats.push(mat);
      beams.push({
        mesh,
        mat,
        baseOpacity: Math.max(0.05, baseOpacity),
        baseX: bx,
        phase: Math.random() * Math.PI * 2,
        speed: 0.65 + Math.random() * 0.75,
      });
    }

    // Overhead golden crown spotlight wash beaming down into the center
    const crownGlowGeo = new THREE.PlaneGeometry(8.2, 6.2);
    const crownGlowMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xffe29c,
      transparent: true,
      opacity: variant === 'showcase' ? 0.22 : 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const crownGlow = new THREE.Mesh(crownGlowGeo, crownGlowMat);
    crownGlow.position.set(0, 3.85, -1.2);
    stageGroup.add(crownGlow);
    stageGroup.add(beamGroup);
    geos.push(crownGlowGeo);
    mats.push(crownGlowMat);

    // -----------------------------------------------------------------
    // 4. CENTERED FLOATING 3D GOLDEN CERTIFICATE (Hero variant only)
    // -----------------------------------------------------------------
    let certGroup: THREE.Group | null = null;
    let sheenMesh: THREE.Mesh | null = null;

    if (variant === 'hero') {
      certGroup = new THREE.Group();
      certGroup.position.set(0, 0.28, 0.15);

      const cw = 4.3;
      const ch = 3.04;
      const cd = 0.12;

      const coreSlabGeo = new THREE.BoxGeometry(cw - 0.14, ch - 0.14, cd);
      const coreSlab = new THREE.Mesh(coreSlabGeo, obsidianMat);
      certGroup.add(coreSlab);
      geos.push(coreSlabGeo);

      const certTex = createCertificateFaceTexture(renderer.capabilities.getMaxAnisotropy());
      texs.push(certTex);
      const certFaceMat = new THREE.MeshStandardMaterial({
        map: certTex,
        roughness: 0.38,
        metalness: 0.25,
      });
      const faceGeo = new THREE.PlaneGeometry(cw - 0.22, ch - 0.22);
      const faceMesh = new THREE.Mesh(faceGeo, certFaceMat);
      faceMesh.position.z = cd / 2 + 0.008;
      certGroup.add(faceMesh);
      geos.push(faceGeo);
      mats.push(certFaceMat);

      // Animated subtle light reflection sweep gliding across the certificate face
      const sheenTex = createSheenTexture();
      texs.push(sheenTex);
      const sheenGeo = new THREE.PlaneGeometry(1.15, ch - 0.24);
      const sheenMat = new THREE.MeshBasicMaterial({
        map: sheenTex,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      sheenMesh = new THREE.Mesh(sheenGeo, sheenMat);
      sheenMesh.position.set(-2.5, 0, cd / 2 + 0.02);
      sheenMesh.rotation.z = -0.25;
      certGroup.add(sheenMesh);
      geos.push(sheenGeo);
      mats.push(sheenMat);

      // Stepped metallic gold frame rails
      const railThick = 0.16;
      const railDepth = 0.2;
      const hRailGeo = new THREE.BoxGeometry(cw + railThick, railThick, railDepth);
      const vRailGeo = new THREE.BoxGeometry(railThick, ch + railThick, railDepth);
      const topRail = new THREE.Mesh(hRailGeo, brushedGoldMat);
      topRail.position.y = ch / 2;
      const botRail = new THREE.Mesh(hRailGeo, brushedGoldMat);
      botRail.position.y = -ch / 2;
      const leftRail = new THREE.Mesh(vRailGeo, brushedGoldMat);
      leftRail.position.x = -cw / 2;
      const rightRail = new THREE.Mesh(vRailGeo, brushedGoldMat);
      rightRail.position.x = cw / 2;
      certGroup.add(topRail, botRail, leftRail, rightRail);
      geos.push(hRailGeo, vRailGeo);

      // Inner champagne bevel border
      const ihGeo = new THREE.BoxGeometry(cw - 0.08, 0.052, 0.17);
      const ivGeo = new THREE.BoxGeometry(0.052, ch - 0.14, 0.17);
      const it = new THREE.Mesh(ihGeo, brightGoldMat);
      it.position.set(0, ch / 2 - 0.11, 0.02);
      const ib = new THREE.Mesh(ihGeo, brightGoldMat);
      ib.position.set(0, -ch / 2 + 0.11, 0.02);
      const il = new THREE.Mesh(ivGeo, brightGoldMat);
      il.position.set(-cw / 2 + 0.11, 0, 0.02);
      const ir = new THREE.Mesh(ivGeo, brightGoldMat);
      ir.position.set(cw / 2 - 0.11, 0, 0.02);
      certGroup.add(it, ib, il, ir);
      geos.push(ihGeo, ivGeo);

      // Sculpted corner diamond medallions
      const octGeo = new THREE.OctahedronGeometry(0.14, 0);
      geos.push(octGeo);
      const corners: Array<[number, number]> = [
        [-cw / 2, ch / 2],
        [cw / 2, ch / 2],
        [-cw / 2, -ch / 2],
        [cw / 2, -ch / 2],
      ];
      for (const [cx, cy] of corners) {
        const cap = new THREE.Mesh(octGeo, brightGoldMat);
        cap.scale.set(1, 1, 0.52);
        cap.position.set(cx, cy, 0.08);
        certGroup.add(cap);
      }

      // 3D Sculpted Gold Seal + Ribbons
      const sealGroup = new THREE.Group();
      sealGroup.position.set(0, -0.74, cd / 2 + 0.08);
      const ribGeo = new THREE.BoxGeometry(0.17, 0.68, 0.03);
      const ribL = new THREE.Mesh(ribGeo, darkGoldMat);
      ribL.position.set(-0.13, -0.42, -0.02);
      ribL.rotation.z = 0.2;
      const ribR = new THREE.Mesh(ribGeo, brushedGoldMat);
      ribR.position.set(0.13, -0.42, -0.02);
      ribR.rotation.z = -0.2;
      const sealRimGeo = new THREE.TorusGeometry(0.34, 0.06, 14, 48);
      const sealRim = new THREE.Mesh(sealRimGeo, brightGoldMat);
      const sealDiscGeo = new THREE.CylinderGeometry(0.32, 0.34, 0.085, 36);
      const sealDisc = new THREE.Mesh(sealDiscGeo, brushedGoldMat);
      sealDisc.rotation.x = Math.PI / 2;
      const sealStar = new THREE.Mesh(octGeo, brightGoldMat);
      sealStar.scale.set(1.05, 1.05, 0.45);
      sealStar.position.z = 0.055;
      sealGroup.add(ribL, ribR, sealRim, sealDisc, sealStar);
      certGroup.add(sealGroup);
      geos.push(ribGeo, sealRimGeo, sealDiscGeo);

      stageGroup.add(certGroup);
    }

    // -----------------------------------------------------------------
    // 5. FINE RISING GOLDEN EMBERS INSIDE THE PODIUM LIGHT CURTAIN
    //    (Zero full-screen snowfall dots — faithful to award-stage reference)
    // -----------------------------------------------------------------
    const podiumDustCount = isMobile
      ? 95
      : variant === 'showcase'
        ? 85
        : variant === 'dashboard'
          ? 200
          : variant === 'hero'
            ? 240
            : 180;
    const pDustPos = new Float32Array(podiumDustCount * 3);
    const pDustSpeeds = new Float32Array(podiumDustCount);
    const pDustPhases = new Float32Array(podiumDustCount);
    for (let i = 0; i < podiumDustCount; i++) {
      // Keep sparkles tightly clustered above the glowing podium inside the vertical rays
      const spreadX = (Math.random() - 0.5) * 4.55;
      pDustPos[i * 3] = spreadX;
      pDustPos[i * 3 + 1] = -1.75 + Math.random() * 4.6;
      pDustPos[i * 3 + 2] = (Math.random() - 0.5) * 1.1 - 0.85;
      pDustSpeeds[i] = 0.2 + Math.random() * 0.48;
      pDustPhases[i] = Math.random() * Math.PI * 2;
    }
    const pDustGeo = new THREE.BufferGeometry();
    pDustGeo.setAttribute('position', new THREE.BufferAttribute(pDustPos, 3));
    const pDustMat = new THREE.PointsMaterial({
      size: variant === 'showcase' ? 0.068 : 0.082,
      map: bokehTex,
      color: 0xffdf88,
      transparent: true,
      opacity: variant === 'showcase' ? 0.52 : 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const podiumDust = new THREE.Points(pDustGeo, pDustMat);
    stageGroup.add(podiumDust);
    geos.push(pDustGeo);
    mats.push(pDustMat);

    // -----------------------------------------------------------------
    // 6. WARM AWARD-CEREMONY LIGHTING RIG
    // -----------------------------------------------------------------
    const hemi = new THREE.HemisphereLight(0xffe7ad, 0x1a120a, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffe19e, 2.7);
    keyLight.position.set(4.5, 6.2, 5.5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xd49c32, 1.8);
    rimLight.position.set(-5.0, 2.5, -4.0);
    scene.add(rimLight);

    const podiumLight = new THREE.PointLight(0xffd778, 12.5, 11, 2);
    podiumLight.position.set(0, -1.05, 0.7);
    stageGroup.add(podiumLight);

    // Mouse parallax tracking
    const targetMouse = { x: 0, y: 0 };
    const currentMouse = { x: 0, y: 0 };
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      targetMouse.x = e.clientX / Math.max(window.innerWidth, 1) - 0.5;
      targetMouse.y = e.clientY / Math.max(window.innerHeight, 1) - 0.5;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    const onResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 280);
      const h = Math.max(container.clientHeight, 260);
      camera.aspect = w / h;
      applyFraming(w, h);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // Animation loop (paced gracefully on software WebGL)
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
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 8);
        } else {
          if (sync) gl.deleteSync?.(sync);
          frameId = window.setTimeout(cb, 85);
        }
      };
      frameId = window.setTimeout(poll, 8);
    }

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.getElapsedTime();

      currentMouse.x = THREE.MathUtils.damp(currentMouse.x, targetMouse.x, 3.0, dt);
      currentMouse.y = THREE.MathUtils.damp(currentMouse.y, targetMouse.y, 3.0, dt);

      // Subtle multi-layer parallax on concentric arches & beams
      archGroup.position.x = -currentMouse.x * 0.45;
      archGroup.position.y = 0.25 + currentMouse.y * 0.22;
      beamGroup.position.x = -currentMouse.x * 0.25;

      // Gently counter-rotate concentric golden arch rings
      archMeshes.forEach((ring, i) => {
        ring.rotation.z = t * (i % 2 === 0 ? 0.032 : -0.025);
      });

      // Twinkle 4-point star flares along arches
      for (let i = 0; i < twinkleStars.length; i++) {
        const st = twinkleStars[i];
        const pulse = 0.55 + 0.55 * Math.sin(t * st.speed + st.phase);
        st.sprite.scale.setScalar(st.baseScale * pulse);
      }

      // Gently breathe and sway golden vertical light rays
      for (let i = 0; i < beams.length; i++) {
        const b = beams[i];
        b.mat.opacity = b.baseOpacity * (0.72 + 0.36 * Math.sin(t * b.speed + b.phase));
        b.mesh.position.x = b.baseX + Math.sin(t * 0.35 + b.phase) * 0.14;
      }

      // Rotate podium base ornament ring & pulse golden edge light
      orbitBaseGroup.rotation.y = t * 0.12;
      const glowPulse = 0.8 + Math.sin(t * 1.45) * 0.18;
      edgeRimMat.opacity = glowPulse;
      podiumLight.intensity = 11.2 + Math.sin(t * 1.35) * 2.0;
      crownGlowMat.opacity =
        (variant === 'showcase' ? 0.2 : 0.46) + Math.sin(t * 0.9) * 0.08;

      // Animate centered floating certificate with mouse tilt & moving metallic sheen
      if (certGroup) {
        certGroup.position.y = 0.28 + Math.sin(t * 0.95) * 0.12;
        const desiredY = -0.14 + Math.sin(t * 0.48) * 0.08 + currentMouse.x * 0.32;
        const desiredX = -0.04 + Math.cos(t * 0.65) * 0.03 + currentMouse.y * 0.14;
        certGroup.rotation.y = THREE.MathUtils.damp(certGroup.rotation.y, desiredY, 3.6, dt);
        certGroup.rotation.x = THREE.MathUtils.damp(certGroup.rotation.x, desiredX, 3.6, dt);
        certGroup.rotation.z = THREE.MathUtils.damp(
          certGroup.rotation.z,
          Math.sin(t * 0.55) * 0.012,
          2.6,
          dt
        );
      }
      if (sheenMesh) {
        // Periodic warm light beam gliding gracefully across certificate face
        const cycle = (t * 0.26) % 1;
        const sweep = cycle < 0.48 ? (cycle / 0.48) * 6.2 - 3.1 : 4.2;
        sheenMesh.position.x = sweep;
      }

      // Animate fine rising golden sparkles inside the podium light rays
      const pAttr = pDustGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < podiumDustCount; i++) {
        let y = pAttr.getY(i) + pDustSpeeds[i] * dt;
        const x = pAttr.getX(i) + Math.sin(t * 0.65 + pDustPhases[i]) * 0.0025;
        if (y > 2.85) y = -1.75;
        pAttr.setY(i, y);
        pAttr.setX(i, x);
      }
      pAttr.needsUpdate = true;

      renderer.render(scene, camera);
      if (isSoftwareGl) afterDraw(tick);
      else frameId = window.requestAnimationFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((tx) => tx.dispose());
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [variant]);

  if (fallback) {
    return (
      <div
        className={`relative w-full h-full overflow-hidden bg-[#090604] ${className}`}
        aria-hidden="true"
      >
        <img
          src="/assets/aistudio/image_1efa86f4.png"
          alt=""
          className="w-full h-full object-cover opacity-80"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 65% 65% at 50% 50%, rgba(9,6,4,0.18) 0%, rgba(9,6,4,0.88) 100%)',
          }}
        />
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      className={`w-full h-full relative pointer-events-none ${className}`}
      aria-hidden="true"
    />
  );
}
