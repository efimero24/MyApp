// Shared 3D simplex noise (Ashima Arts / Stefan Gustavson)
const SIMPLEX_NOISE_GLSL = /* glsl */ `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

  vec3 i  = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);

  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);

  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;

  i = mod289(i);
  vec4 p = permute(permute(permute(
             i.z + vec4(0.0, i1.z, i2.z, 1.0))
           + i.y + vec4(0.0, i1.y, i2.y, 1.0))
           + i.x + vec4(0.0, i1.x, i2.x, 1.0));

  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;

  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);

  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);

  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);

  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);

  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));

  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);

  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;

  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

float fbm(vec3 p) {
  float value = 0.0;
  float amplitude = 0.5;
  float freq = 1.0;
  for (int i = 0; i < 4; i++) {
    value += amplitude * snoise(p * freq);
    freq *= 2.03;
    amplitude *= 0.5;
  }
  return value;
}
`;

// Shared palette cycle:
// - mode 0 (Strong Enough, untouched): morado -> turquesa -> violeta -> azul -> verde matrix
// - mode 1 (Believe): solo tonos de verde y azul turquesa
const CYCLE_PALETTE_GLSL = /* glsl */ `
void getCycleColors(float t, float paletteMode, out vec3 primaryTone, out vec3 secondaryTone, out vec3 brightAccent) {
  float cycle = mod(t * 0.16, 5.0);

  vec3 colMorado      = vec3(0.38, 0.08, 0.62);
  vec3 colTurquesa    = vec3(0.03, 0.48, 0.54);
  vec3 colVioleta     = vec3(0.48, 0.12, 0.76);
  vec3 colAzul        = vec3(0.05, 0.28, 0.78);
  vec3 colVerdeMatrix = vec3(0.03, 0.52, 0.16);

  vec3 accMorado      = vec3(0.86, 0.36, 1.00);
  vec3 accTurquesa    = vec3(0.14, 1.00, 0.96);
  vec3 accVioleta     = vec3(0.94, 0.42, 1.00);
  vec3 accAzul        = vec3(0.28, 0.72, 1.00);
  vec3 accVerdeMatrix = vec3(0.14, 1.00, 0.36);

  float idx = floor(cycle);
  float frac = smoothstep(0.0, 1.0, fract(cycle));

  vec3 p5, s5, a5;
  if (idx < 0.5) {
    p5 = mix(colMorado, colTurquesa, frac);
    s5 = mix(colVioleta, colAzul, frac);
    a5 = mix(accMorado, accTurquesa, frac);
  } else if (idx < 1.5) {
    p5 = mix(colTurquesa, colVioleta, frac);
    s5 = mix(colAzul, colVerdeMatrix, frac);
    a5 = mix(accTurquesa, accVioleta, frac);
  } else if (idx < 2.5) {
    p5 = mix(colVioleta, colAzul, frac);
    s5 = mix(colVerdeMatrix, colMorado, frac);
    a5 = mix(accVioleta, accAzul, frac);
  } else if (idx < 3.5) {
    p5 = mix(colAzul, colVerdeMatrix, frac);
    s5 = mix(colMorado, colTurquesa, frac);
    a5 = mix(accAzul, accVerdeMatrix, frac);
  } else {
    p5 = mix(colVerdeMatrix, colMorado, frac);
    s5 = mix(colTurquesa, colVioleta, frac);
    a5 = mix(accVerdeMatrix, accMorado, frac);
  }

  // Believe-only 4-stop lush green & turquoise-blue cycle
  float gtCycle = mod(t * 0.18, 4.0);
  float gtIdx = floor(gtCycle);
  float gtFrac = smoothstep(0.0, 1.0, fract(gtCycle));

  vec3 gMatrix   = vec3(0.02, 0.48, 0.16);
  vec3 gJade     = vec3(0.03, 0.56, 0.34);
  vec3 tTurq     = vec3(0.03, 0.48, 0.58);
  vec3 tOcean    = vec3(0.02, 0.38, 0.62);

  vec3 gaMatrix  = vec3(0.14, 1.00, 0.38);
  vec3 gaJade    = vec3(0.20, 1.00, 0.66);
  vec3 taTurq    = vec3(0.12, 0.98, 0.96);
  vec3 taOcean   = vec3(0.18, 0.88, 1.00);

  vec3 p2, s2, a2;
  if (gtIdx < 0.5) {
    p2 = mix(gMatrix, tTurq, gtFrac);
    s2 = mix(gJade, tOcean, gtFrac);
    a2 = mix(gaMatrix, taTurq, gtFrac);
  } else if (gtIdx < 1.5) {
    p2 = mix(tTurq, gJade, gtFrac);
    s2 = mix(tOcean, gMatrix, gtFrac);
    a2 = mix(taTurq, gaJade, gtFrac);
  } else if (gtIdx < 2.5) {
    p2 = mix(gJade, tOcean, gtFrac);
    s2 = mix(gMatrix, tTurq, gtFrac);
    a2 = mix(gaJade, taOcean, gtFrac);
  } else {
    p2 = mix(tOcean, gMatrix, gtFrac);
    s2 = mix(tTurq, gJade, gtFrac);
    a2 = mix(taOcean, gaMatrix, gtFrac);
  }

  primaryTone   = mix(p5, p2, paletteMode);
  secondaryTone = mix(s5, s2, paletteMode);
  brightAccent  = mix(a5, a2, paletteMode);
}
`;

// ---------------------------------------------------------------------------
// 1. Animated Ambient Backdrop Shader (full-screen domain-warped fluid field)
// ---------------------------------------------------------------------------
export const backdropVertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.9999, 1.0);
  }
`;

export const backdropFragmentShader = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform vec2 uResolution;
  uniform vec2 uPointer;
  uniform float uInputLevel;
  uniform float uOutputLevel;
  uniform float uListeningMix;
  uniform float uSpeakingMix;
  uniform float uThinkingMix;
  uniform vec3 uSpeakColorA;
  uniform vec3 uSpeakColorB;
  uniform float uPaletteMode;

  varying vec2 vUv;

  ${SIMPLEX_NOISE_GLSL}
  ${CYCLE_PALETTE_GLSL}

  void main() {
    vec2 aspect = vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
    vec2 p = (vUv - 0.5) * aspect;
    vec2 pointerShift = uPointer * 0.05;
    vec2 q = p - pointerShift;

    float slowT = uTime * 0.055;
    float energy = clamp(uInputLevel * 0.85 + uOutputLevel * 1.15, 0.0, 1.6);

    vec3 sampleCoord = vec3(q * 0.85, slowT);
    float warpA = fbm(sampleCoord + vec3(0.0, slowT * 0.7, 1.3));
    float warpB = fbm(sampleCoord + vec3(warpA * 1.35 + 2.4, -warpA * 0.9, slowT * 0.4));
    float field = fbm(sampleCoord + vec3(warpB * 1.2, warpA * 0.8, 3.1));

    float ridge = smoothstep(-0.4, 0.7, field);
    float drift = smoothstep(-0.2, 0.65, warpB);

    vec3 primaryTone;
    vec3 secondaryTone;
    vec3 brightAccent;
    getCycleColors(uTime, uPaletteMode, primaryTone, secondaryTone, brightAccent);

    vec3 deepVoid = primaryTone * 0.24;
    vec3 midTone = mix(primaryTone, secondaryTone, 0.38) * 0.72;
    vec3 ribbonMist = mix(secondaryTone, primaryTone, drift) * 0.96;

    vec3 listenGlow = vec3(0.04, 0.46, 0.52);
    vec3 thinkGlow = mix(vec3(0.36, 0.14, 0.62), vec3(0.04, 0.54, 0.42), uPaletteMode);
    vec3 speakGlow = mix(uSpeakColorA, uSpeakColorB, smoothstep(0.15, 0.85, drift)) * 0.38;

    vec3 color = mix(deepVoid, midTone, ridge * 0.92);
    color = mix(color, ribbonMist, drift * 0.54);

    float dist = length(q * vec2(0.86, 1.0));
    float centerBloom = exp(-dist * dist * 2.1);
    float coreTunnel = exp(-dist * dist * 6.8);
    float wideBloom = exp(-dist * dist * 0.62);

    vec3 activeSpill = mix(brightAccent * 0.66, listenGlow, uListeningMix * 0.38);
    activeSpill = mix(activeSpill, thinkGlow, uThinkingMix * 0.42);
    activeSpill = mix(activeSpill, speakGlow, uSpeakingMix * 0.35);

    color += activeSpill * centerBloom * (0.58 + energy * 0.54 + uThinkingMix * 0.12);
    color += mix(brightAccent, vec3(1.0), 0.22) * coreTunnel * (0.44 + energy * 0.28);
    color += primaryTone * wideBloom * (0.28 + energy * 0.18);

    // Subtle saturation boost for lush vibrant backdrop hues
    float bgLum = dot(color, vec3(0.299, 0.587, 0.114));
    color = mix(vec3(bgLum), color, 1.18);

    float vignette = 1.0 - smoothstep(0.48, 1.62, length(p * vec2(0.92, 1.05)));
    color *= mix(0.60, 1.0, vignette);

    float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    color += (grain - 0.5) * (1.0 / 255.0);

    gl_FragColor = vec4(color, 1.0);
  }
`;

