import * as THREE from 'three';
import { LoadedEyeSource } from '../utils/eyeImageSource';
import {
  advanceTimeline,
  AnimationPhase,
  computeEyePriorityDelay,
  computeOrganicVignette,
  computePhotoRevealOpacity,
  computePlaneDimensions,
  getAnimationPhase,
} from '../utils/particleMath';
import {
  PARTICLE_FRAGMENT_SHADER,
  PARTICLE_VERTEX_SHADER,
  PHOTO_REVEAL_FRAGMENT_SHADER,
  PHOTO_REVEAL_VERTEX_SHADER,
  SPARK_FRAGMENT_SHADER,
  SPARK_VERTEX_SHADER,
} from './particleShaders';

export interface SceneTelemetry {
  progress: number;
  phase: AnimationPhase;
  playing: boolean;
  particleCount: number;
}

export interface EyeParticleSceneOptions {
  container: HTMLElement;
  initialProgress?: number;
  initialPlaying?: boolean;
  reducedMotion?: boolean;
  onStateChange?: (state: SceneTelemetry) => void;
}

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class EyeParticleScene {
  private container: HTMLElement;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private rootGroup: THREE.Group;

  private particleMesh: THREE.Points | null = null;
  private particleMaterial: THREE.ShaderMaterial | null = null;
  private photoMesh: THREE.Mesh | null = null;
  private photoMaterial: THREE.ShaderMaterial | null = null;
  private photoTexture: THREE.CanvasTexture | null = null;
  private sparkMesh: THREE.Points | null = null;
  private sparkMaterial: THREE.ShaderMaterial | null = null;

  private cropAspect = 2.34;
  private planeWidth = 4.6;
  private planeHeight = 1.96;
  private cameraDistance = 5.4;
  private fovDegrees = 40;

  private progress = 0;
  private playing = true;
  private speed = 1.0;
  private reducedMotion = false;
  private elapsedTime = 0;
  private lastTickMs = 0;
  private particleCount = 0;

  // Damped pointer & parallax state (zero per-frame allocations)
  private pointerNdc = new THREE.Vector2(0, 0);
  private pointerWorld = new THREE.Vector2(0, 0);
  private targetPointerStrength = 0;
  private pointerStrength = 0;
  private rotX = 0;
  private rotY = 0;

  private frameId = 0;
  private destroyed = false;
  private contextLost = false;
  private lastEmitMs = 0;
  private onStateChange?: (state: SceneTelemetry) => void;

  private resizeObserver: ResizeObserver;

  constructor(options: EyeParticleSceneOptions) {
    this.container = options.container;
    this.onStateChange = options.onStateChange;
    this.reducedMotion = Boolean(options.reducedMotion);
    this.progress = this.reducedMotion ? 1 : (options.initialProgress ?? 0);
    this.playing = this.reducedMotion ? false : (options.initialPlaying ?? true);

    this.isSoftwareGl = detectSoftwareWebGL();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);

    const rect = this.container.getBoundingClientRect();
    const width = Math.max(1, rect.width || window.innerWidth);
    const height = Math.max(1, rect.height || window.innerHeight);

    this.camera = new THREE.PerspectiveCamera(this.fovDegrees, width / height, 0.1, 100);
    this.camera.position.set(0, 0, this.cameraDistance);
    this.camera.lookAt(0, 0, 0);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    // Preserve 100% authentic natural skin color & eye detail with zero tone-mapping distortion
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.renderer.setSize(width, height, false);

    const domEl = this.renderer.domElement;
    domEl.style.width = '100%';
    domEl.style.height = '100%';
    domEl.style.display = 'block';
    domEl.setAttribute('data-testid', 'eye-particle-canvas');
    this.container.appendChild(domEl);

    this.rootGroup = new THREE.Group();
    this.scene.add(this.rootGroup);

    this.buildAmbientSparks();

    domEl.addEventListener('webglcontextlost', this.handleContextLost, false);
    domEl.addEventListener('webglcontextrestored', this.handleContextRestored, false);
    window.addEventListener('pointermove', this.handlePointerMove, { passive: true });
    window.addEventListener('pointerleave', this.handlePointerLeave, { passive: true });

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    this.lastTickMs = performance.now();
    this.emitState(true);
    this.startLoop();
  }

  private buildAmbientSparks() {
    const count = 1600;
    const rand = createSeededRandom(98765);
    const positions = new Float32Array(count * 3);
    const orbitPos = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const angle = rand() * Math.PI * 2;
      const radius = 0.8 + Math.pow(rand(), 0.7) * 3.2;
      const ox = Math.cos(angle) * radius * 1.45;
      const oy = Math.sin(angle) * radius * 0.78;
      const oz = (rand() - 0.5) * 2.4;

      positions[i3] = ox;
      positions[i3 + 1] = oy;
      positions[i3 + 2] = oz;

      orbitPos[i3] = ox;
      orbitPos[i3 + 1] = oy;
      orbitPos[i3 + 2] = oz;

      seeds[i3] = rand();
      seeds[i3 + 1] = rand();
      seeds[i3 + 2] = rand();
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aOrbitPos', new THREE.BufferAttribute(orbitPos, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uProgress: { value: this.progress },
        uTime: { value: 0 },
        uPixelRatio: { value: this.renderer.getPixelRatio() },
      },
      vertexShader: SPARK_VERTEX_SHADER,
      fragmentShader: SPARK_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.sparkMaterial = material;
    this.sparkMesh = new THREE.Points(geometry, material);
    this.sparkMesh.frustumCulled = false;
    this.rootGroup.add(this.sparkMesh);
  }

  public setEyeSource(source: LoadedEyeSource) {
    this.disposeEyeMeshes();

    this.cropAspect = source.aspect;
    this.updateFramingMetrics();

    // High-resolution photographic texture for crisp final crystallization
    // Use NoColorSpace so raw ShaderMaterial outputs exact unmodified sRGB photo tones
    // without double-gamma darkening.
    const texture = new THREE.CanvasTexture(source.canvas);
    texture.colorSpace = THREE.NoColorSpace;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    texture.needsUpdate = true;
    this.photoTexture = texture;

    // Dense structured sampling grid across the exact eye-region crop
    // (~60,000 luminous particles sampled directly from Amma's real photo pixels)
    const cols = 360;
    const rows = Math.max(110, Math.round(cols / this.cropAspect));
    const totalCandidates = cols * rows;
    const rand = createSeededRandom(20261215);

    const targetPositions: number[] = [];
    const scatterPositions: number[] = [];
    const colors: number[] = [];
    const delays: number[] = [];
    const edgeMasks: number[] = [];
    const seeds: number[] = [];
    const eyeWeights: number[] = [];

    const imgW = source.width;
    const imgH = source.height;
    const data = source.imageData.data;

    for (let r = 0; r < rows; r++) {
      const v = (r + 0.5) / rows;
      for (let c = 0; c < cols; c++) {
        const u = (c + 0.5) / cols;
        const mask = computeOrganicVignette(u, v);
        if (mask < 0.025) continue;

        const px = Math.min(imgW - 1, Math.floor(u * imgW));
        const py = Math.min(imgH - 1, Math.floor(v * imgH));
        const idx = (py * imgW + px) * 4;

        const cr = data[idx] / 255;
        const cg = data[idx + 1] / 255;
        const cb = data[idx + 2] / 255;
        const luminance = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;

        // Exact world coordinates on the centered eye plane (preserving exact aspect ratio)
        const jitterU = (rand() - 0.5) * (0.45 / cols);
        const jitterV = (rand() - 0.5) * (0.45 / rows);
        const tx = (u + jitterU - 0.5) * this.planeWidth;
        const ty = (0.5 - (v + jitterV)) * this.planeHeight;

        // Subtle anatomical micro-relief along Z (gently forward on highlights & eye ridges)
        const tz = (luminance - 0.42) * 0.14;

        // Dual swirling cosmic scatter cloud coordinates (left & right streams)
        const streamSign = u < 0.5 ? -1 : 1;
        const spiralTheta = rand() * Math.PI * 2;
        const spiralRadius = 0.65 + Math.pow(rand(), 0.65) * 3.1;
        const sx =
          streamSign * (1.25 + rand() * 1.45) +
          Math.cos(spiralTheta) * spiralRadius * 1.35;
        const sy = Math.sin(spiralTheta) * spiralRadius * 0.85 + (rand() - 0.5) * 0.9;
        const sz = (rand() - 0.5) * 4.2 + (rand() > 0.75 ? 1.1 : -0.4);

        const jitter = rand();
        const delay = computeEyePriorityDelay(u, v, jitter);

        // Eye proximity weight for delicate catchlight/iris energy emphasis during assembly
        const dLeft = Math.hypot((u - 0.32) * 1.2, (v - 0.54) * 1.7);
        const dRight = Math.hypot((u - 0.69) * 1.2, (v - 0.49) * 1.7);
        const eyeWeight = Math.max(0, 1 - Math.min(dLeft, dRight) * 2.1);

        targetPositions.push(tx, ty, tz);
        scatterPositions.push(sx, sy, sz);
        colors.push(cr, cg, cb);
        delays.push(delay);
        edgeMasks.push(mask);
        seeds.push(rand(), rand(), rand());
        eyeWeights.push(eyeWeight);
      }
    }

    // Silence unused variable if cols/rows adjusted
    void totalCandidates;
    this.particleCount = delays.length;

    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(targetPositions, 3),
    );
    particleGeo.setAttribute(
      'aScatterPos',
      new THREE.Float32BufferAttribute(scatterPositions, 3),
    );
    particleGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 3));
    particleGeo.setAttribute('aDelay', new THREE.Float32BufferAttribute(delays, 1));
    particleGeo.setAttribute('aEdgeMask', new THREE.Float32BufferAttribute(edgeMasks, 1));
    particleGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 3));
    particleGeo.setAttribute(
      'aEyeWeight',
      new THREE.Float32BufferAttribute(eyeWeights, 1),
    );

    const baseSize = this.computeResponsivePointSize();

    this.particleMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uProgress: { value: this.progress },
        uTime: { value: this.elapsedTime },
        uPixelRatio: { value: this.renderer.getPixelRatio() },
        uPointer: { value: this.pointerWorld },
        uPointerStrength: { value: 0 },
        uBaseSize: { value: baseSize },
      },
      vertexShader: PARTICLE_VERTEX_SHADER,
      fragmentShader: PARTICLE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    this.particleMesh = new THREE.Points(particleGeo, this.particleMaterial);
    this.particleMesh.frustumCulled = false;
    this.particleMesh.renderOrder = 2;
    this.rootGroup.add(this.particleMesh);

    // Crisp photographic crystallization plane underneath the settling particles
    const photoGeo = new THREE.PlaneGeometry(this.planeWidth, this.planeHeight, 1, 1);
    this.photoMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTexture: { value: texture },
        uProgress: { value: this.progress },
        uRevealOpacity: { value: computePhotoRevealOpacity(this.progress) },
      },
      vertexShader: PHOTO_REVEAL_VERTEX_SHADER,
      fragmentShader: PHOTO_REVEAL_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
    });

    this.photoMesh = new THREE.Mesh(photoGeo, this.photoMaterial);
    this.photoMesh.position.z = -0.02;
    this.photoMesh.renderOrder = 1;
    this.rootGroup.add(this.photoMesh);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.syncUniforms();
    this.emitState(true);
  }

  private computeResponsivePointSize(): number {
    const width = this.container.clientWidth || window.innerWidth;
    if (width < 520) return 1.85;
    if (width < 960) return 2.25;
    return 2.65;
  }

  private updateFramingMetrics() {
    const rect = this.container.getBoundingClientRect();
    const viewW = Math.max(1, rect.width || window.innerWidth);
    const viewH = Math.max(1, rect.height || window.innerHeight);
    const viewportAspect = viewW / viewH;

    // On narrow mobile screens, fill 92% width; on wide desktop, frame heroically at 80%
    const fillRatio = viewportAspect < 0.85 ? 0.92 : 0.8;
    const dims = computePlaneDimensions(
      this.cropAspect,
      viewportAspect,
      this.cameraDistance,
      this.fovDegrees,
      fillRatio,
    );

    if (this.particleMesh && this.photoMesh && this.planeWidth > 0) {
      const scaleFactor = dims.width / this.planeWidth;
      this.rootGroup.scale.setScalar(scaleFactor);
    } else {
      this.planeWidth = dims.width;
      this.planeHeight = dims.height;
      this.rootGroup.scale.setScalar(1);
    }

    if (this.particleMaterial) {
      this.particleMaterial.uniforms.uBaseSize.value = this.computeResponsivePointSize();
    }
  }

  public setPlaying(playing: boolean) {
    this.playing = playing;
    if (playing && this.progress >= 0.999) {
      this.progress = 0;
    }
    this.lastTickMs = performance.now();
    this.emitState(true);
  }

  public replay() {
    this.progress = 0;
    this.playing = true;
    this.lastTickMs = performance.now();
    this.syncUniforms();
    this.emitState(true);
  }

  public setProgress(progress: number) {
    this.progress = Math.max(0, Math.min(1, progress));
    this.syncUniforms();
    this.emitState(true);
  }

  public setSpeed(speed: number) {
    this.speed = Math.max(0.4, Math.min(2.2, speed));
  }

  private handleResize = () => {
    if (this.destroyed) return;
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(1, rect.width || window.innerWidth);
    const height = Math.max(1, rect.height || window.innerHeight);

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.renderer.setSize(width, height, false);

    if (this.particleMaterial) {
      this.particleMaterial.uniforms.uPixelRatio.value = this.renderer.getPixelRatio();
    }
    if (this.sparkMaterial) {
      this.sparkMaterial.uniforms.uPixelRatio.value = this.renderer.getPixelRatio();
    }
    this.updateFramingMetrics();
  };

  private handlePointerMove = (event: PointerEvent) => {
    const rect = this.container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.pointerNdc.set(nx, ny);

    // Project pointer onto z=0 plane in rootGroup local space
    const halfH = Math.tan(((this.fovDegrees * Math.PI) / 180) * 0.5) * this.cameraDistance;
    const halfW = halfH * this.camera.aspect;
    const scale = Math.max(0.01, this.rootGroup.scale.x);
    this.pointerWorld.set((nx * halfW) / scale, (ny * halfH) / scale);
    this.targetPointerStrength = 1;
  };

  private handlePointerLeave = () => {
    this.pointerNdc.set(0, 0);
    this.targetPointerStrength = 0;
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
  };

  private handleContextRestored = () => {
    this.contextLost = false;
    this.lastTickMs = performance.now();
  };

  private syncUniforms() {
    const revealOpacity = computePhotoRevealOpacity(this.progress);
    if (this.particleMaterial) {
      this.particleMaterial.uniforms.uProgress.value = this.progress;
      this.particleMaterial.uniforms.uTime.value = this.elapsedTime;
      this.particleMaterial.uniforms.uPointerStrength.value = this.pointerStrength;
    }
    if (this.photoMaterial) {
      this.photoMaterial.uniforms.uProgress.value = this.progress;
      this.photoMaterial.uniforms.uRevealOpacity.value = revealOpacity;
    }
    if (this.sparkMaterial) {
      this.sparkMaterial.uniforms.uProgress.value = this.progress;
      this.sparkMaterial.uniforms.uTime.value = this.elapsedTime;
    }
  }

  private emitState(force = false) {
    if (!this.onStateChange) return;
    const now = performance.now();
    if (!force && now - this.lastEmitMs < 110) return;
    this.lastEmitMs = now;
    this.onStateChange({
      progress: this.progress,
      phase: getAnimationPhase(this.progress),
      playing: this.playing,
      particleCount: this.particleCount,
    });
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.destroyed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private startLoop() {
    const tick = () => {
      if (this.destroyed) return;

      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0.001, (now - this.lastTickMs) / 1000));
      this.lastTickMs = now;

      if (!this.contextLost) {
        this.elapsedTime += dt;

        if (this.playing) {
          const step = advanceTimeline(this.progress, dt, true, this.speed);
          this.progress = step.progress;
          if (step.finished) {
            this.playing = false;
            this.emitState(true);
          } else {
            this.emitState(false);
          }
        }

        // Subtle, distortion-free 3D parallax damping
        const maxYaw = 0.055;
        const maxPitch = 0.035;
        const targetRotY = this.reducedMotion ? 0 : this.pointerNdc.x * maxYaw;
        const targetRotX = this.reducedMotion ? 0 : -this.pointerNdc.y * maxPitch;
        this.rotY = THREE.MathUtils.damp(this.rotY, targetRotY, 4.5, dt);
        this.rotX = THREE.MathUtils.damp(this.rotX, targetRotX, 4.5, dt);
        this.rootGroup.rotation.set(this.rotX, this.rotY, 0);

        // Smoothly decay pointer ripple when pointer stops moving
        this.pointerStrength = THREE.MathUtils.damp(
          this.pointerStrength,
          this.targetPointerStrength * 0.65,
          5.0,
          dt,
        );
        this.targetPointerStrength = THREE.MathUtils.damp(
          this.targetPointerStrength,
          0,
          2.8,
          dt,
        );

        this.syncUniforms();
        this.renderer.render(this.scene, this.camera);
      }

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = window.requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = window.requestAnimationFrame(tick);
    }
  }

  private disposeEyeMeshes() {
    if (this.particleMesh) {
      this.rootGroup.remove(this.particleMesh);
      this.particleMesh.geometry.dispose();
      this.particleMesh = null;
    }
    if (this.particleMaterial) {
      this.particleMaterial.dispose();
      this.particleMaterial = null;
    }
    if (this.photoMesh) {
      this.rootGroup.remove(this.photoMesh);
      this.photoMesh.geometry.dispose();
      this.photoMesh = null;
    }
    if (this.photoMaterial) {
      this.photoMaterial.dispose();
      this.photoMaterial = null;
    }
    if (this.photoTexture) {
      this.photoTexture.dispose();
      this.photoTexture = null;
    }
  }

  public dispose() {
    this.destroyed = true;
    window.cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerleave', this.handlePointerLeave);

    const domEl = this.renderer.domElement;
    domEl.removeEventListener('webglcontextlost', this.handleContextLost);
    domEl.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.disposeEyeMeshes();

    if (this.sparkMesh) {
      this.rootGroup.remove(this.sparkMesh);
      this.sparkMesh.geometry.dispose();
      this.sparkMesh = null;
    }
    if (this.sparkMaterial) {
      this.sparkMaterial.dispose();
      this.sparkMaterial = null;
    }

    this.renderer.dispose();
    if (domEl.parentNode === this.container) {
      this.container.removeChild(domEl);
    }
  }
}
