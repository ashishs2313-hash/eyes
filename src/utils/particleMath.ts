export interface CropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface CropAdjustment {
  offsetX: number; // -0.25 to 0.25 relative to crop width
  offsetY: number; // -0.25 to 0.25 relative to crop height
  zoom: number; // 0.7 to 1.6
}

export const DEFAULT_CROP_ADJUSTMENT: CropAdjustment = {
  offsetX: 0,
  offsetY: 0,
  zoom: 1,
};

/**
 * Calibrated normalized bounding box for Amma's uploaded panoramic photograph
 * (`Screenshot_20261215_105725_Gallery_d3ba1f85.jpg`), tightly framing ONLY
 * both eyes, eyebrows, eyelids, and immediate under-eye skin while excluding
 * hair, upper forehead, nose tip, smile, orange pillar, and white window frame.
 */
export const AMMA_EYE_REGION_NORM = {
  x: 0.386,
  y: 0.5,
  width: 0.198,
  height: 0.385,
} as const;

export type AnimationPhase =
  | 'scattered'
  | 'converging'
  | 'forming'
  | 'crystallizing'
  | 'revealed';

export const ANIMATION_DURATION_SECONDS = 10.5;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Computes the exact pixel crop rectangle in source image coordinates.
 * Automatically uses the calibrated tight two-eye region for Amma's panoramic
 * upload (aspect >= 2.8), or centers an eye-strip crop for custom uploads.
 */
export function computeEyeCropRect(
  naturalWidth: number,
  naturalHeight: number,
  isDefaultAmmaPhoto: boolean,
  adjustment: CropAdjustment = DEFAULT_CROP_ADJUSTMENT,
): CropRect {
  const safeW = Math.max(1, naturalWidth);
  const safeH = Math.max(1, naturalHeight);
  const aspect = safeW / safeH;

  let baseX: number;
  let baseY: number;
  let baseW: number;
  let baseH: number;

  if (isDefaultAmmaPhoto && aspect >= 2.8) {
    baseX = AMMA_EYE_REGION_NORM.x * safeW;
    baseY = AMMA_EYE_REGION_NORM.y * safeH;
    baseW = AMMA_EYE_REGION_NORM.width * safeW;
    baseH = AMMA_EYE_REGION_NORM.height * safeH;
  } else if (aspect >= 2.0) {
    // Already a close-up eye strip — use the full strip with minor margin
    baseW = safeW;
    baseH = safeH;
    baseX = 0;
    baseY = 0;
  } else {
    // Standard portrait/photo upload: take a clean 2.35:1 horizontal eye strip
    baseW = safeW * 0.78;
    baseH = Math.min(safeH * 0.45, baseW / 2.35);
    baseX = (safeW - baseW) * 0.5;
    baseY = safeH * 0.28;
  }

  const zoom = clamp(adjustment.zoom, 0.7, 1.6);
  const zoomedW = clamp(baseW / zoom, 16, safeW);
  const zoomedH = clamp(baseH / zoom, 16, safeH);

  const centerX = baseX + baseW * 0.5 + adjustment.offsetX * baseW;
  const centerY = baseY + baseH * 0.5 + adjustment.offsetY * baseH;

  const sx = clamp(centerX - zoomedW * 0.5, 0, safeW - zoomedW);
  const sy = clamp(centerY - zoomedH * 0.5, 0, safeH - zoomedH);

  return {
    sx: Math.round(sx),
    sy: Math.round(sy),
    sw: Math.max(1, Math.round(zoomedW)),
    sh: Math.max(1, Math.round(zoomedH)),
  };
}

/**
 * Computes world-space plane dimensions that preserve the exact crop aspect
 * ratio and fit comfortably inside the camera's visible frustum on desktop and mobile.
 */