// ---------------------------------------------------------------------------
// 1b. Subtle Sunray Burst Halo behind Cher (softens contrast with dark backdrop)
// ---------------------------------------------------------------------------
export const sunrayVertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const sunrayFragmentShader = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uEnergy;
  uniform float uSpeakingMix;
  uniform float uListeningMix;
  uniform float uThinkingMix;
  uniform vec3 uSpeakColorA;
  uniform vec3 uSpeakColorB;
  uniform float uPaletteMode;

  varying vec2 vUv;

  ${SIMPLEX_NOISE_GLSL}

  void main() {
    vec2 p = (vUv - 0.5) * 2.0; // -1..1
    float r = length(p);
    if (r > 1.0) discard;

    float angle = atan(p.y, p.x);

    // Gentle soft inner glow right behind Cher's hair/face edge (portrait radius ~= 0.54 of this plane)
    float innerHalo = exp(-pow(max(0.0, r - 0.42) / 0.28, 1.85));
    // Outer soft diffusion fading cleanly to zero before quad edges
    float outerFade = (1.0 - smoothstep(0.46, 0.99, r)) * smoothstep(0.18, 0.46, r);

    // Multi-layered delicate sunlit shafts slowly rotating like warm afternoon rays
    float rotA = angle + uTime * 0.045;
    float rotB = angle - uTime * 0.028;
    float shaftA = pow(0.5 + 0.5 * sin(rotA * 12.0), 4.5);
    float shaftB = pow(0.5 + 0.5 * sin(rotB * 19.0 + 1.3), 5.5);
    float shaftC = pow(0.5 + 0.5 * sin(rotA * 7.0 + 2.6), 3.2);
    float shimmer = 0.85 + 0.15 * snoise(vec3(cos(angle) * 2.2, sin(angle) * 2.2, uTime * 0.22));

    float rays = (shaftA * 0.48 + shaftB * 0.34 + shaftC * 0.38) * shimmer;

    // Warm champagne-gold sunlit tint for Strong Enough; cool aqua-mint breeze for Believe
    vec3 sunCore = mix(vec3(1.00, 0.95, 0.84), vec3(0.84, 1.00, 0.94), uPaletteMode * 0.65);
    vec3 sunGold = mix(vec3(0.98, 0.84, 0.62), vec3(0.32, 0.92, 0.78), uPaletteMode * 0.65);
    vec3 tint = mix(sunGold, sunCore, exp(-r * 2.1));
    tint = mix(tint, mix(uSpeakColorA, uSpeakColorB, 0.45), uSpeakingMix * 0.16);
    tint = mix(tint, vec3(0.84, 0.95, 1.0), uListeningMix * 0.12);
    tint = mix(tint, mix(vec3(0.92, 0.84, 1.0), vec3(0.56, 0.96, 0.86), uPaletteMode), uThinkingMix * 0.14);

    // Delicate, airy intensity — softens contrast without turning into a harsh neon halo
    float energyBoost = 1.0 + uEnergy * 0.18;
    float baseCushion = innerHalo * (0.20 + uSpeakingMix * 0.05) * (1.0 - smoothstep(0.68, 0.99, r));
    float rayGlow = rays * outerFade * exp(-max(0.0, r - 0.38) * 2.1) * 0.22;

    float intensity = (baseCushion + rayGlow) * energyBoost;
    gl_FragColor = vec4(tint * intensity, clamp(intensity, 0.0, 0.65));
  }
