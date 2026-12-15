import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceTimeline,
  computeEyeCropRect,
  computeEyePriorityDelay,
  computeOrganicVignette,
  computeParticleProgress,
  computePhotoRevealOpacity,
  computePlaneDimensions,
  getAnimationPhase,
} from './particleMath';

test('computeEyeCropRect calibrates tight two-eye crop on panoramic Amma photo', () => {
  const rect = computeEyeCropRect(4600, 1000, true);
  assert.ok(rect.sx > 1600 && rect.sx < 1900);
  assert.ok(rect.sy >= 480 && rect.sy <= 530);
  assert.ok(rect.sw > 850 && rect.sw < 950);
  assert.ok(rect.sh > 350 && rect.sh < 410);
  const cropAspect = rect.sw / rect.sh;
  assert.ok(cropAspect > 2.1 && cropAspect < 2.6, `Unexpected crop aspect ${cropAspect}`);
});

test('computeEyeCropRect clamps zoom and pan safely within image bounds', () => {
  const rect = computeEyeCropRect(1200, 800, false, {
    offsetX: 0.9,
    offsetY: -0.9,
    zoom: 1.5,
  });
  assert.ok(rect.sx >= 0);
  assert.ok(rect.sy >= 0);
  assert.ok(rect.sx + rect.sw <= 1200);
  assert.ok(rect.sy + rect.sh <= 800);
});

test('computePlaneDimensions preserves exact crop aspect on desktop and mobile', () => {
  const cropAspect = 2.38;
  const desktop = computePlaneDimensions(cropAspect, 1440 / 900, 5.2, 42, 0.8);
  const mobile = computePlaneDimensions(cropAspect, 390 / 844, 5.2, 42, 0.9);
  assert.ok(Math.abs(desktop.width / desktop.height - cropAspect) < 1e-6);
  assert.ok(Math.abs(mobile.width / mobile.height - cropAspect) < 1e-6);
  assert.ok(mobile.width < desktop.width);
});

test('computeOrganicVignette keeps eye core opaque and feathers outer edges to zero', () => {
  assert.equal(computeOrganicVignette(0.5, 0.5), 1);
  assert.ok(computeOrganicVignette(0.32, 0.52) > 0.98);
  assert.ok(computeOrganicVignette(0.68, 0.50) > 0.98);
  assert.equal(computeOrganicVignette(0.0, 0.0), 0);
  assert.equal(computeOrganicVignette(1.0, 1.0), 0);
});

test('computeEyePriorityDelay prioritizes eye centers before outer perimeter skin', () => {
  const leftEyeDelay = computeEyePriorityDelay(0.32, 0.54, 0);
  const rightEyeDelay = computeEyePriorityDelay(0.69, 0.49, 0);
  const outerCornerDelay = computeEyePriorityDelay(0.04, 0.06, 0);
  assert.ok(leftEyeDelay < outerCornerDelay);
  assert.ok(rightEyeDelay < outerCornerDelay);
});

test('particle convergence and photo crystallization progress monotonically', () => {
  const p0 = computeParticleProgress(0, 0.1);
  const pMid = computeParticleProgress(0.5, 0.1);
  const p1 = computeParticleProgress(1, 0.1);
  assert.equal(p0, 0);
  assert.ok(pMid > 0.3 && pMid < 0.9);
  assert.equal(p1, 1);

  assert.equal(computePhotoRevealOpacity(0.5), 0);
  assert.ok(computePhotoRevealOpacity(0.88) > 0.4 && computePhotoRevealOpacity(0.88) < 0.8);
  assert.equal(computePhotoRevealOpacity(1.0), 1);
});

test('advanceTimeline steps smoothly and classifies phases accurately', () => {
  assert.equal(getAnimationPhase(0.04), 'scattered');
  assert.equal(getAnimationPhase(0.35), 'converging');
  assert.equal(getAnimationPhase(0.65), 'forming');
  assert.equal(getAnimationPhase(0.88), 'crystallizing');
  assert.equal(getAnimationPhase(1.0), 'revealed');

  const step1 = advanceTimeline(0, 0.05, true, 1, 10);
  assert.ok(Math.abs(step1.progress - 0.005) < 1e-6);
  assert.equal(step1.finished, false);

  const paused = advanceTimeline(0.4, 0.1, false, 1, 10);
  assert.equal(paused.progress, 0.4);

  const end = advanceTimeline(0.995, 0.1, true, 1, 10);
  assert.equal(end.progress, 1);
  assert.equal(end.finished, true);
});
