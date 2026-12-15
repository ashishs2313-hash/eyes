export const PARTICLE_VERTEX_SHADER = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec2 uPointer;
  uniform float uPointerStrength;
  uniform float uBaseSize;

  attribute vec3 aScatterPos;
  attribute vec3 aColor;
  attribute float aDelay;
  attribute float aEdgeMask;
  attribute vec3 aSeed;
  attribute float aEyeWeight;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vGlow;
  varying float vLocalP;

  float easeInOutCubic(float t) {
    return t < 0.5
      ? 4.0 * t * t * t
      : 1.0 - pow(-2.0 * t + 2.0, 3.0) / 2.0;
  }

  void main() {
    float activeSpan = max(0.15, 0.88 - aDelay);
    float rawP = clamp((uProgress - aDelay * 0.62) / activeSpan, 0.0, 1.0);
    float localP = easeInOutCubic(rawP);
    vLocalP = localP;

    // Flight envelope: 0 at start & finish, peaks strongly mid-convergence
    float flight = sin(localP * 3.14159265);
    float scatterFade = 1.0 - localP;

    // Interpolated baseline path from 3D scattered cloud to exact eye/skin pixel
    vec3 pos = mix(aScatterPos, position, localP);

    // Dual-vortex orbital swirl converging into the left and right eye centers
    float swirlDir = position.x < 0.0 ? 1.0 : -1.0;
    float swirlAngle = scatterFade * (3.1 + aSeed.x * 2.4) * swirlDir + uTime * (0.32 + aSeed.y * 0.25) * scatterFade;
    float c = cos(swirlAngle * 0.62);
    float s = sin(swirlAngle * 0.62);

    vec2 eyePivot = vec2(position.x < 0.0 ? -0.92 : 0.92, 0.0);
    vec2 rel = pos.xy - eyePivot;
    vec2 swirled = vec2(rel.x * c - rel.y * s, rel.x * s + rel.y * c);
    pos.xy = mix(pos.xy, eyePivot + swirled, flight * 0.78);

    // Organic curl-like harmonic turbulence during motion
    float phase = uTime * 1.15 + aSeed.z * 6.283185;
    vec3 curlOffset = vec3(
      sin(phase + aScatterPos.y * 1.4),
      cos(phase * 0.85 + aScatterPos.x * 1.2),
      sin(phase * 0.65 + aScatterPos.x * 0.9 - aScatterPos.y * 0.9)
    ) * (0.26 * flight + 0.08 * scatterFade);
    pos += curlOffset;

    // Subtle pointer ripple when user moves pointer across the settled image
    vec2 toPointer = pos.xy - uPointer;
    float pointerDist = length(toPointer);
    float rippleRadius = 0.65;
    float ripple = smoothstep(rippleRadius, 0.0, pointerDist) * uPointerStrength * smoothstep(0.5, 1.0, localP);
    if (pointerDist > 0.0001) {
      pos.xy += normalize(toPointer) * ripple * 0.14;
      pos.z += ripple * 0.24;
    }

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    // Fine luminous micro-particles in flight -> seamless handoff into sharp photograph
    float depthScale = 5.6 / max(1.5, -mvPosition.z);
    float inFlightBoost = 1.0 + flight * (0.72 + aSeed.y * 0.75) + ripple * 1.15;
    float settledScale = mix(1.0, 0.72, smoothstep(0.80, 0.96, uProgress));
    float sizeJitter = 0.78 + aSeed.x * 0.44;
    gl_PointSize = clamp(uBaseSize * depthScale * inFlightBoost * settledScale * sizeJitter * uPixelRatio, 1.15, 11.5);

    // Luminous warm stardust sheen while traveling -> exact natural photo sRGB at rest
    float glowFactor = clamp(flight * 0.88 + scatterFade * 0.35 + ripple * 0.7, 0.0, 1.0);
    vGlow = glowFactor;

    vec3 stardustTint = mix(vec3(1.0, 0.88, 0.78), vec3(1.0, 0.74, 0.78), aSeed.y * 0.42);
    vec3 liftedColor = mix(aColor, max(aColor * 1.32, stardustTint * (0.42 + 0.58 * aEyeWeight)), glowFactor * 0.56);
    vColor = mix(liftedColor, aColor, smoothstep(0.72, 0.94, localP));

    // Clean fade-in at t=0, organic vignette mask, and complete handoff to zero moire at t=1
    float entryAlpha = smoothstep(0.0, 0.06, uProgress + aSeed.x * 0.05);
    float photoHandoff = 1.0 - smoothstep(0.82, 0.985, uProgress);
    float sparkle = 0.82 + 0.18 * sin(uTime * 3.8 + aSeed.z * 24.0);
    vAlpha = entryAlpha * aEdgeMask * mix(sparkle, 1.0, localP) * clamp(photoHandoff + ripple * 0.9, 0.0, 1.0);
  }