`;

// ---------------------------------------------------------------------------
// 2. Living Portrait Avatar Shader (lip-sync, blink, wink, gaze, brows, smile, laugh, yawn)
// ---------------------------------------------------------------------------
export const avatarVertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uOutLow;
  uniform float uOutMid;
  uniform float uInLow;
  uniform float uYawn;

  varying vec2 vUv;

  void main() {
    vUv = uv;
    float chestBreath = sin(uTime * 1.15) * 0.011 + uYawn * 0.028;
    float breath = 1.0 + chestBreath + uOutLow * 0.036 + uInLow * 0.018 + uOutMid * 0.016;
    vec3 p = position * breath;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

export const avatarFragmentShader = /* glsl */ `
  precision highp float;

  uniform sampler2D uTexture;
  uniform float uHasTexture;
  uniform float uImgAspect;
  uniform float uPlaneAspect;
  uniform vec2 uImgSize;
  uniform vec2 uFaceCenter;
  uniform float uZoomY;
  uniform vec2 uMouthCenterPx;
  uniform float uMouthScale;
  uniform float uTiltCos;
  uniform float uTiltSin;
  uniform float uSeamOffset;
  uniform vec2 uEyeLeftPx;
  uniform vec2 uEyeRightPx;
  uniform vec2 uEyeRadiusPx;
  uniform float uBrowLiftPx;
  uniform vec3 uSpeakColorA;
  uniform vec3 uSpeakColorB;
  uniform float uTime;
  uniform float uInLevel;
  uniform float uOutLow;
  uniform float uOutMid;
  uniform float uOutHigh;
  uniform float uMouthOpen;
  uniform float uMouthWide;
  uniform float uLipRound;
  uniform float uSibilance;
  uniform float uBlinkLeft;
  uniform float uBlinkRight;
  uniform vec2 uGaze;
  uniform float uBrowRaise;
  uniform float uBrowAsym;
  uniform float uHappySquint;
  uniform float uSmile;
  uniform float uYawn;
  uniform float uListeningMix;
  uniform float uSpeakingMix;
  uniform float uThinkingMix;
  // Live appearance controls (always preserves Cher's exact face & features)
  uniform sampler2D uHairMaskTex;
  uniform float uHasHairMask;
  uniform float uHasHairCrystals;
  uniform float uMouthPreOpen;
  uniform float uTallMask;
  uniform float uHairBreeze;
  uniform vec3 uHairColor;
  uniform float uHairMix;
  uniform vec2 uIrisLeftPx;
  uniform vec2 uIrisRightPx;
  uniform float uIrisRadiusPx;
  uniform vec3 uEyeColor;
  uniform float uEyeMix;
  uniform vec3 uLipColor;
  uniform float uLipMix;

  varying vec2 vUv;

  ${SIMPLEX_NOISE_GLSL}

  // Soft 4-point twinkling diamond star glint for hairpins/crystals
  float crystalGlint(vec2 uv, vec2 center, float size, float phase, float t) {
    vec2 d = (uv - center) / vec2(size * 0.56, size);
    float dist = length(d);
    if (dist > 2.2) return 0.0;
    float twinkle = pow(max(0.0, 0.5 + 0.5 * sin(t * 2.1 + phase)), 3.2);
    float core = exp(-dist * dist * 18.0);
    float spikeH = exp(-abs(d.y) * 14.0) * exp(-abs(d.x) * 2.6);
    float spikeV = exp(-abs(d.x) * 14.0) * exp(-abs(d.y) * 2.6);
    return (core * 0.95 + (spikeH + spikeV) * 0.42) * twinkle;
  }

  vec2 toEyeLocal(vec2 imgPx, vec2 center) {
    vec2 ep = imgPx - center;
    return vec2(
      uTiltCos * ep.x - uTiltSin * ep.y,
      uTiltSin * ep.x + uTiltCos * ep.y
    );
  }

  vec2 fromEyeLocal(vec2 local, vec2 center) {
    vec2 ep = vec2(
      uTiltCos * local.x + uTiltSin * local.y,
      -uTiltSin * local.x + uTiltCos * local.y
    );
    return ep + center;
  }

  // Applies subtle iris gaze shift inside the open eye aperture, eyebrow raise/furrow, wink & Duchenne happy squint
  void applyEyeAndBrowWarp(
    vec2 baseImgPx,
    vec2 eyeCenter,
    float eyeBlink,
    float browOffset,
    inout vec2 sampleImgPx,
    inout float lidAlpha,
    inout vec3 lidColor,
    inout float browAO
  ) {
    vec2 rPx = max(uEyeRadiusPx, vec2(4.0));
    vec2 local = toEyeLocal(baseImgPx, eyeCenter);
    vec2 n = local / rPx;
    float d2 = dot(n, n);

    // Subtle iris gaze shift only deep inside open eye (never stretches lids/corners)
    if (d2 < 1.25) {
      float openFactor = 1.0 - smoothstep(0.15, 0.72, eyeBlink);
      float gazeMask = exp(-d2 * 2.5) * openFactor;
      vec2 shifted = fromEyeLocal(local - uGaze * rPx * vec2(0.19, 0.24) * gazeMask, eyeCenter);
      sampleImgPx += (shifted - baseImgPx);
    }

    // Expressive eyebrow raise / asymmetric lift / knit furrow above eye center
    vec2 browCenter = vec2(0.0, uBrowLiftPx);
    vec2 bn = (local - browCenter) / vec2(rPx.x * 1.55, max(uBrowLiftPx * 0.78, 9.0));
    float bd2 = dot(bn, bn);
    if (bd2 < 2.1) {
      float browWeight = exp(-bd2 * 1.65);
      float effectiveBrow = clamp(uBrowRaise + browOffset, -0.85, 1.15);
      float liftShift = effectiveBrow * (uBrowLiftPx * 0.36) * browWeight;
      vec2 browShifted = fromEyeLocal(local - vec2(0.0, liftShift), eyeCenter);
      sampleImgPx += (browShifted - baseImgPx);
      // Distinct inner-brow furrow shadow when frowning/thinking
      browAO = max(browAO, max(0.0, -effectiveBrow) * browWeight * 0.16);
    }

    // Authentic happy lower-eyelid crinkle/lift during smile & laugh (Duchenne smile)
    float happyLift = clamp(uHappySquint, 0.0, 1.0);
    if (happyLift > 0.01 && abs(n.x) < 1.35 && n.y > -1.7 && n.y < 0.2) {
      float cheekWeight = exp(-dot((n - vec2(0.0, -0.95)) / vec2(1.15, 0.65), (n - vec2(0.0, -0.95)) / vec2(1.15, 0.65)) * 1.4);
      vec2 squintShift = fromEyeLocal(local - vec2(0.0, happyLift * rPx.y * 0.42 * cheekWeight), eyeCenter);
      sampleImgPx += (squintShift - baseImgPx);
    }

    // Organic descending upper eyelid + gentle lower lid lift using real portrait skin tone
    float blink = clamp(max(eyeBlink, happyLift * 0.18), 0.0, 1.0);
    if (blink > 0.01 && abs(n.x) < 1.12 && n.y > -1.3 && n.y < 1.45) {
      float nx = clamp(n.x, -1.0, 1.0);
      float archX = pow(max(0.0, 1.0 - nx * nx), 0.68);
      float horizFade = smoothstep(1.10, 0.72, abs(n.x));

      float eyeTop = 1.02 * archX;
      float eyeBot = -0.88 * archX;

      float upperEdge = mix(eyeTop + 0.08, -0.52 * archX, blink);
      float lowerEdge = mix(eyeBot - 0.08, -0.44 * archX, clamp(blink + happyLift * 0.28, 0.0, 1.0));

      // Upper lid coverage sweeping down from above the eye crease
      float upperMask =
        smoothstep(upperEdge - 0.14, upperEdge + 0.14, n.y) *
        (1.0 - smoothstep(eyeTop + 0.22, eyeTop + 0.62, n.y)) *
        horizFade;

      // Subtle lower lid rise (noticeable during drowsy yawn squint & joyful laughing)
      float lowerMask =
        smoothstep(lowerEdge + 0.14, lowerEdge - 0.14, n.y) *
        (1.0 - smoothstep(eyeBot - 0.18, eyeBot - 0.56, n.y)) *
        horizFade *
        smoothstep(0.08, 0.45, clamp(blink + happyLift * 0.22, 0.0, 1.0));

      float mask = clamp(max(upperMask, lowerMask), 0.0, 1.0);
      if (mask > 0.001) {
        // Sample clean matching skin tone from right above the eye crease
        vec2 upperSkinLocal = vec2(
          local.x,
          rPx.y * (1.28 + max(0.0, (eyeTop - n.y) * 0.24))
        );
        vec2 upperSkinUv = clamp(fromEyeLocal(upperSkinLocal, eyeCenter) / uImgSize, 0.001, 0.999);
        vec3 upperSkinCol = texture2D(uTexture, upperSkinUv).rgb;

        // Slightly deeper crease tone along the lid dome for natural 3D eyelid curvature
        float domeShade = mix(0.84, 1.02, smoothstep(upperEdge, eyeTop + 0.35, n.y));
        vec3 col = upperSkinCol * domeShade;

        // Sample under-eye skin for rising lower lid
        if (lowerMask > upperMask * 0.9) {
          vec2 lowerSkinLocal = vec2(local.x, -rPx.y * 1.24);
          vec2 lowerSkinUv = clamp(fromEyeLocal(lowerSkinLocal, eyeCenter) / uImgSize, 0.001, 0.999);
          col = texture2D(uTexture, lowerSkinUv).rgb * 0.94;
        }

        // Delicate dark curved eyelash seam tracking the closing upper lid edge
        float lashDist = abs(n.y - upperEdge);
        float lashStrength =
          exp(-pow(lashDist / 0.17, 2.0)) *
          horizFade *
          smoothstep(0.14, 0.58, blink);
        vec3 lashTint = col * vec3(0.24, 0.18, 0.16);
        col = mix(col, lashTint, lashStrength * 0.88);

        // Soft inner-corner shadow so closed eyes sit recessed in socket
        float socketAO = mix(0.82, 1.0, smoothstep(0.95, 0.35, abs(nx)));
        col *= socketAO;

        if (mask > lidAlpha) {
          lidAlpha = mask;
          lidColor = col;
        }
      }
    }
  }

  void main() {
    vec2 centered = vUv - 0.5;
    float aspect = max(uImgAspect, 0.1);
    float pAspect = max(uPlaneAspect, 0.1);

    // Organic, non-uniform feathered portrait silhouette (dissolves smoothly into vivid matrix)
    // Strong Enough (uTallMask=0) widened softly on top & sides to reveal more crown and cascading hair;
    // Believe (uTallMask=1) keeps its exact full headdress & neck framing untouched.
    vec2 q = centered * mix(vec2(1.82, 1.90), vec2(1.94, 1.88), uTallMask);
    float n1 = snoise(vec3(q * 2.35, uTime * 0.055));
    float n2 = snoise(vec3(q * 4.8 + vec2(3.1, -1.9), uTime * 0.08));
    float edgeNoise = n1 * 0.13 + n2 * 0.052;

    // Slight soft shoulder/hair taper near top & bottom (never a rigid uniform oval)
    float vertShape = pow(max(abs(q.y), 0.0001), 2.15) * (q.y < 0.0 ? mix(0.90, 1.08, uTallMask) : 1.02);
    float horizScale = mix(0.95, 1.10, smoothstep(-0.2, 0.85, -q.y));
    float horizShape = pow(max(abs(q.x * horizScale), 0.0001), 2.35);
    float organicDist = pow(max(0.0001, horizShape + vertShape), 0.46) + edgeNoise;

    float portraitMask = 1.0 - smoothstep(mix(0.67, 0.66, uTallMask), mix(1.03, 1.04, uTallMask), organicDist);
    // Preserve full upper hair/crown AND more graceful neck & lower hair at bottom
    portraitMask *= smoothstep(-0.50, mix(-0.37, -0.34, uTallMask), centered.y + n1 * 0.042);
    portraitMask *= 1.0 - smoothstep(mix(0.40, 0.41, uTallMask), 0.50, centered.y + n2 * 0.032);
    if (portraitMask <= 0.002) discard;

    float r = length(centered);

    // Distortion-free UV mapping accounting for the taller portrait plane aspect
    float zoomY = uZoomY;
    float zoomX = zoomY * (pAspect / aspect);

    float nod =
      sin(uTime * 2.1) * 0.0022 * (0.18 + uSpeakingMix * 0.82) -
      uMouthOpen * 0.0032 -
      uYawn * 0.0075;
    float sway =
      sin(uTime * 1.15) * 0.0016 * (0.2 + uSpeakingMix * 0.55) +
      uThinkingMix * sin(uTime * 0.7) * 0.002;

    vec2 baseUv = vec2(
      (centered.x + sway) * zoomX + uFaceCenter.x,
      (centered.y + nod) * zoomY + uFaceCenter.y
    );

    // -----------------------------------------------------------------------
    // Eyes, gaze & eyebrow micro-expressions
    // -----------------------------------------------------------------------
    vec2 baseImgPx = baseUv * uImgSize;
    vec2 warpImgPx = baseImgPx;
    float lidAlpha = 0.0;
    vec3 lidColor = vec3(0.0);
    float browAO = 0.0;

    applyEyeAndBrowWarp(baseImgPx, uEyeLeftPx, uBlinkLeft, -uBrowAsym, warpImgPx, lidAlpha, lidColor, browAO);
    applyEyeAndBrowWarp(baseImgPx, uEyeRightPx, uBlinkRight, uBrowAsym, warpImgPx, lidAlpha, lidColor, browAO);

    // -----------------------------------------------------------------------
    // Scale-independent anatomical mouth, smile & jaw rig
    // -----------------------------------------------------------------------
    float mScale = max(uMouthScale, 0.1);
    vec2 dPx = (warpImgPx - uMouthCenterPx) / mScale;
    vec2 m = vec2(
      uTiltCos * dPx.x - uTiltSin * dPx.y,
      uTiltSin * dPx.x + uTiltCos * dPx.y
    );

    float seamY = 0.00042 * m.x * m.x + uSeamOffset;
    float my = m.y - seamY;

    float open = clamp(uMouthOpen, 0.0, 1.0);
    float wide = clamp(uMouthWide, -1.0, 1.0);
    float roundAmt = clamp(uLipRound, 0.0, 1.0);
    float sib = clamp(uSibilance, 0.0, 1.0);
    float smile = clamp(uSmile, 0.0, 1.0);
    float yawn = clamp(uYawn, 0.0, 1.0);

    // Clear upward corner lift when smiling or laughing (disabled during yawn)
    float effSmile = smile * (1.0 - yawn);
    float cornerMask = smoothstep(26.0, 92.0, abs(m.x)) * exp(-(my * my) / (64.0 * 64.0));
    float smileLiftPx = effSmile * 11.2 * cornerMask;

    float halfW = 73.0 + wide * 14.0 + effSmile * 12.5 - roundAmt * 14.0 - yawn * 16.0 - open * 4.0;
    float normX = abs(m.x) / max(halfW, 1.0);
    float arch = pow(max(0.0, 1.0 - normX * normX), 0.72);
    float topOpenPx = open * (7.2 + roundAmt * 2.8 + sib * 1.4 + yawn * 7.0) * arch;
    float botOpenPx = open * (25.0 + roundAmt * 4.5 + yawn * 18.0 - wide * 2.0) * arch;

    float cornerField = exp(-(m.x * m.x) / (118.0 * 118.0)) * exp(-(my * my) / (72.0 * 72.0));
    float widthScale = 1.0 - (wide * 0.075 + effSmile * 0.075 - roundAmt * 0.11 - yawn * 0.14) * cornerField;

    float jawMaskX = smoothstep(195.0, 62.0, abs(m.x));
    float jawMaskY = smoothstep(-255.0, -45.0, my) * (1.0 - smoothstep(-10.0, 14.0, my));
    float chinDropPx = open * (19.0 + yawn * 14.0) * jawMaskX * jawMaskY;
    float lowerLipSplitPx = botOpenPx * smoothstep(-140.0, -24.0, my) * smoothstep(2.0, -1.0, my);
    float totalLowerShift = max(chinDropPx, lowerLipSplitPx);

    float upperMaskX = smoothstep(128.0, 38.0, abs(m.x));
    float upperMaskY = smoothstep(62.0, 8.0, my) * smoothstep(-2.0, 2.0, my);
    float totalUpperLift = (topOpenPx * 0.92 + open * 2.8 * upperMaskY) * upperMaskX;

    vec2 mSample = m;
    mSample.x *= widthScale;
    float isBelowSeam = smoothstep(1.5, -1.5, my);
    float isAboveSeam = 1.0 - isBelowSeam;
    mSample.y += isBelowSeam * totalLowerShift;
    mSample.y -= isAboveSeam * totalUpperLift;
    mSample.y -= smileLiftPx;

    vec2 dSamplePx = vec2(
      uTiltCos * mSample.x + uTiltSin * mSample.y,
      -uTiltSin * mSample.x + uTiltCos * mSample.y
    ) * mScale;
    vec2 texUv = clamp((dSamplePx + uMouthCenterPx) / uImgSize, 0.001, 0.999);

    // Layered organic hair breeze flowing ONLY through loose hair strands, bangs tips & filaments
    // (forehead, brows, eyes, nose, cheeks, lips, chin & neck stay 100% razor-sharp and motionless)
    if (uHairBreeze > 0.005) {
      // --- 1) Strong Enough mask (uTallMask ≈ 0): face y_web=0.40..0.835, x_center≈0.525 ---
      float seJawTaper = mix(0.70, 1.0, smoothstep(0.39, 0.62, texUv.y));
      vec2 seFaceEll = (texUv - vec2(0.525, 0.618)) / vec2(0.305 * seJawTaper, 0.218);
      float seOutsideFace = smoothstep(0.92, 1.18, length(seFaceEll));

      // Lock center forehead skin right under platinum bangs (y_web 0.72..0.842)
      float seForeheadLock =
        (1.0 - smoothstep(0.20, 0.29, abs(texUv.x - 0.515))) *
        smoothstep(0.70, 0.76, texUv.y) *
        (1.0 - smoothstep(0.835, 0.865, texUv.y));

      // Lock neck & upper chest skin below chin (y_web < 0.435)
      float seNeckHalfW = mix(0.275, 0.345, smoothstep(0.34, 0.04, texUv.y));
      float seNeckZone = smoothstep(0.455, 0.375, texUv.y);
      float seNeckCore = 1.0 - smoothstep(seNeckHalfW - 0.03, seNeckHalfW + 0.06, abs(texUv.x - 0.515));
      float seOutsideNeck = 1.0 - seNeckZone * seNeckCore;

      // Zone weighting for Strong Enough: outer cascading side locks + delicate upper bangs/crown tips
      float seSideReach = smoothstep(0.25, 0.44, abs(texUv.x - 0.52));
      float seCrownZone = smoothstep(0.845, 0.945, texUv.y);
      float seLowerTips = mix(0.72, 1.25, smoothstep(0.74, 0.14, texUv.y));
      float seHairTexMask = uHasHairMask > 0.5
        ? smoothstep(0.10, 0.52, texture2D(uHairMaskTex, texUv).r)
        : 1.0;
      float seZoneWeight = max(seSideReach * seLowerTips, seCrownZone * (0.48 + seSideReach * 0.45));
      float seBreezeMask =
        seOutsideFace * seOutsideNeck * (1.0 - seForeheadLock) * seHairTexMask * seZoneWeight;

      // --- 2) Believe mask (uTallMask ≈ 1): face y_web=0.32..0.695, x_center≈0.502 ---
      float bvJawTaper = mix(0.72, 1.0, smoothstep(0.32, 0.54, texUv.y));
      vec2 bvFaceEll = (texUv - vec2(0.502, 0.512)) / vec2(0.258 * bvJawTaper, 0.194);
      float bvOutsideFace = smoothstep(0.95, 1.20, length(bvFaceEll));

      // Lock center forehead skin strictly below dark crimson bangs fringe (y_web 0.60..0.706)
      float bvForeheadLock =
        (1.0 - smoothstep(0.19, 0.275, abs(texUv.x - 0.502))) *
        smoothstep(0.59, 0.64, texUv.y) *
        (1.0 - smoothstep(0.698, 0.728, texUv.y));

      // Lock neck & collarbone skin below chin (y_web < 0.355)
      float bvNeckHalfW = mix(0.220, 0.305, smoothstep(0.24, 0.02, texUv.y));
      float bvNeckZone = smoothstep(0.365, 0.295, texUv.y);
      float bvNeckCore = 1.0 - smoothstep(bvNeckHalfW - 0.025, bvNeckHalfW + 0.06, abs(texUv.x - 0.502));
      float bvOutsideNeck = 1.0 - bvNeckZone * bvNeckCore;

      // Zone weighting for Believe:
      //  a) loose outer dark-crimson side hair & side tubes
      //  b) upper silver-blue headdress crown & outward-arching filaments
      //  c) delicate whisper along upper bangs fringe (above y_web=0.715)
      float bvSideReach = smoothstep(0.225, 0.42, abs(texUv.x - 0.502));
      float bvCrownZone = smoothstep(0.74, 0.91, texUv.y);
      float bvBangsTips = smoothstep(0.710, 0.755, texUv.y) * (1.0 - smoothstep(0.825, 0.875, texUv.y));
      float bvLowerTips = mix(0.70, 1.28, smoothstep(0.66, 0.12, texUv.y));
      float bvHairWeight = bvSideReach * bvLowerTips;
      float bvFilamentWeight = bvCrownZone * (0.42 + bvSideReach * 0.78);
      float bvZoneWeight = max(max(bvHairWeight, bvFilamentWeight), bvBangsTips * 0.40);
      float bvBreezeMask =
        bvOutsideFace * bvOutsideNeck * (1.0 - bvForeheadLock) * bvZoneWeight;

      float isBelieve = smoothstep(0.15, 0.85, uTallMask);
      float breezeMask = mix(seBreezeMask, bvBreezeMask, isBelieve) * uHairBreeze;

      if (breezeMask > 0.003) {
        // Slow, calming, asymmetric wind envelope (gentle swells & quiet rests, zero jitter)
        float envA = 0.54 + 0.30 * sin(uTime * 0.44) + 0.16 * sin(uTime * 0.89 + 1.9);
        float envB = 0.52 + 0.32 * sin(uTime * 0.35 + 2.4) + 0.16 * cos(uTime * 0.76 - 0.7);

        // Layer 1: Broad silky curtain wave sweeping gently across sides & crown
        float sideSign = sign(texUv.x - 0.502);
        float broadSwayX = sin(uTime * 0.72 - texUv.y * 3.6 + texUv.x * 2.5) * envA;
        float broadSwayY = cos(uTime * 0.56 - texUv.x * 3.2 + texUv.y * 2.0) * envB;

        // Layer 2: Anisotropic vertical-strand/mechon noise (high X freq, low Y freq)
        // so individual locks glide together smoothly as separate silky ribbons
        float lockA = snoise(vec3(texUv.x * 13.0 - uTime * 0.11, texUv.y * 2.2, uTime * 0.21));
        float lockB = snoise(vec3(texUv.x * 21.5 + 3.7 + uTime * 0.09, texUv.y * 3.3, uTime * 0.28));

        // Layer 3: Asynchronous outer edge, bangs tip & silver-filament drift
        float tipPhase = texUv.x * 9.2 + texUv.y * 5.8 + sideSign * 1.1;
        float tipWaveX =
          sin(uTime * 1.08 + tipPhase) * 0.52 +
          snoise(vec3(texUv * vec2(17.0, 8.5), uTime * 0.36 + 5.2)) * 0.48;
        float tipWaveY = cos(uTime * 0.86 + tipPhase * 0.78) * 0.5 + 0.5 * lockB;

        // Emphasize airy filament sway on Believe's upper silver tubes without pulling bangs skin
        float filamentBoost = isBelieve * smoothstep(0.76, 0.94, texUv.y) * 0.28;
        float edgeTipMask = smoothstep(0.28, 0.92, max(
          mix(seSideReach, bvSideReach, isBelieve),
          mix(seCrownZone, bvCrownZone, isBelieve)
        ));

        float dx =
          (broadSwayX * 0.0026 +
           lockA * 0.0031 +
           lockB * 0.0014 +
           tipWaveX * (0.0022 + filamentBoost * 0.004) * edgeTipMask) * envA;

        float dy =
          (broadSwayY * 0.0009 +
           tipWaveY * (0.0012 + filamentBoost * 0.0022) * edgeTipMask) * envB;

        // Subtle calm horizontal pull bias from left/right outer edges so strands breathe organically
        vec2 breezeOffset = vec2(dx, dy);
        // Double-safety clamp so no edge pixel can ever jump or warp sharply
        breezeOffset = clamp(breezeOffset, vec2(-0.011, -0.004), vec2(0.011, 0.004));
        texUv = clamp(texUv + breezeOffset * clamp(breezeMask, 0.0, 1.35), 0.001, 0.999);
      }
    }

    // 5-tap micro-contrast unsharp mask for ultra-crisp HD portrait detail (eyes, lashes, hair)
    vec2 texel = 0.85 / max(uImgSize, vec2(1.0));
    vec3 cCenter = texture2D(uTexture, texUv).rgb;
    vec3 cBlur = (
      texture2D(uTexture, clamp(texUv + vec2(texel.x, 0.0), 0.001, 0.999)).rgb +
      texture2D(uTexture, clamp(texUv - vec2(texel.x, 0.0), 0.001, 0.999)).rgb +
      texture2D(uTexture, clamp(texUv + vec2(0.0, texel.y), 0.001, 0.999)).rgb +
      texture2D(uTexture, clamp(texUv - vec2(0.0, texel.y), 0.001, 0.999)).rgb
    ) * 0.25;
    vec3 sharpDetail = clamp(cCenter - cBlur, -0.14, 0.14);
    vec3 photo = clamp(cCenter + sharpDetail * mix(0.76, 0.58, uTallMask), 0.0, 1.0);

    // Subtle facial-feature definition pass strictly for Strong Enough (brows, nose, lips, cheekbones)
    if (uHasHairCrystals > 0.5) {
      vec2 fEll = (texUv - vec2(0.50, 0.60)) / vec2(0.28, 0.24);
      float faceZone = 1.0 - smoothstep(0.65, 1.12, length(fEll));
      if (faceZone > 0.005) {
        vec2 wideTexel = 1.65 / max(uImgSize, vec2(1.0));
        vec3 wBlur = (
          texture2D(uTexture, clamp(texUv + vec2(wideTexel.x, 0.0), 0.001, 0.999)).rgb +
          texture2D(uTexture, clamp(texUv - vec2(wideTexel.x, 0.0), 0.001, 0.999)).rgb +
          texture2D(uTexture, clamp(texUv + vec2(0.0, wideTexel.y), 0.001, 0.999)).rgb +
          texture2D(uTexture, clamp(texUv - vec2(0.0, wideTexel.y), 0.001, 0.999)).rgb
        ) * 0.25;
        vec3 localClarity = clamp(cCenter - wBlur, -0.11, 0.11);
        photo = clamp(photo + localClarity * (0.34 * faceZone), 0.0, 1.0);
      }
    }

    // Extra crisp local definition strictly around Strong Enough's eyes/gaze (lashes, iris, catchlight)
    if (uHasHairCrystals > 0.5) {
      vec2 pPx = texUv * uImgSize;
      vec2 rEye = max(uEyeRadiusPx, vec2(4.0)) * vec2(1.25, 1.55);
      float dEyeL = length(toEyeLocal(pPx, uEyeLeftPx) / rEye);
      float dEyeR = length(toEyeLocal(pPx, uEyeRightPx) / rEye);
      float eyeZone = 1.0 - smoothstep(0.55, 1.25, min(dEyeL, dEyeR));
      if (eyeZone > 0.005) {
        // Fine sub-pixel micro-sharpening to crisp eyelashes and iris texture
        vec2 fineTexel = 0.55 / max(uImgSize, vec2(1.0));
        vec3 fBlur = (
          texture2D(uTexture, clamp(texUv + vec2(fineTexel.x, 0.0), 0.001, 0.999)).rgb +
          texture2D(uTexture, clamp(texUv - vec2(fineTexel.x, 0.0), 0.001, 0.999)).rgb +
          texture2D(uTexture, clamp(texUv + vec2(0.0, fineTexel.y), 0.001, 0.999)).rgb +
          texture2D(uTexture, clamp(texUv - vec2(0.0, fineTexel.y), 0.001, 0.999)).rgb
        ) * 0.25;
        vec3 fineDetail = clamp(cCenter - fBlur, -0.16, 0.16);
        photo = clamp(photo + fineDetail * (0.72 * eyeZone), 0.0, 1.0);

        // Subtle local clarity S-curve inside the eye aperture (deeper lashes/pupil, clearer bright iris & glint)
        float eLum = dot(photo, vec3(0.299, 0.587, 0.114));
        float darkLift = smoothstep(0.38, 0.06, eLum);
        float brightPop = smoothstep(0.56, 0.90, eLum);
        photo *= mix(1.0, 0.88, darkLift * eyeZone * 0.85);
        photo += vec3(brightPop * eyeZone * 0.065);
      }
    }

    // -----------------------------------------------------------------------
    // Live Appearance Recoloring (hair, eyes/iris, lips) — 100% locked to Cher's face
    // -----------------------------------------------------------------------
    // 1) Hair dye (luminance-preserving; supports vivid reds/colors AND silky dark/black hair)
    if (uHairMix > 0.005 && uHasHairMask > 0.5) {
      float hairMask = texture2D(uHairMaskTex, texUv).r * uHairMix;
      if (hairMask > 0.002) {
        float hLum = dot(photo, vec3(0.299, 0.587, 0.114));
        float targetLum = dot(uHairColor, vec3(0.299, 0.587, 0.114));
        float darkAmt = 1.0 - smoothstep(0.06, 0.50, targetLum);

        // Rich silky darkness compression for jet black / dark burgundy / brunette hair
        float darkCurve = pow(max(hLum, 0.001), 1.95);
        float sheen = pow(smoothstep(0.66, 0.96, hLum), 2.1) * 0.22;
        vec3 darkHair = mix(uHairColor * (0.35 + darkCurve * 1.45), vec3(0.95, 0.93, 0.96), sheen * 0.55);

        // Luminous strand-preserving tint for red/copper/blonde/violet/blue/pink hair
        vec3 vividTint = clamp(uHairColor * (0.28 + hLum * 1.38), 0.0, 1.0);
        // Preserve glossy bright hair highlights so strands still look real and 3D
        float specHighlight = pow(smoothstep(0.76, 0.98, hLum), 1.9) * (0.26 * (1.0 - darkAmt * 0.45));
        vividTint = mix(vividTint, mix(uHairColor, vec3(1.0, 0.96, 0.94), 0.55), specHighlight);

        vec3 dyedHair = mix(vividTint, darkHair, darkAmt);
        photo = mix(photo, dyedHair, clamp(hairMask * 0.94, 0.0, 1.0));
      }
    }

    // 2) Iris eye color (strictly inside iris annulus in texUv — tracks saccades, blinks & winks)
    if (uEyeMix > 0.005) {
      vec2 sampleImgPx = texUv * uImgSize;
      float iRad = max(uIrisRadiusPx, 4.0);
      float dL = length(sampleImgPx - uIrisLeftPx) / iRad;
      float dR = length(sampleImgPx - uIrisRightPx) / iRad;
      float dIris = min(dL, dR);

      if (dIris < 1.12) {
        // Annulus excluding inner dark pupil core (0..0.30) and feathering outer limbal border
        float innerPupil = smoothstep(0.28, 0.46, dIris);
        float outerLimbal = 1.0 - smoothstep(0.84, 1.08, dIris);
        float eyeLum = dot(photo, vec3(0.299, 0.587, 0.114));
        float eyeMax = max(photo.r, max(photo.g, photo.b));
        float eyeMin = min(photo.r, min(photo.g, photo.b));
        float eyeChroma = eyeMax - eyeMin;

        // Protect bright white sclera and sharp specular catchlights
        float notSclera = 1.0 - smoothstep(0.56, 0.74, eyeLum) * (1.0 - smoothstep(0.05, 0.14, eyeChroma));
        float notCatchlight = 1.0 - smoothstep(0.70, 0.86, eyeLum);

        // Keep strictly inside vertical eye opening so eyelashes/lids never tint
        vec2 activeEye = dL < dR ? uEyeLeftPx : uEyeRightPx;
        vec2 eyeLocal = toEyeLocal(sampleImgPx, activeEye) / max(uEyeRadiusPx, vec2(4.0));
        float insideAperture = 1.0 - smoothstep(0.68, 1.04, abs(eyeLocal.y));

        float irisMask = innerPupil * outerLimbal * notSclera * notCatchlight * insideAperture * uEyeMix;
        if (irisMask > 0.003) {
          // Preserve radial iris texture depth from original pixel luminance
          float fiberDepth = clamp((eyeLum - 0.10) / 0.48, 0.0, 1.0);
          float limbalShade = mix(1.0, 0.58, smoothstep(0.70, 0.98, dIris));
          vec3 newIris = uEyeColor * mix(0.45, 1.48, fiberDepth) * limbalShade;
          photo = mix(photo, clamp(newIris, 0.0, 1.0), clamp(irisMask * 0.92, 0.0, 1.0));
        }
      }
    }

    // Shaded anatomical oral cavity (teeth, tongue, deep yawn throat)
    float inTop = smoothstep(topOpenPx + 1.2, topOpenPx - 2.6, my);
    float inBot = smoothstep(-botOpenPx - 1.2, -botOpenPx + 2.8, my);
    float insideX = smoothstep(halfW + 3.0, halfW - 11.0, abs(m.x));
    float openGate = mix(smoothstep(0.035, 0.11, open), smoothstep(0.18, 0.42, open), uMouthPreOpen);
    float mouthCavity = inTop * inBot * insideX * openGate * mix(1.0, 0.68, uMouthPreOpen);

    // 3) Lipstick color (tracks warped mSample lip coords — never paints teeth, tongue, or skin)
    if (uLipMix > 0.005) {
      // Exact measured lip box in normalized mSample coordinates (centered around mouthCenterPx)
      vec2 lipCoord = mSample;
      // Slightly lower center covers plump lower lip (y_top 287..323 vs seam 297)
      vec2 lipEll = (lipCoord - vec2(1.5, -14.0)) / vec2(84.0, 50.0);
      float lipDist = length(lipEll);
      if (lipDist < 1.25) {
        float geoMask = 1.0 - smoothstep(0.72, 1.15, lipDist);
        // Real lip tissue warmth/chroma gate (Cher lips R-G ~= 0.27 vs cheek/chin skin ~= 0.15)
        float rgDiff = photo.r - photo.g;
        float lipChromaMask = smoothstep(0.165, 0.245, rgDiff);
        float lipLum = dot(photo, vec3(0.299, 0.587, 0.114));
        float lipMask = geoMask * lipChromaMask * (1.0 - mouthCavity) * uLipMix;
        if (lipMask > 0.003) {
          float gloss = pow(smoothstep(0.60, 0.86, lipLum), 1.8) * 0.34;
          vec3 tintedLip = clamp(uLipColor * (0.48 + lipLum * 0.92), 0.0, 1.0);
          tintedLip = mix(tintedLip, mix(uLipColor, vec3(1.0, 0.96, 0.94), 0.65), gloss);
          photo = mix(photo, tintedLip, clamp(lipMask * 0.82, 0.0, 1.0));
        }
      }
    }

    if (mouthCavity > 0.001) {
      float openHeight = max(topOpenPx + botOpenPx, 1.0);
      float vIn = clamp((my + botOpenPx) / openHeight, 0.0, 1.0);
      float cornerDark = smoothstep(1.0, 0.2, normX);

      vec3 cavityDeep = vec3(0.048, 0.016, 0.018);
      vec3 cavityMid = vec3(0.165, 0.058, 0.058);
      vec3 cavityCol = mix(cavityDeep, cavityMid, smoothstep(0.0, 0.72, vIn) * cornerDark * (1.0 - yawn * 0.32));

      float tongueMask =
        smoothstep(0.42, 0.06, vIn) *
        smoothstep(0.68, 0.0, normX) *
        smoothstep(0.28, 0.75, open);
      vec3 tongueCol = vec3(0.46, 0.195, 0.185) * (0.65 + 0.35 * cornerDark);
      cavityCol = mix(cavityCol, tongueCol, tongueMask * (0.78 + yawn * 0.12));

      float teethShow = smoothstep(0.12, 0.34, open);
      float teethBandY = smoothstep(0.50, 0.74, vIn) * (1.0 - smoothstep(0.95, 1.0, vIn));
      float teethArchX = smoothstep(0.84, 0.18, normX);
      float toothFreq = cos(m.x * 0.42) * 0.5 + 0.5;
      float toothGroove = mix(0.86, 1.0, smoothstep(0.0, 0.4, toothFreq));
      vec3 teethCol = vec3(0.86, 0.80, 0.75) * toothGroove * mix(0.56, 1.0, cornerDark);
      teethCol *= mix(0.55, 1.0, smoothstep(1.0, 0.76, vIn));

      float teethStrength = clamp(teethBandY * teethArchX * (teethShow * 0.88 + sib * 0.25) * (1.0 - yawn * 0.32), 0.0, 0.92);
      cavityCol = mix(cavityCol, teethCol, teethStrength);

      float lipEdgeAO = mix(0.45, 1.0, smoothstep(0.0, 0.18, vIn)) * mix(0.55, 1.0, smoothstep(1.0, 0.84, vIn));
      cavityCol *= mix(0.35, 1.0, lipEdgeAO);

      photo = mix(photo, cavityCol, mouthCavity);
    }

    float outerLipShade =
      smoothstep(-botOpenPx - 14.0, -botOpenPx - 1.5, my) *
      smoothstep(-botOpenPx + 1.5, -botOpenPx - 2.0, my) *
      insideX *
      open * 0.22;
    photo *= 1.0 - outerLipShade;

    // Composite closed eyelids smoothly over the eyes after mouth shading
    if (lidAlpha > 0.001) {
      photo = mix(photo, lidColor, lidAlpha);
    }

    photo *= 1.0 - browAO;

    // Soften out the dark greenish/slate slats in the top corners of Strong Enough
    // so her platinum hair floats cleanly over the vivid moving binary matrix tunnel
    if (uHasHairCrystals > 0.5 && texUv.y > 0.76 && (texUv.x < 0.28 || texUv.x > 0.72)) {
      float cornerLum = dot(photo, vec3(0.299, 0.587, 0.114));
      float isDarkCorner = 1.0 - smoothstep(0.20, 0.44, cornerLum);
      float isGreenSlate = smoothstep(0.015, 0.09, photo.g - photo.r);
      float cornerZone = smoothstep(0.76, 0.90, texUv.y) * smoothstep(0.28, 0.10, min(texUv.x, 1.0 - texUv.x));
      portraitMask *= 1.0 - clamp(max(isDarkCorner, isGreenSlate), 0.0, 1.0) * cornerZone * 0.88;
    }

    // Subtle diamond shimmer on the real crystals/metallic pins in Strong Enough's hair
    if (uHasHairMask > 0.5 && uHasHairCrystals > 0.5) {
      float crystalMask = texture2D(uHairMaskTex, texUv).r;
      float pLum = dot(photo, vec3(0.299, 0.587, 0.114));
      float pChroma = max(photo.r, max(photo.g, photo.b)) - min(photo.r, min(photo.g, photo.b));
      // Gentle natural sheen pulsing along the brightest crystal pixels already on her hair
      float rawCrystal = smoothstep(0.86, 0.97, pLum) * (1.0 - smoothstep(0.04, 0.12, pChroma)) * crystalMask;
      float shimmerWave = 0.5 + 0.5 * sin(uTime * 2.6 + texUv.x * 46.0 - texUv.y * 34.0);
      float shimmerBoost = rawCrystal * pow(shimmerWave, 2.5) * 0.28;

      // Delicate twinkling 4-point star glints right on the measured crystal shard locations
      // (coords in image UV space where y=1 is top of image)
      float glints = 0.0;
      glints += crystalGlint(texUv, vec2(0.87, 0.79), 0.036, 0.4, uTime);   // right temple shard
      glints += crystalGlint(texUv, vec2(0.89, 0.77), 0.028, 2.1, uTime);   // right temple edge
      glints += crystalGlint(texUv, vec2(0.11, 0.67), 0.034, 1.3, uTime);   // left hair crystal
      glints += crystalGlint(texUv, vec2(0.12, 0.63), 0.026, 3.7, uTime);   // left lower crystal
      glints += crystalGlint(texUv, vec2(0.85, 0.60), 0.030, 4.9, uTime);   // right cascading shard
      glints += crystalGlint(texUv, vec2(0.46, 0.90), 0.028, 2.9, uTime);   // upper bangs gleam
      glints += crystalGlint(texUv, vec2(0.72, 0.90), 0.032, 0.9, uTime);   // upper right crown glint
      glints += crystalGlint(texUv, vec2(0.28, 0.89), 0.028, 5.4, uTime);   // upper left bangs glint

      float totalCrystalGlow = shimmerBoost + glints * 0.36;
      photo += vec3(0.96, 0.98, 1.00) * totalCrystalGlow;
    }

    float lum = dot(photo, vec3(0.299, 0.587, 0.114));
    photo = mix(vec3(lum), photo, 1.05);
    photo = pow(max(photo, vec3(0.0)), vec3(1.035)) * 1.04;

    vec3 idleRim = vec3(0.62, 0.80, 1.0);
    vec3 listenRim = vec3(0.24, 0.88, 1.0);
    vec3 thinkRim = vec3(0.76, 0.68, 1.0);
    vec3 speakRim = mix(uSpeakColorA, uSpeakColorB, 0.52);

    vec3 rimCol = mix(idleRim, listenRim, uListeningMix);
    rimCol = mix(rimCol, thinkRim, uThinkingMix * 0.85);
    rimCol = mix(rimCol, speakRim, uSpeakingMix);

    float energy = clamp(uInLevel * 0.85 + uOutLow * 0.5 + uOutMid * 0.65 + uOutHigh * 0.25 + uThinkingMix * 0.35, 0.0, 1.45);
    // Soft organic feathered warm rim so her portrait melts seamlessly into the vivid backdrop
    float lightWrap = pow(smoothstep(0.50, 0.96, organicDist), 2.1);
    vec3 warmSunRim = mix(vec3(1.0, 0.93, 0.80), rimCol, 0.35);
    photo += warmSunRim * lightWrap * (0.12 + energy * 0.06);

    vec3 placeholder = mix(vec3(0.04, 0.07, 0.13), rimCol * 0.45, smoothstep(0.5, 0.0, r));
    vec3 finalCol = mix(placeholder, photo, uHasTexture);

    gl_FragColor = vec4(finalCol, clamp(portraitMask, 0.0, 1.0));
  }