export function computePlaneDimensions(
  cropAspect: number,
  viewportAspect: number,
  cameraDistance: number,
  fovDegrees: number,
  fillRatio = 0.78,
): { width: number; height: number } {
  const safeCropAspect = Math.max(0.25, cropAspect);
  const safeViewportAspect = Math.max(0.25, viewportAspect);
  const fovRad = (fovDegrees * Math.PI) / 180;
  const frustumHeight = 2 * cameraDistance * Math.tan(fovRad * 0.5);
  const frustumWidth = frustumHeight * safeViewportAspect;

  const maxW = frustumWidth * fillRatio;
  const maxH = frustumHeight * fillRatio;

  let width = maxW;
  let height = width / safeCropAspect;

  if (height > maxH) {
    height = maxH;
    width = height * safeCropAspect;
  }

  return { width, height };
}

/**
 * Organic soft-feathered vignette mask so the close-up eye strip dissolves
 * smoothly into the solid black background with zero hard rectangular border
 * while keeping both eyes and eyebrows at full natural photographic brightness.
 * Coordinates u, v are in [0, 1].
 */
export function computeOrganicVignette(u: number, v: number): number {
  const nx = (u - 0.5) * 2; // -1..1
  const ny = (v - 0.5) * 2; // -1..1
  // Superellipse (p = 3.0) keeps both eyes and full eyebrows completely clear
  // while feathering the extreme outer perimeter cleanly into solid black.
  const dist = Math.pow(Math.pow(Math.abs(nx), 3.0) + Math.pow(Math.abs(ny), 3.0), 1 / 3.0);
  return 1 - smoothstep(0.76, 0.995, dist);
}

/**
 * Staggered convergence timing: particles near the two eye centers arrive first
 * so the eyes emerge out of swirling particles before the outer skin completes.
 */
export function computeEyePriorityDelay(u: number, v: number, jitter: number): number {
  const leftEyeDist = Math.hypot((u - 0.32) * 1.15, (v - 0.54) * 1.6);
  const rightEyeDist = Math.hypot((u - 0.69) * 1.15, (v - 0.49) * 1.6);
  const minEyeDist = Math.min(leftEyeDist, rightEyeDist);
  const radialDelay = clamp(minEyeDist * 0.42, 0, 0.34);
  return clamp(radialDelay + jitter * 0.14, 0, 0.46);
}

/**
 * Computes eased local arrival progress [0, 1] for a particle given global
 * timeline progress [0, 1] and its staggered delay [0, 0.46].
 */
export function computeParticleProgress(globalProgress: number, delay: number): number {
  const activeSpan = Math.max(0.15, 0.88 - delay);
  const raw = clamp((globalProgress - delay * 0.62) / activeSpan, 0, 1);
  // Cubic ease-in-out with gentle arrival deceleration
  return raw < 0.5
    ? 4 * raw * raw * raw
    : 1 - Math.pow(-2 * raw + 2, 3) / 2;
}

/**
 * Computes the opacity [0, 1] of the crisp photographic texture layer that
 * crystallizes seamlessly as particles finish locking into place.
 */
export function computePhotoRevealOpacity(globalProgress: number): number {
  return smoothstep(0.76, 0.97, globalProgress);
}

/**
 * Maps normalized progress [0, 1] to semantic animation phase for state attributes.
 */
export function getAnimationPhase(progress: number): AnimationPhase {
  if (progress < 0.12) return 'scattered';
  if (progress < 0.48) return 'converging';
  if (progress < 0.78) return 'forming';
  if (progress < 0.97) return 'crystallizing';
  return 'revealed';
}

/**
 * Advances normalized timeline progress deterministically by delta seconds.
 */
export function advanceTimeline(
  currentProgress: number,
  deltaSeconds: number,
  playing: boolean,
  speed = 1,
  durationSeconds = ANIMATION_DURATION_SECONDS,
): { progress: number; finished: boolean } {
  if (!playing) {
    return {
      progress: clamp(currentProgress, 0, 1),
      finished: currentProgress >= 1,
    };
  }
  const safeDelta = clamp(deltaSeconds, 0, 0.12);
  const next = clamp(currentProgress + (safeDelta * speed) / durationSeconds, 0, 1);
  return {
    progress: next,
    finished: next >= 1,
  };
}
