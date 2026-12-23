import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';

// Pre-allocated helpers to prevent GC churn inside the render loop
const _dummy = new THREE.Object3D();
const _targetRotX = { val: 0 };
const _targetRotY = { val: 0 };

function createCertificateFaceTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 724;
  const ctx = c.getContext('2d')!;

  // Rich obsidian brushed parchment gradient
  const bg = ctx.createRadialGradient(512, 340, 40, 512, 362, 620);
  bg.addColorStop(0, '#1B1710');
  bg.addColorStop(0.55, '#100E0A');
  bg.addColorStop(1, '#080706');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);

  // Subtle metallic gold micro-grain sheen
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.035)';
  ctx.lineWidth = 1;
  for (let y = 0; y < c.height; y += 6) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(c.width, y);
    ctx.stroke();
  }

  // Outer & inner ornate gold frame
  const fg = ctx.createLinearGradient(0, 0, 1024, 724);
  fg.addColorStop(0, '#F5D47A');
  fg.addColorStop(0.35, '#D4AF37');
  fg.addColorStop(0.65, '#8C6820');
  fg.addColorStop(1, '#F5D47A');

  ctx.strokeStyle = fg;
  ctx.lineWidth = 6;
  ctx.strokeRect(36, 36, 952, 652);
  ctx.lineWidth = 2;
  ctx.strokeRect(54, 54, 916, 616);

  // Corner ornamental brackets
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
    ctx.moveTo(0, 88);
    ctx.lineTo(0, 0);
    ctx.lineTo(88, 0);
    ctx.stroke();
    ctx.fillStyle = '#F5D47A';
    ctx.beginPath();
    ctx.moveTo(28, 18);
    ctx.lineTo(38, 28);
    ctx.lineTo(28, 38);
    ctx.lineTo(18, 28);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Curved golden laurel branches flanking the seal area
  const drawLaurelSide = (flip: number) => {
    ctx.save();
    ctx.translate(512, 470);
    ctx.scale(flip, 1);
    ctx.strokeStyle = fg;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, -10, 175, Math.PI * 0.62, Math.PI * 1.12);
    ctx.stroke();
    ctx.fillStyle = fg;
    for (let i = 0; i < 8; i++) {
      const a = Math.PI * 0.66 + i * 0.19;
      const lx = Math.cos(a) * 175;
      const ly = -10 + Math.sin(a) * 175;
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(a - Math.PI * 0.28);
      ctx.beginPath();
      ctx.ellipse(0, 0, 22, 8.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  };
  drawLaurelSide(1);
  drawLaurelSide(-1);

  // Typography
  ctx.textAlign = 'center';
  ctx.fillStyle = fg;
  ctx.font = '700 84px "Playfair Display", Georgia, serif';
  ctx.fillText('Certificate', 512, 232);

  ctx.fillStyle = '#F5D47A';
  ctx.font = 'italic 400 42px "Playfair Display", Georgia, serif';
  ctx.fillText('of Achievement', 512, 296);

  // Gold horizontal flourish divider
  ctx.strokeStyle = fg;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(280, 336);
  ctx.lineTo(486, 336);
  ctx.moveTo(538, 336);
  ctx.lineTo(744, 336);
  ctx.stroke();
  ctx.fillStyle = '#F5D47A';
  ctx.beginPath();
  ctx.moveTo(512, 326);
  ctx.lineTo(522, 336);
  ctx.lineTo(512, 346);
  ctx.lineTo(502, 336);
  ctx.closePath();
  ctx.fill();

  // Subtle etched placeholder lines
  ctx.fillStyle = 'rgba(248, 245, 237, 0.72)';
  ctx.font = '400 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('DESIGN ONCE  ·  GENERATE THOUSANDS  ·  VERIFIED FOREVER', 512, 384);

  // Signature & date ticks at bottom
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(150, 588);
  ctx.lineTo(350, 588);
  ctx.moveTo(674, 588);
  ctx.lineTo(874, 588);
  ctx.stroke();

  ctx.fillStyle = 'rgba(245, 212, 122, 0.8)';
  ctx.font = '500 18px "JetBrains Mono", monospace';
  ctx.fillText('CERT-2026-GOLD', 250, 620);
  ctx.fillText('QR VERIFIED', 774, 620);

  // Mini QR stamp hint
  ctx.fillStyle = 'rgba(245, 212, 122, 0.22)';
  ctx.fillRect(820, 496, 68, 68);
  ctx.strokeStyle = '#D4AF37';
  ctx.lineWidth = 2;
  ctx.strokeRect(820, 496, 68, 68);
  for (let r = 0; r < 5; r++) {
    for (let col = 0; col < 5; col++) {
      if ((r + col) % 2 === 0 || (r === 0 && col < 3)) {
        ctx.fillStyle = '#F5D47A';
        ctx.fillRect(828 + col * 10, 504 + r * 10, 8, 8);
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, maxAniso);
  return tex;
}

function createBokehTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255, 236, 179, 1)');
  g.addColorStop(0.28, 'rgba(212, 175, 55, 0.75)');
  g.addColorStop(0.65, 'rgba(140, 104, 32, 0.18)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGroundGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(256, 256, 10, 256, 256, 240);
  g.addColorStop(0, 'rgba(245, 212, 122, 0.52)');
  g.addColorStop(0.32, 'rgba(212, 175, 55, 0.18)');
  g.addColorStop(0.68, 'rgba(140, 104, 32, 0.05)');
  g.addColorStop(1, 'rgba(8, 8, 8, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function Hero3DScene({ className = '' }: { className?: string }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [fallbackMode, setFallbackMode] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setFallbackMode(true);
      return;
    }

    // Detect software WebGL via renderer string (exact Three.js skill directive)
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
      setFallbackMode(true);
      return;
    }

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x000000, 0);

    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setFallbackMode(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x080808, 0.068);

    // Procedural studio environment reflection for authentic brushed gold
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 100);
    camera.position.set(0, 1.0, 12.2);
    camera.lookAt(0, -0.05, 0);

    // ---------------------------------------------------------
    // Materials (varied roughness/metalness for believable craft)
    // ---------------------------------------------------------
    const brushedGoldMat = new THREE.MeshPhysicalMaterial({
      color: 0xd4af37,
      metalness: 0.96,
      roughness: 0.22,
      anisotropy: 0.75,
      anisotropyRotation: 0.4,
      clearcoat: 0.35,
      clearcoatRoughness: 0.18,
    });

    const brightChampagneMat = new THREE.MeshPhysicalMaterial({
      color: 0xf5d47a,
      metalness: 0.98,
      roughness: 0.12,
      emissive: 0x5c4210,
      emissiveIntensity: 0.35,
    });

    const darkGoldMat = new THREE.MeshStandardMaterial({
      color: 0x8c6820,
      metalness: 0.88,
      roughness: 0.36,
    });

    const obsidianMat = new THREE.MeshStandardMaterial({
      color: 0x100f0d,
      metalness: 0.32,
      roughness: 0.48,
    });

    const velvetFloorMat = new THREE.MeshStandardMaterial({
      color: 0x080808,
      metalness: 0.14,
      roughness: 0.78,
    });

    const certTex = createCertificateFaceTexture(renderer.capabilities.getMaxAnisotropy());
    const certFaceMat = new THREE.MeshStandardMaterial({
      map: certTex,
      roughness: 0.42,
      metalness: 0.22,
    });

    // ---------------------------------------------------------
    // Hero Group: Composite Multi-Part Certificate + Pedestal
    // ---------------------------------------------------------
    const worldGroup = new THREE.Group();
    const applyResponsiveFraming = (w: number, h: number) => {
      const aspect = w / Math.max(h, 1);
      if (w >= 1024) {
        // Place the full certificate + pedestal gracefully on the right half of the full-screen canvas
        worldGroup.position.set(THREE.MathUtils.clamp(aspect * 1.45, 1.75, 2.75), -0.18, 0);
        worldGroup.scale.setScalar(THREE.MathUtils.clamp(aspect * 0.56, 0.88, 1.0));
        camera.position.set(0, 0.95, 11.8);
      } else {
        worldGroup.position.set(0, -0.35, 0);
        worldGroup.scale.setScalar(0.76);
        camera.position.set(0, 1.1, 13.4);
      }
      camera.lookAt(0, -0.05, 0);
    };
    applyResponsiveFraming(width, height);
    scene.add(worldGroup);

    // 1. Tiered circular obsidian-and-gold pedestal (grounded at y = -2.25)
    const pedestalGroup = new THREE.Group();
    pedestalGroup.position.set(0.35, -2.25, -0.2);

    const lathePts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(2.65, 0),
      new THREE.Vector2(2.6, 0.14),
      new THREE.Vector2(2.35, 0.22),
      new THREE.Vector2(2.35, 0.42),
      new THREE.Vector2(2.02, 0.5),
      new THREE.Vector2(2.02, 0.72),
      new THREE.Vector2(1.75, 0.8),
      new THREE.Vector2(0, 0.8),
    ];
    const pedestalGeo = new THREE.LatheGeometry(lathePts, 64);
    const pedestalMesh = new THREE.Mesh(pedestalGeo, obsidianMat);
    pedestalMesh.receiveShadow = true;
    pedestalMesh.castShadow = true;
    pedestalGroup.add(pedestalMesh);

    // Glowing gold trim rings hugging each tier
    const ringDefs: Array<[number, number, number]> = [
      [2.58, 0.032, 0.14],
      [2.34, 0.038, 0.42],
      [2.01, 0.035, 0.72],
      [1.72, 0.025, 0.81],
    ];
    for (const [rad, tube, ry] of ringDefs) {
      const rMesh = new THREE.Mesh(new THREE.TorusGeometry(rad, tube, 16, 96), brightChampagneMat);
      rMesh.rotation.x = Math.PI / 2;
      rMesh.position.y = ry;
      pedestalGroup.add(rMesh);
    }

    // Contact golden light pool under pedestal & top spotlight glow
    const glowTex = createGroundGlowTexture();
    const glowMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.75,
    });
    const floorGlow = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 8.2), glowMat);
    floorGlow.rotation.x = -Math.PI / 2;
    floorGlow.position.y = 0.01;
    pedestalGroup.add(floorGlow);

    const topGlow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), glowMat.clone());
    (topGlow.material as THREE.MeshBasicMaterial).opacity = 0.9;
    topGlow.rotation.x = -Math.PI / 2;
    topGlow.position.y = 0.82;
    pedestalGroup.add(topGlow);

    // Wide dark floor expanse melting imperceptibly into obsidian FogExp2
    const floorDisk = new THREE.Mesh(new THREE.CircleGeometry(60, 64), velvetFloorMat);
    floorDisk.rotation.x = -Math.PI / 2;
    floorDisk.position.y = -0.02;
    floorDisk.receiveShadow = true;
    pedestalGroup.add(floorDisk);

    worldGroup.add(pedestalGroup);

    // 2. Floating 3D Golden Master Certificate Assembly
    const certGroup = new THREE.Group();
    certGroup.position.set(0.35, 0.55, 0);
    certGroup.rotation.set(-0.06, -0.26, 0.03);

    const cw = 4.6;
    const ch = 3.25;
    const cd = 0.12;

    // Backing obsidian core slab
    const coreSlab = new THREE.Mesh(new THREE.BoxGeometry(cw - 0.14, ch - 0.14, cd), obsidianMat);
    coreSlab.castShadow = true;
    certGroup.add(coreSlab);

    // Front textured certificate face
    const faceMesh = new THREE.Mesh(new THREE.PlaneGeometry(cw - 0.24, ch - 0.24), certFaceMat);
    faceMesh.position.z = cd / 2 + 0.008;
    certGroup.add(faceMesh);

    // Outer stepped brushed-gold frame rails (4 rails + inner bevel trim)
    const railThick = 0.16;
    const railDepth = 0.2;
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(cw + railThick, railThick, railDepth), brushedGoldMat);
    topRail.position.y = ch / 2;
    topRail.castShadow = true;
    const botRail = topRail.clone();
    botRail.position.y = -ch / 2;
    const leftRail = new THREE.Mesh(new THREE.BoxGeometry(railThick, ch + railThick, railDepth), brushedGoldMat);
    leftRail.position.x = -cw / 2;
    leftRail.castShadow = true;
    const rightRail = leftRail.clone();
    rightRail.position.x = cw / 2;
    certGroup.add(topRail, botRail, leftRail, rightRail);

    // Inner bright champagne bevel step
    const innerTop = new THREE.Mesh(new THREE.BoxGeometry(cw - 0.08, 0.055, 0.17), brightChampagneMat);
    innerTop.position.set(0, ch / 2 - 0.11, 0.02);
    const innerBot = innerTop.clone();
    innerBot.position.y = -ch / 2 + 0.11;
    const innerLeft = new THREE.Mesh(new THREE.BoxGeometry(0.055, ch - 0.14, 0.17), brightChampagneMat);
    innerLeft.position.set(-cw / 2 + 0.11, 0, 0.02);
    const innerRight = innerLeft.clone();
    innerRight.position.x = cw / 2 - 0.11;
    certGroup.add(innerTop, innerBot, innerLeft, innerRight);

    // Corner filigree gold diamond medallions
    const cornerPos: Array<[number, number]> = [
      [-cw / 2, ch / 2],
      [cw / 2, ch / 2],
      [-cw / 2, -ch / 2],
      [cw / 2, -ch / 2],
    ];
    for (const [cx, cy] of cornerPos) {
      const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), brightChampagneMat);
      cap.scale.set(1, 1, 0.55);
      cap.position.set(cx, cy, 0.08);
      certGroup.add(cap);
    }

    // 3D Sculpted Gold Wax Seal & Hanging Ribbons sitting proud of the face
    const sealGroup = new THREE.Group();
    sealGroup.position.set(0, -0.78, cd / 2 + 0.09);

    const ribbonGeo = new THREE.BoxGeometry(0.18, 0.72, 0.03);
    const ribL = new THREE.Mesh(ribbonGeo, darkGoldMat);
    ribL.position.set(-0.14, -0.44, -0.02);
    ribL.rotation.z = 0.2;
    const ribR = new THREE.Mesh(ribbonGeo, brushedGoldMat);
    ribR.position.set(0.14, -0.44, -0.02);
    ribR.rotation.z = -0.2;
    sealGroup.add(ribL, ribR);

    const sealRim = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.065, 16, 48), brightChampagneMat);
    sealRim.castShadow = true;
    sealGroup.add(sealRim);

    const sealDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.36, 0.09, 36), brushedGoldMat);
    sealDisc.rotation.x = Math.PI / 2;
    sealGroup.add(sealDisc);

    const sealStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), brightChampagneMat);
    sealStar.scale.set(1, 1, 0.45);
    sealStar.position.z = 0.06;
    sealGroup.add(sealStar);

    certGroup.add(sealGroup);
    worldGroup.add(certGroup);

    // 3. Sweeping Golden Orbital Light Ribbons (matches both reference images!)
    const ribbonGroup = new THREE.Group();
    ribbonGroup.position.set(0.35, 0.35, -0.2);

    const curve1 = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(-3.8, -1.6, 1.4),
        new THREE.Vector3(-2.6, 0.2, 1.9),
        new THREE.Vector3(0.4, 2.15, -1.3),
        new THREE.Vector3(3.4, 1.35, -0.9),
        new THREE.Vector3(3.8, -0.8, 1.15),
        new THREE.Vector3(0.6, -2.05, 1.8),
        new THREE.Vector3(-3.8, -1.6, 1.4),
      ],
      true
    );
    const orbitTube1 = new THREE.Mesh(
      new THREE.TubeGeometry(curve1, 160, 0.036, 12, true),
      brightChampagneMat
    );
    ribbonGroup.add(orbitTube1);

    const curve2 = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(-3.2, 1.65, -0.9),
        new THREE.Vector3(-0.3, 2.65, 0.8),
        new THREE.Vector3(3.15, 0.65, 1.65),
        new THREE.Vector3(2.9, -1.9, -0.8),
        new THREE.Vector3(-0.8, -1.75, -1.8),
        new THREE.Vector3(-3.2, 1.65, -0.9),
      ],
      true
    );
    const orbitTube2 = new THREE.Mesh(
      new THREE.TubeGeometry(curve2, 140, 0.018, 10, true),
      brushedGoldMat
    );
    ribbonGroup.add(orbitTube2);

    // Wide sweeping metallic swoosh band behind the certificate
    const swooshCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-4.2, -1.85, -1.2),
      new THREE.Vector3(-1.8, -0.9, -1.7),
      new THREE.Vector3(1.5, 0.9, -1.8),
      new THREE.Vector3(3.6, 2.35, -0.5),
      new THREE.Vector3(1.9, 2.95, 0.2),
    ]);
    const swooshMesh = new THREE.Mesh(
      new THREE.TubeGeometry(swooshCurve, 120, 0.068, 12, false),
      new THREE.MeshPhysicalMaterial({
        color: 0xf5d47a,
        metalness: 0.96,
        roughness: 0.16,
        emissive: 0x705116,
        emissiveIntensity: 0.45,
      })
    );
    ribbonGroup.add(swooshMesh);
    worldGroup.add(ribbonGroup);

    // 4. Instanced Faceted Golden Shards (depth & luxury crystal accent)
    const shardCount = 46;
    const shardGeo = new THREE.OctahedronGeometry(0.11, 0);
    const shardMat = new THREE.MeshStandardMaterial({
      color: 0xf5d47a,
      metalness: 0.95,
      roughness: 0.18,
    });
    const shards = new THREE.InstancedMesh(shardGeo, shardMat, shardCount);
    const shardData: Array<{ base: THREE.Vector3; speed: number; phase: number; scale: number }> = [];
    const tint = new THREE.Color();
    for (let i = 0; i < shardCount; i++) {
      const theta = (i / shardCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const radius = 2.9 + Math.random() * 3.8;
      const base = new THREE.Vector3(
        Math.cos(theta) * radius + 0.2,
        (Math.random() - 0.45) * 4.4,
        (Math.random() - 0.5) * 4.2 - 0.8
      );
      const scale = 0.35 + Math.random() * 0.95;
      shardData.push({ base, speed: 0.35 + Math.random() * 0.75, phase: Math.random() * Math.PI * 2, scale });
      _dummy.position.copy(base);
      _dummy.scale.set(scale, scale * 1.4, scale * 0.65);
      _dummy.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      _dummy.updateMatrix();
      shards.setMatrixAt(i, _dummy.matrix);
      tint.setHSL(0.11 + (Math.random() - 0.5) * 0.02, 0.72, 0.55 + Math.random() * 0.2);
      shards.setColorAt(i, tint);
    }
    shards.instanceMatrix.needsUpdate = true;
    if (shards.instanceColor) shards.instanceColor.needsUpdate = true;
    shards.computeBoundingSphere();
    scene.add(shards);

    // 5. Champagne Gold Bokeh Particle Dust spanning full viewport width
    const ptCount = 320;
    const ptPos = new Float32Array(ptCount * 3);
    for (let i = 0; i < ptCount; i++) {
      ptPos[i * 3] = (Math.random() - 0.5) * 24;
      ptPos[i * 3 + 1] = (Math.random() - 0.45) * 11;
      ptPos[i * 3 + 2] = (Math.random() - 0.5) * 10 - 1;
    }
    const ptGeo = new THREE.BufferGeometry();
    ptGeo.setAttribute('position', new THREE.BufferAttribute(ptPos, 3));
    const bokehTex = createBokehTexture();
    const ptMat = new THREE.PointsMaterial({
      size: 0.22,
      map: bokehTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.85,
      sizeAttenuation: true,
    });
    const dust = new THREE.Points(ptGeo, ptMat);
    scene.add(dust);

    // ---------------------------------------------------------
    // Warm/Cool Studio Lighting Rig
    // ---------------------------------------------------------
    const hemi = new THREE.HemisphereLight(0xfff1cc, 0x1a1e2e, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffe09c, 2.8);
    keyLight.position.set(5.5, 6.5, 6.5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xd4af37, 2.0);
    rimLight.position.set(-5.5, 2.8, -4.5);
    scene.add(rimLight);

    const pedestalSpot = new THREE.PointLight(0xf5d47a, 9.5, 10, 2);
    pedestalSpot.position.set(0.35, -1.15, 0.6);
    scene.add(pedestalSpot);

    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const softbox = new THREE.RectAreaLight(0xfff0c2, 4.2, 6, 1.5);
      softbox.position.set(-3.2, 3.6, 5.2);
      softbox.lookAt(0.3, 0.4, 0);
      scene.add(softbox);
      renderer.compile(scene, camera);
    }

    // Mouse parallax tracking
    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
      const ny = (e.clientY - rect.top) / Math.max(rect.height, 1) - 0.5;
      _targetRotY.val = nx * 0.34;
      _targetRotX.val = ny * 0.16;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    const onResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 280);
      const h = Math.max(container.clientHeight, 280);
      camera.aspect = w / h;
      applyResponsiveFraming(w, h);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // ---------------------------------------------------------
    // Animation Loop (paced with afterDraw on software WebGL)
    // ---------------------------------------------------------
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
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 8);
    }

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();

      // Smooth damped floating certificate motion
      certGroup.position.y = 0.56 + Math.sin(elapsed * 0.9) * 0.16;
      const desiredY = -0.26 + Math.sin(elapsed * 0.45) * 0.12 + _targetRotY.val;
      const desiredX = -0.05 + Math.cos(elapsed * 0.65) * 0.04 + _targetRotX.val;
      certGroup.rotation.y = THREE.MathUtils.damp(certGroup.rotation.y, desiredY, 3.2, dt);
      certGroup.rotation.x = THREE.MathUtils.damp(certGroup.rotation.x, desiredX, 3.2, dt);
      certGroup.rotation.z = THREE.MathUtils.damp(certGroup.rotation.z, 0.025 + Math.sin(elapsed * 0.55) * 0.015, 2.5, dt);

      // Slow celestial orbital rotation of golden ribbons
      ribbonGroup.rotation.y = elapsed * 0.14;
      ribbonGroup.rotation.z = Math.sin(elapsed * 0.25) * 0.06;

      // Floating gold shards
      for (let i = 0; i < shardCount; i++) {
        const s = shardData[i];
        _dummy.position.set(
          s.base.x + Math.sin(elapsed * s.speed * 0.6 + s.phase) * 0.14,
          s.base.y + Math.sin(elapsed * s.speed + s.phase) * 0.22,
          s.base.z
        );
        _dummy.rotation.set(
          elapsed * s.speed * 0.5 + s.phase,
          elapsed * s.speed * 0.8 + s.phase,
          s.phase
        );
        _dummy.scale.set(s.scale, s.scale * 1.4, s.scale * 0.65);
        _dummy.updateMatrix();
        shards.setMatrixAt(i, _dummy.matrix);
      }
      shards.instanceMatrix.needsUpdate = true;

      // Gentle upward drift of golden bokeh dust
      dust.rotation.y = elapsed * 0.035;
      dust.position.y = Math.sin(elapsed * 0.22) * 0.25;

      // Soft pulsing light warmth on pedestal
      pedestalSpot.intensity = 9.0 + Math.sin(elapsed * 1.2) * 1.2;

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
      envTex.dispose();
      certTex.dispose();
      bokehTex.dispose();
      glowTex.dispose();
      pedestalGeo.dispose();
      shardGeo.dispose();
      ptGeo.dispose();
      brushedGoldMat.dispose();
      brightChampagneMat.dispose();
      darkGoldMat.dispose();
      obsidianMat.dispose();
      velvetFloorMat.dispose();
      certFaceMat.dispose();
      shardMat.dispose();
      ptMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (fallbackMode) {
    return (
      <div className={`relative flex items-center justify-center ${className}`}>
        <div className="gold-halo absolute inset-0" />
        <div className="relative w-full max-w-md aspect-[1.414/1] rounded-xl border-2 border-[#D4AF37]/80 bg-gradient-to-br from-[#1b1710] via-[#0f0d0a] to-[#080706] p-8 flex flex-col items-center justify-center text-center shadow-[0_30px_90px_-20px_rgba(212,175,55,0.45)]">
          <div className="w-full h-full border border-[#F5D47A]/40 rounded-lg flex flex-col items-center justify-center gap-3 p-6">
            <span className="font-display text-3xl text-gold-gradient font-bold tracking-wide">Certificate</span>
            <span className="font-display italic text-lg text-[#F5D47A]">of Achievement</span>
            <div className="w-24 h-px bg-[#D4AF37]/50 my-2" />
            <span className="font-mono text-xs text-[#A6A09A] tracking-widest">CERT-2026-GOLD</span>
          </div>
        </div>
      </div>
    );
  }

  return <div ref={mountRef} className={`w-full h-full relative ${className}`} aria-hidden="true" />;
}