`;

export const PARTICLE_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vGlow;
  varying float vLocalP;

  void main() {
    vec2 centered = gl_PointCoord - vec2(0.5);
    float r = length(centered);
    if (r > 0.5) discard;

    // Soft glowing stardust orb in flight -> crisp micro-grain as it locks in
    float softness = mix(0.02, 0.18, vLocalP);
    float core = 1.0 - smoothstep(softness, 0.5, r);
    float halo = exp(-r * r * 12.0) * vGlow * 0.52;

    vec3 finalColor = vColor + vec3(1.0, 0.92, 0.86) * halo * 0.58;
    float alpha = clamp((core + halo) * vAlpha, 0.0, 1.0);
    if (alpha < 0.01) discard;

    gl_FragColor = vec4(finalColor, alpha);
  }
`;

export const PHOTO_REVEAL_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const PHOTO_REVEAL_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uTexture;
  uniform float uProgress;
  uniform float uRevealOpacity;

  varying vec2 vUv;

  float organicVignette(vec2 uv) {
    vec2 n = (uv - 0.5) * 2.0;
    float dist = pow(pow(abs(n.x), 3.0) + pow(abs(n.y), 3.0), 1.0 / 3.0);
    return 1.0 - smoothstep(0.76, 0.995, dist);
  }

  void main() {
    if (uRevealOpacity <= 0.001) discard;

    vec4 tex = texture2D(uTexture, vUv);

    // Eye-first radial crystallization wave so photographic micro-detail
    // emerges organically from the two eyes outward to the surrounding skin.
    float dLeft = length((vUv - vec2(0.32, 0.46)) * vec2(1.15, 1.6));
    float dRight = length((vUv - vec2(0.69, 0.51)) * vec2(1.15, 1.6));
    float eyeDist = min(dLeft, dRight);
    float radialWave = smoothstep(eyeDist * 0.45, eyeDist * 0.45 + 0.35, uRevealOpacity * 1.25);

    float mask = organicVignette(vUv);
    float alpha = clamp(radialWave * uRevealOpacity * mask, 0.0, 1.0);
    if (alpha < 0.002) discard;

    gl_FragColor = vec4(tex.rgb, alpha);
  }
`;

export const SPARK_VERTEX_SHADER = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform float uPixelRatio;

  attribute vec3 aOrbitPos;
  attribute vec3 aSeed;

  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    float sparkActive = (1.0 - smoothstep(0.66, 0.94, uProgress)) * smoothstep(0.0, 0.07, uProgress);
    float angle = uTime * (0.48 + aSeed.x * 0.55) * (aSeed.y > 0.5 ? 1.0 : -1.0) + aSeed.z * 6.283185;
    float shrink = mix(1.0, 0.22, smoothstep(0.15, 0.85, uProgress));

    vec3 pos = aOrbitPos * shrink;
    float c = cos(angle);
    float s = sin(angle);
    pos.xy = vec2(pos.x * c - pos.y * s, pos.x * s + pos.y * c);
    pos.z += sin(uTime * 0.9 + aSeed.z * 12.0) * 0.35 * shrink;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = clamp((1.5 + aSeed.x * 2.5) * (5.5 / max(1.5, -mvPosition.z)) * uPixelRatio, 1.0, 7.0);

    vColor = mix(vec3(1.0, 0.86, 0.74), vec3(0.98, 0.70, 0.76), aSeed.y);
    float twinkle = 0.55 + 0.45 * sin(uTime * 4.5 + aSeed.z * 31.0);
    vAlpha = sparkActive * twinkle * 0.62;
  }
`;

export const SPARK_FRAGMENT_SHADER = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    float r = length(gl_PointCoord - vec2(0.5));
    if (r > 0.5) discard;
    float glow = exp(-r * r * 14.0);
    gl_FragColor = vec4(vColor, glow * vAlpha);
  }
`;