`;

// ---------------------------------------------------------------------------
// 4. 3D Perspective Binary Matrix Tunnel Shader (moving glowing 0s and 1s)
// ---------------------------------------------------------------------------
export const binaryMatrixVertexShader = /* glsl */ `
  attribute vec4 aStream;  // x: baseX, y: baseY, z: depthOffset (0..1), w: speed
  attribute vec2 aMeta;    // x: digitSeed (0..1), y: scale

  uniform float uTime;
  uniform float uEnergy;
  uniform float uThinkingMix;
  uniform vec2 uPointer;

  varying vec2 vUv;
  varying float vAlpha;
  varying float vGlow;
  varying float vDigit;

  void main() {
    float speed = aStream.w * (1.0 + uEnergy * 0.38 + uThinkingMix * 0.32);
    float progress = fract(aStream.z + uTime * speed * 0.085);

    // Travel from deep vanishing point (-14.5) forward past Cher (+3.0)
    float z = mix(-14.5, 3.0, progress);

    // Slight radial parallax following mouse pointer for true 3D tunnel depth
    float parallax = (progress * progress) * 0.28;
    vec3 worldCenter = vec3(
      aStream.x + uPointer.x * parallax,
      aStream.y + uPointer.y * parallax,
      z
    );

    // Subtle breathing ripple along columns
    worldCenter.y += sin(uTime * 0.7 + aMeta.x * 12.0 + progress * 6.0) * 0.035;

    // Gentle quad scale growing organically near the foreground
    float sizeScale = aMeta.y * (0.76 + 0.44 * progress) * (1.0 + uEnergy * 0.08);
    vec3 localPos = vec3(position.xy * sizeScale, 0.0);

    vec4 mvPos = modelViewMatrix * vec4(worldCenter + localPos, 1.0);
    gl_Position = projectionMatrix * mvPos;
    vUv = uv;

    // Periodically flip between '0' and '1' for alive computing matrix feel
    float flipStep = floor(uTime * (0.9 + aMeta.x * 2.2) + aMeta.x * 37.0 + progress * 4.0);
    vDigit = step(0.5, fract(sin(flipStep * 12.9898 + aMeta.x * 78.233) * 43758.5453));

    // Smooth fade-in from far center and fade-out near lens so loop is seamless
    float fadeIn = smoothstep(0.0, 0.14, progress);
    float fadeOut = 1.0 - smoothstep(0.84, 1.0, progress);

    // Keep Cher's portrait silhouette & radiant halo cleanly unobstructed around the foreground
    float distCenter = length(worldCenter.xy);
    float portraitClear = mix(
      1.0,
      smoothstep(1.24, 2.08, distCenter),
      smoothstep(-2.4, 0.8, z)
    );

    // Shimmer pulse waves traveling along each binary column
    float pulse = 0.56 + 0.44 * pow(sin(uTime * 2.2 + aMeta.x * 18.0 - progress * 10.0) * 0.5 + 0.5, 2.0);
    float highlight = step(0.84, fract(sin((aMeta.x * 91.7) + floor(uTime * 0.6)) * 43758.5453));

    vGlow = clamp(pulse * 0.66 + highlight * 0.62 + progress * 0.34 + uEnergy * 0.25, 0.0, 1.5);
    vAlpha = fadeIn * fadeOut * portraitClear * (0.34 + 0.62 * pulse + highlight * 0.24);
  }
