import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { Pause, Play, RotateCcw, Sun } from 'lucide-react';
import type { CertificateTemplate } from '../types.ts';
import { renderCertificateToCanvas } from '../lib/pdfGenerator.ts';
import { SAMPLE_VALUES } from '../lib/templates.ts';

type LightMood = 'studio' | 'gallery' | 'dramatic';

interface Certificate3DPreviewProps {
  template: CertificateTemplate;
  values?: Record<string, string>;
  className?: string;
}

/**
 * Interactive 3D museum frame preview rendering the exact live certificate template
 * onto a high-DPI Three.js PBR plane with beveled metallic gold frame, wax seal,
 * OrbitControls (360° drag & zoom), auto-spin, and lighting mood selector.
 */
export function Certificate3DPreview({
  template,
  values = SAMPLE_VALUES,
  className = '',
}: Certificate3DPreviewProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const moodRef = useRef<LightMood>('studio');
  const autoRotateRef = useRef(true);

  const [autoRotate, setAutoRotate] = useState(true);
  const [mood, setMood] = useState<LightMood>('studio');
  const [loadingTex, setLoadingTex] = useState(true);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    moodRef.current = mood;
  }, [mood]);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate;
    }
  }, [autoRotate]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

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

    const w = Math.max(container.clientWidth, 320);
    const h = Math.max(container.clientHeight, 320);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x080808, 0.045);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const isLandscape = template.orientation === 'landscape';
    const cw = isLandscape ? 4.8 : 3.45;
    const ch = isLandscape ? 3.4 : 4.44;
    const cd = 0.14;

    const camera = new THREE.PerspectiveCamera(34, w / h, 0.1, 60);
    camera.position.set(0.35, 0.35, isLandscape ? 7.6 : 8.5);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 3.2;
    controls.maxDistance = 13;
    controls.autoRotate = !isSoftwareGl && autoRotateRef.current;
    controls.autoRotateSpeed = 1.2;
    controlsRef.current = controls;

    // Materials
    const brushedGold = new THREE.MeshPhysicalMaterial({
      color: 0xd4af37,
      metalness: 0.96,
      roughness: 0.2,
      anisotropy: 0.7,
      clearcoat: 0.38,
    });
    const champagneGold = new THREE.MeshPhysicalMaterial({
      color: 0xf5d47a,
      metalness: 0.98,
      roughness: 0.12,
      emissive: 0x4f380d,
      emissiveIntensity: 0.3,
    });
    const obsidianMat = new THREE.MeshStandardMaterial({
      color: 0x11100d,
      metalness: 0.35,
      roughness: 0.45,
    });
    const faceMat = new THREE.MeshStandardMaterial({
      color: 0x1a1711,
      roughness: 0.45,
      metalness: 0.15,
    });

    // Assemble Museum-Grade 3D Frame
    const frameGroup = new THREE.Group();
    scene.add(frameGroup);

    const backing = new THREE.Mesh(new THREE.BoxGeometry(cw - 0.1, ch - 0.1, cd), obsidianMat);
    frameGroup.add(backing);

    const frontPlane = new THREE.Mesh(new THREE.PlaneGeometry(cw - 0.22, ch - 0.22), faceMat);
    frontPlane.position.z = cd / 2 + 0.008;
    frameGroup.add(frontPlane);

    // Reverse obsidian nameplate
    const backTrim = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.56, 48),
      champagneGold
    );
    backTrim.rotation.y = Math.PI;
    backTrim.position.z = -cd / 2 - 0.01;
    frameGroup.add(backTrim);

    // Outer stepped gold rails
    const rt = 0.17;
    const rd = 0.24;
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(cw + rt, rt, rd), brushedGold);
    topRail.position.y = ch / 2;
    const botRail = topRail.clone();
    botRail.position.y = -ch / 2;
    const leftRail = new THREE.Mesh(new THREE.BoxGeometry(rt, ch + rt, rd), brushedGold);
    leftRail.position.x = -cw / 2;
    const rightRail = leftRail.clone();
    rightRail.position.x = cw / 2;
    frameGroup.add(topRail, botRail, leftRail, rightRail);

    // Corner filigree diamond caps
    const corners: Array<[number, number]> = [
      [-cw / 2, ch / 2],
      [cw / 2, ch / 2],
      [-cw / 2, -ch / 2],
      [cw / 2, -ch / 2],
    ];
    for (const [cx, cy] of corners) {
      const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), champagneGold);
      cap.scale.set(1, 1, 0.6);
      cap.position.set(cx, cy, 0.1);
      frameGroup.add(cap);
    }

    // Subtle floating orbital halo behind frame
    const haloRing = new THREE.Mesh(
      new THREE.TorusGeometry(Math.max(cw, ch) * 0.66, 0.018, 10, 128),
      champagneGold
    );
    haloRing.position.z = -0.35;
    frameGroup.add(haloRing);

    // Soft floating gold dust
    const ptCount = 90;
    const ptPos = new Float32Array(ptCount * 3);
    for (let i = 0; i < ptCount; i++) {
      ptPos[i * 3] = (Math.random() - 0.5) * 10;
      ptPos[i * 3 + 1] = (Math.random() - 0.5) * 7;
      ptPos[i * 3 + 2] = (Math.random() - 0.5) * 6;
    }
    const ptGeo = new THREE.BufferGeometry();
    ptGeo.setAttribute('position', new THREE.BufferAttribute(ptPos, 3));
    const ptMat = new THREE.PointsMaterial({
      color: 0xf5d47a,
      size: 0.045,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const dust = new THREE.Points(ptGeo, ptMat);
    scene.add(dust);

    // Lighting moods
    const hemi = new THREE.HemisphereLight(0xfff1cc, 0x181c2c, 0.85);
    const key = new THREE.DirectionalLight(0xffe19e, 2.7);
    key.position.set(4.5, 5.5, 6.5);
    const rim = new THREE.DirectionalLight(0xd4af37, 2.2);
    rim.position.set(-5, 2, -4);
    scene.add(hemi, key, rim);

    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const softbox = new THREE.RectAreaLight(0xfff2cf, 3.2, 5.5, 1.4);
      softbox.position.set(-2.5, 3.5, 5.0);
      softbox.lookAt(0, 0, 0);
      scene.add(softbox);
    }

    // Generate live certificate canvas texture!
    let liveTex: THREE.CanvasTexture | null = null;
    let alive = true;
    setLoadingTex(true);
    renderCertificateToCanvas(template, values, 1.8)
      .then((c) => {
        if (!alive) return;
        liveTex = new THREE.CanvasTexture(c);
        liveTex.colorSpace = THREE.SRGBColorSpace;
        liveTex.anisotropy = Math.max(1, renderer.capabilities.getMaxAnisotropy());
        faceMat.color.set(0xffffff);
        faceMat.map = liveTex;
        faceMat.needsUpdate = true;
        setLoadingTex(false);
      })
      .catch(() => {
        if (alive) setLoadingTex(false);
      });

    const onResize = () => {
      if (!container) return;
      const nw = Math.max(container.clientWidth, 260);
      const nh = Math.max(container.clientHeight, 260);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    window.addEventListener('resize', onResize);

    let frameId = 0;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (!alive) {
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
      if (!alive) return;
      const t = clock.getElapsedTime();
      frameGroup.position.y = Math.sin(t * 0.9) * 0.08;
      haloRing.rotation.z = t * 0.15;
      dust.rotation.y = t * 0.025;

      // Apply selected lighting mood smoothly
      const m = moodRef.current;
      if (m === 'studio') {
        hemi.intensity = 0.85;
        key.intensity = 2.7;
        rim.intensity = 2.2;
      } else if (m === 'gallery') {
        hemi.intensity = 1.45;
        key.intensity = 2.2;
        rim.intensity = 1.4;
      } else {
        hemi.intensity = 0.35;
        key.intensity = 3.2;
        rim.intensity = 3.4;
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };
    tick();

    return () => {
      alive = false;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      envTex.dispose();
      liveTex?.dispose();
      ptGeo.dispose();
      ptMat.dispose();
      brushedGold.dispose();
      champagneGold.dispose();
      obsidianMat.dispose();
      faceMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, [template, values]);

  const handleResetView = () => {
    if (!cameraRef.current || !controlsRef.current) return;
    const isLandscape = template.orientation === 'landscape';
    cameraRef.current.position.set(0.35, 0.35, isLandscape ? 7.6 : 8.5);
    controlsRef.current.target.set(0, 0, 0);
    controlsRef.current.update();
  };

  if (fallback) {
    return (
      <div className={`flex items-center justify-center p-8 text-xs text-[#A6A09A] ${className}`}>
        3D Preview requires WebGL support. Switch to 2D Edit mode to continue designing.
      </div>
    );
  }

  return (
    <div className={`relative w-full h-full min-h-[420px] flex flex-col ${className}`}>
      <div
        ref={mountRef}
        className="flex-1 w-full cursor-grab active:cursor-grabbing"
        onDoubleClick={handleResetView}
      />

      {loadingTex && (
        <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-[#14120F]/95 border border-[#D4AF37]/35 text-xs text-[#F5D47A]">
          Rendering high-DPI 3D certificate texture...
        </div>
      )}

      {/* Sleek Bottom Control Dock (zero viewport occlusion) */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 px-3 py-2 rounded-full bg-[#11100E]/92 border border-[#D4AF37]/30 shadow-2xl">
        <button
          onClick={() => setAutoRotate((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs text-[#F8F5ED] hover:text-[#F5D47A] transition-colors cursor-pointer whitespace-nowrap"
        >
          {autoRotate ? <Pause className="w-3.5 h-3.5 text-[#D4AF37]" /> : <Play className="w-3.5 h-3.5 text-[#D4AF37]" />}
          <span>{autoRotate ? 'Pause Spin' : 'Auto Spin'}</span>
        </button>

        <span className="h-4 w-px bg-[#F8F5ED]/15" aria-hidden="true" />

        <div className="inline-flex items-center gap-1">
          <Sun className="w-3.5 h-3.5 text-[#D4AF37] ml-1 mr-0.5" />
          {(['studio', 'gallery', 'dramatic'] as LightMood[]).map((m) => (
            <button
              key={m}
              onClick={() => setMood(m)}
              className={`px-2.5 py-1 rounded-full text-[11px] capitalize transition-colors cursor-pointer whitespace-nowrap ${
                mood === m
                  ? 'bg-[#D4AF37] text-[#080808] font-semibold'
                  : 'text-[#A6A09A] hover:text-[#F8F5ED]'
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        <span className="h-4 w-px bg-[#F8F5ED]/15" aria-hidden="true" />

        <button
          onClick={handleResetView}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs text-[#CFC8BC] hover:text-[#F5D47A] cursor-pointer whitespace-nowrap"
          title="Reset camera angle"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Reset</span>
        </button>
      </div>
    </div>
  );
}