`;

export const binaryMatrixFragmentShader = /* glsl */ `
  precision highp float;

  uniform sampler2D uAtlas;
  uniform float uTime;
  uniform float uListeningMix;
  uniform float uSpeakingMix;
  uniform float uThinkingMix;
  uniform vec3 uSpeakColorA;
  uniform vec3 uSpeakColorB;
  uniform float uPaletteMode;

  varying vec2 vUv;
  varying float vAlpha;
  varying float vGlow;
  varying float vDigit;

  ${CYCLE_PALETTE_GLSL}

  void main() {
    // Select left half ('0') or right half ('1') of the 2048x1024 dual-channel atlas
    // R = razor-sharp solid-core glyph, G = tight vivid neon glow halo
    vec2 atlasUv = vec2(vUv.x * 0.5 + vDigit * 0.5, vUv.y);
    vec2 channels = texture2D(uAtlas, atlasUv).rg;
    float sharpMask = smoothstep(0.30, 0.52, channels.r);
    float haloMask = channels.g;
    if (sharpMask < 0.01 && haloMask < 0.02) discard;

    vec3 primaryTone;
    vec3 secondaryTone;
    vec3 brightAccent;
    getCycleColors(uTime, uPaletteMode, primaryTone, secondaryTone, brightAccent);

    // Vivid saturated palette cycle (5 colors for Strong Enough; green & turquoise only for Believe)
    vec3 col = brightAccent * 1.15;
    col = mix(col, mix(brightAccent, vec3(0.22, 0.98, 1.0), 0.25), uListeningMix);
    col = mix(col, mix(brightAccent, mix(vec3(0.86, 0.58, 1.0), vec3(0.18, 0.96, 0.68), uPaletteMode), 0.22), uThinkingMix);
    col = mix(col, mix(brightAccent, mix(uSpeakColorA, uSpeakColorB, 0.5), 0.18), uSpeakingMix);

    // Tight colored glow framing a razor-sharp high-contrast white-hot 0/1 digit
    vec3 haloColor = col * haloMask * (0.42 + vGlow * 0.36);
    vec3 edgeColor = mix(col * 1.25, vec3(0.98, 1.00, 1.0), 0.62 + 0.30 * clamp(vGlow - 0.2, 0.0, 1.0));
    vec3 finalCol = haloColor + edgeColor * sharpMask * (1.05 + vGlow * 0.45);

    float alpha = clamp((haloMask * 0.36 + sharpMask * 1.0) * vAlpha, 0.0, 1.0);
    gl_FragColor = vec4(finalCol, alpha);
  }
`;
