import { useEffect, useRef, useState } from "react";
import type { MutableRefObject } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import type { LiveAudioEngine } from "../audio/liveAudio.ts";
import {
  avatarFragmentShader,
  avatarVertexShader,
  backdropFragmentShader,
  backdropVertexShader,
  binaryMatrixFragmentShader,
  binaryMatrixVertexShader,
  sunrayFragmentShader,
  sunrayVertexShader,
} from "../shaders/orbShaders.ts";
import { AVATARS } from "../avatars.ts";
import type { AvatarProfile } from "../avatars.ts";
import { DEFAULT_APPEARANCE, hexToRgbNorm } from "../appearance.ts";
import type { AppearanceState } from "../appearance.ts";

export type VoicePhase = "idle" | "connecting" | "listening" | "speaking" | "error";

export type AvatarExpression =
  | "neutral"
  | "sonreir"
  | "reir"
  | "levantar_cejas"
  | "fruncir_cejas"
  | "sorprendida"
  | "guinar";

export interface ExpressionTrigger {
  id: number;
  type: AvatarExpression;
  durationMs?: number;
}

interface OrbSceneProps {
  audioEngineRef: MutableRefObject<LiveAudioEngine | null>;
  phase: VoicePhase;
  avatar: AvatarProfile;
  isThinking?: boolean;
  interactionVersion?: number;
  expressionTrigger?: ExpressionTrigger | null;
  appearance?: AppearanceState;
}

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createBinaryGlyphAtlas(maxAnisotropy: number): THREE.CanvasTexture {
  const width = 2048;
  const height = 1024;

  // Channel R: razor-sharp geometric outlined '0' and '1' strokes
  const sharpCanvas = document.createElement("canvas");
  sharpCanvas.width = width;
  sharpCanvas.height = height;
  const sCtx = sharpCanvas.getContext("2d");

  // Channel G: tight crisp neon glow halo around each digit
  const glowCanvas = document.createElement("canvas");
  glowCanvas.width = width;
  glowCanvas.height = height;
  const gCtx = glowCanvas.getContext("2d");

  const outCanvas = document.createElement("canvas");
  outCanvas.width = width;
  outCanvas.height = height;
  const oCtx = outCanvas.getContext("2d");

  if (sCtx && gCtx && oCtx) {
    sCtx.fillStyle = "#000000";
    sCtx.fillRect(0, 0, width, height);
    gCtx.fillStyle = "#000000";
    gCtx.fillRect(0, 0, width, height);

    const drawSharp = (ch: string, cx: number) => {
      sCtx.save();
      sCtx.textAlign = "center";
      sCtx.textBaseline = "middle";
      sCtx.font = '700 760px "JetBrains Mono", "Courier New", monospace';
      sCtx.lineJoin = "round";
      sCtx.lineCap = "round";
      // High-contrast crisp solid-core digit for maximum legibility at every depth
      sCtx.fillStyle = "rgba(255,255,255,0.92)";
      sCtx.fillText(ch, cx, height * 0.52);
      sCtx.strokeStyle = "#ffffff";
      sCtx.lineWidth = 10;
      sCtx.strokeText(ch, cx, height * 0.52);
      sCtx.restore();
    };

    const drawGlow = (ch: string, cx: number) => {
      gCtx.save();
      gCtx.textAlign = "center";
      gCtx.textBaseline = "middle";
      gCtx.font = '700 760px "JetBrains Mono", "Courier New", monospace';
      gCtx.lineJoin = "round";
      gCtx.lineCap = "round";
      // Tight, focused halo so digits never blur together
      gCtx.shadowColor = "#ffffff";
      gCtx.shadowBlur = 32;
      gCtx.fillStyle = "rgba(255,255,255,0.72)";
      gCtx.fillText(ch, cx, height * 0.52);
      gCtx.shadowBlur = 14;
      gCtx.strokeStyle = "#ffffff";
      gCtx.lineWidth = 12;
      gCtx.strokeText(ch, cx, height * 0.52);
      gCtx.restore();
    };

    drawSharp("0", width * 0.25);
    drawSharp("1", width * 0.75);
    drawGlow("0", width * 0.25);
    drawGlow("1", width * 0.75);

    const sharpImg = sCtx.getImageData(0, 0, width, height);
    const glowImg = gCtx.getImageData(0, 0, width, height);
    const packed = oCtx.createImageData(width, height);
    const sd = sharpImg.data;
    const gd = glowImg.data;
    const pd = packed.data;
    for (let i = 0; i < pd.length; i += 4) {
      pd[i] = sd[i];     // R: razor-sharp core
      pd[i + 1] = gd[i]; // G: smooth neon halo
      pd[i + 2] = 0;
      pd[i + 3] = 255;
    }
    oCtx.putImageData(packed, 0, 0);
  }

  const texture = new THREE.CanvasTexture(outCanvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = Math.max(1, Math.min(16, maxAnisotropy));
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Generates a pixel-accurate feathered hair mask directly from Cher's loaded portrait.
 * Separates her neutral-cool platinum hair strands from warm porcelain-peach skin,
 * dark top background slats, eyes, eyebrows, lips, neck, and chest.
 */
function createHairMaskTexture(img: HTMLImageElement): THREE.CanvasTexture {
  const w = img.naturalWidth || img.width || 335;
  const h = img.naturalHeight || img.height || 597;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    const fallback = new THREE.CanvasTexture(canvas);
    return fallback;
  }

  ctx.drawImage(img, 0, 0, w, h);
  const src = ctx.getImageData(0, 0, w, h);
  const d = src.data;

  const rawMask = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const ny = y / h; // 0 = top, 1 = bottom
    for (let x = 0; x < w; x++) {
      const nx = x / w;
      const idx = (y * w + x) * 4;
      const r = d[idx];
      const g = d[idx + 1];
      const b = d[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const rg = r - g;
      const rb = r - b;

      // Cher's platinum hair is cool/neutral (R-G ~= 9..13, R-B ~= 16..22)
      // while her skin is clearly warm (forehead R-G ~= 26, cheeks ~= 39, neck ~= 48)
      const neutralRG = 1.0 - smoothstep(14, 28, rg);
      const neutralRB = 1.0 - smoothstep(26, 46, rb);
      const notDarkBg = smoothstep(52, 118, lum);

      // Keep top-left & top-right dark green/slate backdrop corners untouched
      const notGreenBg = 1.0 - smoothstep(6, 22, g - r);

      // Smooth anatomical exclusion of face (below bangs), eyebrows, eyes, nose, lips & chin
      // Bangs hang down to roughly ny ~= 0.185 (with gentle fringe taper toward temples)
      const faceCenterX = 0.515;
      const faceCenterY = 0.378;
      // Narrower near chin, wider near cheekbones
      const yRel = (ny - faceCenterY) / 0.205;
      const jawTaper = ny > 0.38 ? Math.max(0.56, 1.0 - (ny - 0.38) * 1.45) : 1.0;
      const xRel = (nx - faceCenterX) / (0.285 * jawTaper);
      const faceDist = Math.hypot(xRel, yRel);
      // Soft feather around hairline/cheeks so bangs and side strands blend smoothly
      const outsideFace = smoothstep(0.84, 1.08, faceDist);

      // Neck & bright chest/shoulders exclusion below chin (ny > 0.56)
      let outsideNeckChest = 1.0;
      if (ny > 0.54) {
        const chestHalfW = ny < 0.72 ? 0.255 : 0.255 + (ny - 0.72) * 0.65;
        const neckDistX = Math.abs(nx - 0.505) / chestHalfW;
        const neckEnter = smoothstep(0.54, 0.62, ny);
        const insideChest = (1.0 - smoothstep(0.76, 1.08, neckDistX)) * neckEnter;
        outsideNeckChest = 1.0 - insideChest;
      }

      // Extra guard right over eyebrows and upper eyelids (ny 0.22..0.34, nx 0.24..0.78)
      const browDx = (nx - 0.515) / 0.27;
      const browDy = (ny - 0.275) / 0.068;
      const outsideBrowsEyes = smoothstep(0.78, 1.06, Math.hypot(browDx, browDy));

      const hairVal =
        neutralRG *
        neutralRB *
        notDarkBg *
        notGreenBg *
        outsideFace *
        outsideNeckChest *
        outsideBrowsEyes;
      rawMask[y * w + x] = hairVal;
    }
  }

  // Soft 2-pass separable box blur (radius = 2px) for silky strand-edge feathering
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const rad = 2;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let count = 0;
      const x0 = Math.max(0, x - rad);
      const x1 = Math.min(w - 1, x + rad);
      for (let kx = x0; kx <= x1; kx++) {
        sum += rawMask[y * w + kx];
        count++;
      }
      tmp[y * w + x] = sum / count;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let count = 0;
      const y0 = Math.max(0, y - rad);
      const y1 = Math.min(h - 1, y + rad);
      for (let ky = y0; ky <= y1; ky++) {
        sum += tmp[ky * w + x];
        count++;
      }
      out[y * w + x] = sum / count;
    }
  }

  const outImg = ctx.createImageData(w, h);
  const od = outImg.data;
  for (let i = 0; i < w * h; i++) {
    const v = Math.round(Math.max(0, Math.min(1, out[i])) * 255);
    const p = i * 4;
    od[p] = v;
    od[p + 1] = v;
    od[p + 2] = v;
    od[p + 3] = 255;
  }
  ctx.putImageData(outImg, 0, 0);

  const maskTex = new THREE.CanvasTexture(canvas);
  maskTex.colorSpace = THREE.NoColorSpace;
  maskTex.minFilter = THREE.LinearFilter;
  maskTex.magFilter = THREE.LinearFilter;
  maskTex.generateMipmaps = false;
  maskTex.needsUpdate = true;
  return maskTex;
}

export function OrbScene({
  audioEngineRef,
  phase,
  avatar,
  isThinking = false,
  interactionVersion = 0,
  expressionTrigger = null,
  appearance = DEFAULT_APPEARANCE,
}: OrbSceneProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<VoicePhase>(phase);
  const avatarRef = useRef<AvatarProfile>(avatar);
  const isThinkingRef = useRef<boolean>(isThinking);
  const interactionSignalRef = useRef<number>(interactionVersion);
  const expressionTriggerRef = useRef<ExpressionTrigger | null>(expressionTrigger);
  const appearanceRef = useRef<AppearanceState>(appearance);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    avatarRef.current = avatar;
  }, [avatar]);

  useEffect(() => {
    isThinkingRef.current = isThinking;
  }, [isThinking]);

  useEffect(() => {
    interactionSignalRef.current = interactionVersion;
  }, [interactionVersion]);

  useEffect(() => {
    expressionTriggerRef.current = expressionTrigger;
  }, [expressionTrigger]);

  useEffect(() => {
    appearanceRef.current = appearance;
  }, [appearance]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const isSoftwareGl = detectSoftwareGl();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: "high-performance",
        alpha: false,
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const getWidth = () => container.clientWidth || window.innerWidth;
    const getHeight = () => container.clientHeight || window.innerHeight;

    const pixelRatio = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2.5);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(getWidth(), getHeight());
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = false;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";

    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050811);

    const camera = new THREE.PerspectiveCamera(42, getWidth() / Math.max(getHeight(), 1), 0.1, 100);
    camera.position.set(0, 0, 5.15);

    const initialAvatar = avatarRef.current;

    // -----------------------------------------------------------------------
    // 1. Animated Full-Screen Backdrop Shader
    // -----------------------------------------------------------------------
    const backdropGeo = new THREE.PlaneGeometry(2, 2);
    const backdropMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uResolution: { value: new THREE.Vector2(getWidth(), getHeight()) },
        uPointer: { value: new THREE.Vector2(0, 0) },
        uInputLevel: { value: 0 },
        uOutputLevel: { value: 0 },
        uListeningMix: { value: 0 },
        uSpeakingMix: { value: 0 },
        uThinkingMix: { value: 0 },
        uSpeakColorA: {
          value: new THREE.Color(
            initialAvatar.speakColorA[0],
            initialAvatar.speakColorA[1],
            initialAvatar.speakColorA[2],
          ),
        },
        uSpeakColorB: {
          value: new THREE.Color(
            initialAvatar.speakColorB[0],
            initialAvatar.speakColorB[1],
            initialAvatar.speakColorB[2],
          ),
        },
        uPaletteMode: { value: initialAvatar.paletteMode },
      },
      vertexShader: backdropVertexShader,
      fragmentShader: backdropFragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    const backdropMesh = new THREE.Mesh(backdropGeo, backdropMat);
    backdropMesh.frustumCulled = false;
    backdropMesh.renderOrder = -10;
    scene.add(backdropMesh);

    // -----------------------------------------------------------------------
    // 1b. Subtle Sunray Burst Halo behind Cher (softens contrast with matrix backdrop)
    // -----------------------------------------------------------------------
    const sunrayGeo = new THREE.PlaneGeometry(4.5, 4.8);
    const sunrayMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uEnergy: { value: 0 },
        uSpeakingMix: { value: 0 },
        uListeningMix: { value: 0 },
        uThinkingMix: { value: 0 },
        uSpeakColorA: {
          value: new THREE.Color(
            initialAvatar.speakColorA[0],
            initialAvatar.speakColorA[1],
            initialAvatar.speakColorA[2],
          ),
        },
        uSpeakColorB: {
          value: new THREE.Color(
            initialAvatar.speakColorB[0],
            initialAvatar.speakColorB[1],
            initialAvatar.speakColorB[2],
          ),
        },
        uPaletteMode: { value: initialAvatar.paletteMode },
      },
      vertexShader: sunrayVertexShader,
      fragmentShader: sunrayFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sunrayMesh = new THREE.Mesh(sunrayGeo, sunrayMat);
    sunrayMesh.position.set(0, 0.14, -0.05);
    sunrayMesh.renderOrder = 0;
    scene.add(sunrayMesh);

    // -----------------------------------------------------------------------
    // 2. Front-Facing Living Portrait Avatar (full hair, crystals, organic feather, expressions)
    // -----------------------------------------------------------------------
    const fallbackData = new Uint8Array([16, 24, 42, 255]);
    const placeholderTex = new THREE.DataTexture(fallbackData, 1, 1);
    placeholderTex.needsUpdate = true;

    const avatarPlaneW = 1.96;
    const avatarPlaneH = 2.90;
    const avatarGeo = new THREE.PlaneGeometry(avatarPlaneW, avatarPlaneH);
    const avatarMat = new THREE.ShaderMaterial({
      uniforms: {
        uTexture: { value: placeholderTex },
        uHasTexture: { value: 0 },
        uImgAspect: { value: initialAvatar.imgSize[0] / initialAvatar.imgSize[1] },
        uPlaneAspect: { value: avatarPlaneW / avatarPlaneH },
        uImgSize: { value: new THREE.Vector2(initialAvatar.imgSize[0], initialAvatar.imgSize[1]) },
        uFaceCenter: {
          value: new THREE.Vector2(initialAvatar.faceCenter[0], initialAvatar.faceCenter[1]),
        },
        uZoomY: { value: initialAvatar.zoomY },
        uMouthCenterPx: {
          value: new THREE.Vector2(initialAvatar.mouthCenterPx[0], initialAvatar.mouthCenterPx[1]),
        },
        uMouthScale: { value: initialAvatar.mouthScale },
        uTiltCos: { value: initialAvatar.tiltCos },
        uTiltSin: { value: initialAvatar.tiltSin },
        uSeamOffset: { value: initialAvatar.seamOffset },
        uEyeLeftPx: {
          value: new THREE.Vector2(initialAvatar.eyeLeftPx[0], initialAvatar.eyeLeftPx[1]),
        },
        uEyeRightPx: {
          value: new THREE.Vector2(initialAvatar.eyeRightPx[0], initialAvatar.eyeRightPx[1]),
        },
        uEyeRadiusPx: {
          value: new THREE.Vector2(initialAvatar.eyeRadiusPx[0], initialAvatar.eyeRadiusPx[1]),
        },
        uBrowLiftPx: { value: initialAvatar.browLiftPx },
        uSpeakColorA: {
          value: new THREE.Color(
            initialAvatar.speakColorA[0],
            initialAvatar.speakColorA[1],
            initialAvatar.speakColorA[2],
          ),
        },
        uSpeakColorB: {
          value: new THREE.Color(
            initialAvatar.speakColorB[0],
            initialAvatar.speakColorB[1],
            initialAvatar.speakColorB[2],
          ),
        },
        uTime: { value: 0 },
        uInLevel: { value: 0 },
        uOutLow: { value: 0 },
        uOutMid: { value: 0 },
        uOutHigh: { value: 0 },
        uMouthOpen: { value: 0 },
        uMouthWide: { value: 0 },
        uLipRound: { value: 0 },
        uSibilance: { value: 0 },
        uBlinkLeft: { value: 0 },
        uBlinkRight: { value: 0 },
        uGaze: { value: new THREE.Vector2(0, 0) },
        uBrowRaise: { value: 0 },
        uBrowAsym: { value: 0 },
        uHappySquint: { value: 0 },
        uSmile: { value: 0 },
        uYawn: { value: 0 },
        uListeningMix: { value: 0 },
        uSpeakingMix: { value: 0 },
        uThinkingMix: { value: 0 },
        uHairMaskTex: { value: placeholderTex },
        uHasHairMask: { value: 0 },
        uHasHairCrystals: { value: initialAvatar.hasHairCrystals ? 1 : 0 },
        uMouthPreOpen: { value: initialAvatar.mouthPreOpen },
        uTallMask: { value: initialAvatar.paletteMode },
        uHairBreeze: { value: initialAvatar.hairBreeze },
        uHairColor: { value: new THREE.Color(1, 1, 1) },
        uHairMix: { value: 0 },
        uIrisLeftPx: {
          value: new THREE.Vector2(initialAvatar.irisLeftPx[0], initialAvatar.irisLeftPx[1]),
        },
        uIrisRightPx: {
          value: new THREE.Vector2(initialAvatar.irisRightPx[0], initialAvatar.irisRightPx[1]),
        },
        uIrisRadiusPx: { value: initialAvatar.irisRadiusPx },
        uEyeColor: { value: new THREE.Color(1, 1, 1) },
        uEyeMix: { value: 0 },
        uLipColor: { value: new THREE.Color(1, 1, 1) },
        uLipMix: { value: 0 },
      },
      vertexShader: avatarVertexShader,
      fragmentShader: avatarFragmentShader,
      transparent: true,
      depthWrite: false,
    });
    const avatarMesh = new THREE.Mesh(avatarGeo, avatarMat);
    avatarMesh.renderOrder = 2;
    scene.add(avatarMesh);

    let isDisposed = false;
    const textureCache = new Map<
      string,
      { tex: THREE.Texture; maskTex: THREE.CanvasTexture | null; aspect: number }
    >();
    const textureLoader = new THREE.TextureLoader();

    for (const profile of AVATARS) {
      textureLoader.load(
        profile.imageUrl,
        (tex) => {
          if (isDisposed) {
            tex.dispose();
            return;
          }
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          const img = tex.image as HTMLImageElement | undefined;
          const aspect =
            img?.width && img?.height
              ? img.width / img.height
              : profile.imgSize[0] / profile.imgSize[1];
          let maskTex: THREE.CanvasTexture | null = null;
          if (profile.hasHairMask && img && img.width > 0 && img.height > 0) {
            try {
              maskTex = createHairMaskTexture(img);
            } catch {
              maskTex = null;
            }
          }
          textureCache.set(profile.id, { tex, maskTex, aspect });
        },
        undefined,
        () => {
          // Keep placeholder if image fails to load
        },
      );
    }

    // -----------------------------------------------------------------------
    // 4. 3D Perspective Binary Matrix Tunnel (ultra-crisp glowing 0s and 1s)
    // -----------------------------------------------------------------------
    const binaryAtlas = createBinaryGlyphAtlas(renderer.capabilities.getMaxAnisotropy());
    const baseQuadGeo = new THREE.PlaneGeometry(0.225, 0.305);
    const binaryGeo = new THREE.InstancedBufferGeometry();
    binaryGeo.index = baseQuadGeo.index;
    binaryGeo.attributes.position = baseQuadGeo.attributes.position;
    binaryGeo.attributes.uv = baseQuadGeo.attributes.uv;

    // Build crisp structured radial vertical columns extending deep toward the vanishing point
    const columnCount = 40;
    const rowsPerColumn = 10;
    const depthLayers = 5;
    const totalDigits = columnCount * rowsPerColumn * depthLayers;

    const streams = new Float32Array(totalDigits * 4);
    const metas = new Float32Array(totalDigits * 2);

    let cursor = 0;
    for (let c = 0; c < columnCount; c++) {
      // Distribute columns cleanly around a wide 3D tunnel frame (left, right, top, bottom)
      const angle = (c / columnCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.06;
      const ringRadius = 1.65 + (c % 3) * 1.15 + Math.random() * 0.45;
      const colX = Math.cos(angle) * ringRadius * 1.38;
      const colSpeed = 0.85 + Math.random() * 1.05;

      for (let r = 0; r < rowsPerColumn; r++) {
        // Vertical wall alignment echoing the stacked binary ribbons in the reference image
        const rowSpread = (r - (rowsPerColumn - 1) * 0.5) * 0.48;
        const baseY = Math.sin(angle) * (ringRadius * 0.56) + rowSpread * 0.85;

        for (let d = 0; d < depthLayers; d++) {
          const depthOffset = (d / depthLayers + (c * 0.073 + r * 0.031)) % 1;
          streams[cursor * 4] = colX;
          streams[cursor * 4 + 1] = baseY;
          streams[cursor * 4 + 2] = depthOffset;
          streams[cursor * 4 + 3] = colSpeed;

          metas[cursor * 2] = Math.random();
          metas[cursor * 2 + 1] = 0.84 + Math.random() * 0.44;
          cursor++;
        }
      }
    }

    binaryGeo.instanceCount = totalDigits;
    binaryGeo.setAttribute("aStream", new THREE.InstancedBufferAttribute(streams, 4));
    binaryGeo.setAttribute("aMeta", new THREE.InstancedBufferAttribute(metas, 2));

    const binaryMat = new THREE.ShaderMaterial({
      uniforms: {
        uAtlas: { value: binaryAtlas },
        uTime: { value: 0 },
        uEnergy: { value: 0 },
        uListeningMix: { value: 0 },
        uSpeakingMix: { value: 0 },
        uThinkingMix: { value: 0 },
        uPointer: { value: new THREE.Vector2(0, 0) },
        uSpeakColorA: {
          value: new THREE.Color(
            initialAvatar.speakColorA[0],
            initialAvatar.speakColorA[1],
            initialAvatar.speakColorA[2],
          ),
        },
        uSpeakColorB: {
          value: new THREE.Color(
            initialAvatar.speakColorB[0],
            initialAvatar.speakColorB[1],
            initialAvatar.speakColorB[2],
          ),
        },
        uPaletteMode: { value: initialAvatar.paletteMode },
      },
      vertexShader: binaryMatrixVertexShader,
      fragmentShader: binaryMatrixFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const binaryTunnel = new THREE.Mesh(binaryGeo, binaryMat);
    binaryTunnel.frustumCulled = false;
    binaryTunnel.renderOrder = -2;
    scene.add(binaryTunnel);
    baseQuadGeo.dispose();

    let composer: EffectComposer | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    if (!isSoftwareGl) {
      composer = new EffectComposer(renderer);
      composer.setPixelRatio(pixelRatio);
      composer.setSize(getWidth(), getHeight());
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(getWidth(), getHeight()),
        0.24,
        0.36,
        0.78,
      );
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // -----------------------------------------------------------------------
    // Pointer parallax, audio state & lifelike human behavior machines
    // -----------------------------------------------------------------------
    const pointerTarget = new THREE.Vector2(0, 0);
    const pointerCurrent = new THREE.Vector2(0, 0);

    let inLow = 0;
    let inMid = 0;
    let inHigh = 0;
    let inLevel = 0;
    let outLow = 0;
    let outMid = 0;
    let outHigh = 0;
    let outLevel = 0;
    let mouthOpen = 0;
    let mouthWide = 0;
    let lipRound = 0;
    let sibilance = 0;
    let listeningMix = 0;
    let speakingMix = 0;
    let thinkingMix = 0;
    let paletteModeMix = initialAvatar.paletteMode;
    let elapsed = 0;
    let lastTimestamp = performance.now();
    let frameId = 0;

    // Blink scheduler state
    let blinkValue = 0;
    let blinkPhase: "open" | "closing" | "opening" = "open";
    let blinkTimer = 0;
    let nextBlinkIn = 2.0 + Math.random() * 2.2;
    let pendingDoubleBlink = false;

    // Gaze saccade scheduler state
    let gazeX = 0;
    let gazeY = 0;
    let gazeTargetX = 0;
    let gazeTargetY = 0;
    let nextSaccadeIn = 1.6 + Math.random() * 2.5;
    let thinkGlanceSide = 1;
    let prevThinking = false;

    // Brow, asymmetry, happy squint & smile smoothed values
    let browRaise = 0;
    let browAsym = 0;
    let happySquint = 0;
    let smile = 0;

    // On-demand expression state machine (smile, laugh, eyebrow raise, frown, surprise, wink)
    let activeExpr: AvatarExpression = "neutral";
    let exprElapsed = 0;
    let exprDuration = 3.2;
    let lastSeenExprId = -1;

    // Smooth live appearance transition state (hair, iris, lip recoloring)
    let hairMix = appearanceRef.current.hairColor ? 1 : 0;
    let eyeMix = appearanceRef.current.eyeColor ? 1 : 0;
    let lipMix = appearanceRef.current.lipColor ? 1 : 0;
    const hairRgb = appearanceRef.current.hairColor
      ? hexToRgbNorm(appearanceRef.current.hairColor)
      : ([0.92, 0.90, 0.88] as [number, number, number]);
    const eyeRgb = appearanceRef.current.eyeColor
      ? hexToRgbNorm(appearanceRef.current.eyeColor)
      : ([0.45, 0.56, 0.65] as [number, number, number]);
    const lipRgb = appearanceRef.current.lipColor
      ? hexToRgbNorm(appearanceRef.current.lipColor)
      : ([0.80, 0.53, 0.47] as [number, number, number]);
    const hairColCur = new THREE.Color(hairRgb[0], hairRgb[1], hairRgb[2]);
    const eyeColCur = new THREE.Color(eyeRgb[0], eyeRgb[1], eyeRgb[2]);
    const lipColCur = new THREE.Color(lipRgb[0], lipRgb[1], lipRgb[2]);
    const targetColTmp = new THREE.Color();

    // Idle yawn scheduler state (natural yawn after ~14s pause without interaction)
    let lastInteractionAt = 0;
    let lastSeenSignal = interactionSignalRef.current;
    let yawnActive = false;
    let yawnElapsed = 0;
    let nextYawnThreshold = 14.0;
    let yawnLevel = 0;
    const YAWN_DURATION = 3.9;

    const triggerBlink = (allowDouble = true) => {
      if (blinkPhase === "open") {
        blinkPhase = "closing";
        blinkTimer = 0;
        pendingDoubleBlink = allowDouble && Math.random() < 0.2;
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      pointerTarget.x = (e.clientX / w - 0.5) * 2;
      pointerTarget.y = -(e.clientY / h - 0.5) * 2;
    };

    const handlePointerLeave = () => {
      pointerTarget.set(0, 0);
    };

    const handleResize = () => {
      const w = getWidth();
      const h = getHeight();
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      backdropMat.uniforms.uResolution.value.set(w, h);
      if (composer) {
        composer.setSize(w, h);
      }
      if (bloomPass) {
        bloomPass.resolution.set(w, h);
      }
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
    };

    const handleContextRestored = () => {
      if (!isDisposed) {
        lastTimestamp = performance.now();
        scheduleNext();
      }
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("pointerleave", handlePointerLeave);
    window.addEventListener("resize", handleResize);
    renderer.domElement.addEventListener("webglcontextlost", handleContextLost);
    renderer.domElement.addEventListener("webglcontextrestored", handleContextRestored);

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const hasFence = typeof gl.fenceSync === "function";
      if (!hasFence) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (isDisposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 6);
    }

    function scheduleNext() {
      if (isDisposed) return;
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    function tick() {
      if (isDisposed) return;

      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTimestamp) / 1000));
      lastTimestamp = now;

      const speedScale = prefersReducedMotion ? 0.35 : 1.0;
      elapsed += dt * speedScale;

      const telemetry = audioEngineRef.current?.sampleTelemetry();
      const rawIn = telemetry?.input;
      const rawOut = telemetry?.output;

      const targetInLow = rawIn?.low ?? 0;
      const targetInMid = rawIn?.mid ?? 0;
      const targetInHigh = rawIn?.high ?? 0;
      const targetInLevel = rawIn?.level ?? 0;

      const targetOutLow = rawOut?.low ?? 0;
      const targetOutMid = rawOut?.mid ?? 0;
      const targetOutHigh = rawOut?.high ?? 0;
      const targetOutLevel = rawOut?.level ?? 0;

      inLow = THREE.MathUtils.damp(inLow, targetInLow, targetInLow > inLow ? 16 : 6.5, dt);
      inMid = THREE.MathUtils.damp(inMid, targetInMid, targetInMid > inMid ? 18 : 7, dt);
      inHigh = THREE.MathUtils.damp(inHigh, targetInHigh, targetInHigh > inHigh ? 20 : 8, dt);
      inLevel = THREE.MathUtils.damp(inLevel, targetInLevel, targetInLevel > inLevel ? 14 : 5.5, dt);

      outLow = THREE.MathUtils.damp(outLow, targetOutLow, targetOutLow > outLow ? 16 : 6, dt);
      outMid = THREE.MathUtils.damp(outMid, targetOutMid, targetOutMid > outMid ? 18 : 6.5, dt);
      outHigh = THREE.MathUtils.damp(outHigh, targetOutHigh, targetOutHigh > outHigh ? 20 : 7.5, dt);
      outLevel = THREE.MathUtils.damp(outLevel, targetOutLevel, targetOutLevel > outLevel ? 14 : 5.2, dt);

      const currentPhase = phaseRef.current;
      const thinkingNow =
        currentPhase !== "speaking" &&
        outLevel <= 0.05 &&
        (isThinkingRef.current || currentPhase === "connecting");

      // Natural reflective blink & choose side when entering thinking state
      if (thinkingNow && !prevThinking) {
        thinkGlanceSide = Math.random() < 0.5 ? -1 : 1;
        triggerBlink(false);
      }
      prevThinking = thinkingNow;

      const targetSpeakMix = currentPhase === "speaking" || outLevel > 0.06 ? 1 : 0;
      const targetThinkMix = targetSpeakMix < 0.5 && thinkingNow ? 1 : 0;
      const targetListenMix =
        targetSpeakMix < 0.5 && targetThinkMix < 0.5 && currentPhase === "listening" ? 1 : 0;

      listeningMix = THREE.MathUtils.damp(listeningMix, targetListenMix, 3.6, dt);
      speakingMix = THREE.MathUtils.damp(speakingMix, targetSpeakMix, 4.2, dt);
      thinkingMix = THREE.MathUtils.damp(thinkingMix, targetThinkMix, 3.2, dt);

      // Detect any user/assistant interaction to reset idle yawn timer
      const currentSignal = interactionSignalRef.current;
      const hasActivity =
        currentSignal !== lastSeenSignal ||
        currentPhase === "speaking" ||
        thinkingNow ||
        inLevel > 0.09 ||
        outLevel > 0.05;

      if (hasActivity) {
        lastSeenSignal = currentSignal;
        lastInteractionAt = elapsed;
        nextYawnThreshold = 14.0;
        if (yawnActive) {
          yawnActive = false;
          yawnElapsed = 0;
        }
      }

      // Multi-phase natural idle yawn (inhale -> wide yawn -> gentle exhale)
      const idleSeconds = elapsed - lastInteractionAt;
      if (!prefersReducedMotion && !yawnActive && idleSeconds >= nextYawnThreshold) {
        yawnActive = true;
        yawnElapsed = 0;
        nextYawnThreshold = idleSeconds + 26.0 + Math.random() * 10.0;
      }

      let targetYawn = 0;
      let yawnHeadPitch = 0;
      let yawnBrowBoost = 0;
      let yawnEyeSquint = 0;

      if (yawnActive) {
        yawnElapsed += dt;
        const p = yawnElapsed / YAWN_DURATION;
        if (p >= 1) {
          yawnActive = false;
          yawnElapsed = 0;
        } else if (p < 0.22) {
          // Anticipation inhale
          const t = p / 0.22;
          const ease = t * t * (3 - 2 * t);
          targetYawn = ease * 0.42;
          yawnHeadPitch = -ease * 0.055;
          yawnBrowBoost = ease * 0.38;
          yawnEyeSquint = ease * 0.25;
        } else if (p < 0.64) {
          // Deep wide yawn peak with drowsy closed eyes
          const t = (p - 0.22) / 0.42;
          const arch = Math.sin(t * Math.PI);
          targetYawn = 0.42 + arch * 0.58;
          yawnHeadPitch = -0.055 - arch * 0.035;
          yawnBrowBoost = 0.38 - arch * 0.2;
          yawnEyeSquint = 0.25 + arch * 0.7;
        } else {
          // Soft relaxed exhale & settle
          const t = (p - 0.64) / 0.36;
          const ease = 1 - t * t * (3 - 2 * t);
          targetYawn = ease * 0.42;
          yawnHeadPitch = -ease * 0.035 + (1 - ease) * 0.02 * Math.sin(t * Math.PI);
          yawnBrowBoost = ease * 0.14;
          yawnEyeSquint = ease * 0.35;
        }
      }

      yawnLevel = THREE.MathUtils.damp(yawnLevel, targetYawn, 9.5, dt);

      // On-demand natural facial expressions (requested by user or Cher via hacerExpresion tool)
      const incomingExpr = expressionTriggerRef.current;
      if (incomingExpr && incomingExpr.id !== lastSeenExprId) {
        lastSeenExprId = incomingExpr.id;
        lastInteractionAt = elapsed;
        yawnActive = false;
        yawnElapsed = 0;
        activeExpr = incomingExpr.type;
        exprElapsed = 0;
        const defaultDur: Record<AvatarExpression, number> = {
          neutral: 0.4,
          sonreir: 4.5,
          reir: 3.8,
          levantar_cejas: 2.8,
          fruncir_cejas: 2.8,
          sorprendida: 2.6,
          guinar: 1.5,
        };
        exprDuration = incomingExpr.durationMs
          ? THREE.MathUtils.clamp(incomingExpr.durationMs / 1000, 1.0, 9.0)
          : defaultDur[incomingExpr.type];
      }

      let exprWeight = 0;
      if (activeExpr !== "neutral") {
        exprElapsed += dt;
        if (exprElapsed >= exprDuration) {
          activeExpr = "neutral";
          exprElapsed = 0;
        } else {
          const attack = Math.min(1, exprElapsed / 0.24);
          const release = Math.min(1, (exprDuration - exprElapsed) / 0.48);
          exprWeight = Math.min(attack, release);
          exprWeight = exprWeight * exprWeight * (3 - 2 * exprWeight);
        }
      }

      let exprSmile = 0;
      let exprMouthOpen = 0;
      let exprMouthWide = 0;
      let exprLipRound = 0;
      let exprBrow = 0;
      let exprBrowAsym = 0;
      let exprHappySquint = 0;
      let exprWinkLeft = 0;
      let exprHeadRoll = 0;
      let exprHeadPitch = 0;

      if (exprWeight > 0.001) {
        switch (activeExpr) {
          case "sonreir":
            exprSmile = 1.0 * exprWeight;
            exprHappySquint = 0.48 * exprWeight;
            exprBrow = 0.24 * exprWeight;
            exprMouthOpen = 0.09 * exprWeight;
            exprMouthWide = 0.35 * exprWeight;
            exprHeadRoll = Math.sin(exprElapsed * 1.1) * 0.025 * exprWeight;
            break;
          case "reir": {
            const chuckle = Math.sin(exprElapsed * 11.5) * 0.5 + 0.5;
            const bounce = Math.sin(exprElapsed * 9.5);
            exprSmile = 1.0 * exprWeight;
            exprHappySquint = (0.68 + chuckle * 0.28) * exprWeight;
            exprBrow = (0.32 + chuckle * 0.22) * exprWeight;
            exprMouthOpen = (0.24 + chuckle * 0.46) * exprWeight;
            exprMouthWide = 0.48 * exprWeight;
            exprHeadRoll = bounce * 0.042 * exprWeight;
            exprHeadPitch = (-0.032 + chuckle * 0.048) * exprWeight;
            break;
          }
          case "levantar_cejas": {
            const wave = Math.sin(exprElapsed * 3.0);
            exprBrow = (0.96 + wave * 0.14) * exprWeight;
            exprBrowAsym = 0.28 * Math.sin(exprElapsed * 2.1) * exprWeight;
            exprHeadPitch = -0.028 * exprWeight;
            exprMouthOpen = 0.05 * exprWeight;
            break;
          }
          case "fruncir_cejas":
            exprBrow = -0.78 * exprWeight;
            exprBrowAsym = -0.06 * exprWeight;
            exprHeadPitch = 0.024 * exprWeight;
            break;
          case "sorprendida":
            exprBrow = 1.08 * exprWeight;
            exprMouthOpen = 0.34 * exprWeight;
            exprLipRound = 0.68 * exprWeight;
            exprMouthWide = -0.35 * exprWeight;
            exprHeadPitch = -0.042 * exprWeight;
            break;
          case "guinar":
            exprWinkLeft = 0.98 * exprWeight;
            exprBrow = 0.38 * exprWeight;
            exprBrowAsym = 0.34 * exprWeight;
            exprSmile = 0.72 * exprWeight;
            exprHappySquint = 0.32 * exprWeight;
            exprHeadRoll = -0.045 * exprWeight;
            break;
        }
      }

      // Combine speech viseme with natural yawn and requested expression
      const rawViseme = telemetry?.viseme;
      const speechOpen = rawViseme?.jawOpen ?? 0;
      const speechWide = rawViseme?.mouthWide ?? 0;
      const speechRound = rawViseme?.lipRound ?? 0;
      const speechSib = rawViseme?.sibilance ?? 0;

      const targetMouthOpen = Math.min(1, Math.max(speechOpen, yawnLevel * 0.94, exprMouthOpen));
      const baseWide = yawnLevel > 0.1 ? THREE.MathUtils.lerp(speechWide, -0.42, yawnLevel) : speechWide;
      const targetMouthWide =
        activeExpr === "reir" || activeExpr === "sorprendida" || activeExpr === "sonreir"
          ? THREE.MathUtils.lerp(baseWide, exprMouthWide, Math.min(1, exprWeight * 0.85))
          : baseWide;
      const targetLipRound = Math.max(speechRound, yawnLevel * 0.72, exprLipRound);
      const targetSibilance = speechSib * (1 - yawnLevel) * (1 - exprWeight * 0.5);

      mouthOpen = THREE.MathUtils.damp(
        mouthOpen,
        targetMouthOpen,
        targetMouthOpen > mouthOpen ? 24 : 12,
        dt,
      );
      mouthWide = THREE.MathUtils.damp(mouthWide, targetMouthWide, 12, dt);
      lipRound = THREE.MathUtils.damp(lipRound, targetLipRound, 12, dt);
      sibilance = THREE.MathUtils.damp(
        sibilance,
        targetSibilance,
        targetSibilance > sibilance ? 28 : 14,
        dt,
      );

      // Natural randomized eye blinking (fast close, soft open, occasional double blink)
      if (blinkPhase === "open") {
        nextBlinkIn -= dt;
        if (nextBlinkIn <= 0) {
          triggerBlink(true);
        }
      } else if (blinkPhase === "closing") {
        blinkTimer += dt / 0.075;
        blinkValue = Math.min(1, blinkTimer * blinkTimer);
        if (blinkTimer >= 1) {
          blinkPhase = "opening";
          blinkTimer = 0;
        }
      } else {
        blinkTimer += dt / 0.135;
        const u = Math.min(1, blinkTimer);
        blinkValue = 1 - u * (2 - u);
        if (blinkTimer >= 1) {
          blinkValue = 0;
          blinkPhase = "open";
          if (pendingDoubleBlink) {
            pendingDoubleBlink = false;
            nextBlinkIn = 0.14;
          } else {
            nextBlinkIn = 2.6 + Math.random() * 3.1;
          }
        }
      }

      const baseBlink = Math.max(blinkValue, yawnEyeSquint * 0.94);
      const effectiveBlinkLeft = Math.max(baseBlink, exprWinkLeft);
      const effectiveBlinkRight = baseBlink;

      // Natural eye saccades & thoughtful upward-side glance when thinking
      nextSaccadeIn -= dt;
      if (nextSaccadeIn <= 0) {
        if (thinkingNow) {
          gazeTargetX = thinkGlanceSide * (0.48 + Math.random() * 0.25);
          gazeTargetY = 0.52 + Math.random() * 0.22;
          nextSaccadeIn = 1.4 + Math.random() * 1.4;
        } else {
          const lookAtUser = Math.random() < 0.65;
          gazeTargetX = lookAtUser
            ? (Math.random() - 0.5) * 0.14
            : (Math.random() - 0.5) * 0.42;
          gazeTargetY = lookAtUser
            ? (Math.random() - 0.5) * 0.1
            : (Math.random() - 0.5) * 0.26;
          nextSaccadeIn = 1.8 + Math.random() * 2.8;
        }
      }

      if (thinkingNow && Math.abs(gazeTargetY) < 0.25) {
        gazeTargetX = thinkGlanceSide * 0.55;
        gazeTargetY = 0.58;
      }

      gazeX = THREE.MathUtils.damp(gazeX, gazeTargetX, thinkingNow ? 5.5 : 10, dt);
      gazeY = THREE.MathUtils.damp(gazeY, gazeTargetY, thinkingNow ? 5.5 : 10, dt);

      // Expressive eyebrow & warmth smile targets (conversational + on-demand expressions)
      const naturalBrow =
        yawnBrowBoost +
        thinkingMix * (0.28 + 0.18 * Math.sin(elapsed * 2.1)) +
        listeningMix * (0.10 + Math.min(0.45, inLevel * 0.85)) +
        speakingMix * (outMid * 0.46 - outLow * 0.10);
      const targetBrow = THREE.MathUtils.clamp(naturalBrow + exprBrow, -0.85, 1.12);
      browRaise = THREE.MathUtils.damp(browRaise, targetBrow, 9.0, dt);
      browAsym = THREE.MathUtils.damp(
        browAsym,
        exprBrowAsym + thinkingMix * thinkGlanceSide * 0.14,
        7.5,
        dt,
      );

      const naturalSmile =
        (speakingMix * (0.28 + outHigh * 0.24) + listeningMix * (0.18 + inLevel * 0.2)) *
        (1 - yawnLevel) *
        (1 - thinkingMix * 0.65);
      const targetSmile = Math.min(1, Math.max(naturalSmile, exprSmile));
      smile = THREE.MathUtils.damp(smile, targetSmile, exprSmile > 0.2 ? 8.5 : 4.2, dt);
      happySquint = THREE.MathUtils.damp(happySquint, Math.max(exprHappySquint, naturalSmile * 0.18), 8.0, dt);

      const totalEnergy = Math.min(1.4, inLevel * 0.9 + outLevel * 1.15);

      // Gentle pointer parallax
      pointerCurrent.x = THREE.MathUtils.damp(pointerCurrent.x, pointerTarget.x, 3.5, dt);
      pointerCurrent.y = THREE.MathUtils.damp(pointerCurrent.y, pointerTarget.y, 3.5, dt);

      camera.position.x = pointerCurrent.x * 0.24;
      camera.position.y = pointerCurrent.y * 0.16;
      camera.lookAt(0, 0, 0);

      const activeAvatar = avatarRef.current;
      const floatY = Math.sin(elapsed * 0.72) * 0.036 + yawnLevel * 0.024;
      paletteModeMix = THREE.MathUtils.damp(paletteModeMix, activeAvatar.paletteMode, 3.8, dt);

      // Sync backdrop shader
      backdropMat.uniforms.uTime.value = elapsed;
      backdropMat.uniforms.uPointer.value.copy(pointerCurrent);
      backdropMat.uniforms.uInputLevel.value = inLevel;
      backdropMat.uniforms.uOutputLevel.value = outLevel;
      backdropMat.uniforms.uListeningMix.value = listeningMix;
      backdropMat.uniforms.uSpeakingMix.value = speakingMix;
      backdropMat.uniforms.uThinkingMix.value = thinkingMix;
      backdropMat.uniforms.uPaletteMode.value = paletteModeMix;
      backdropMat.uniforms.uSpeakColorA.value.setRGB(
        activeAvatar.speakColorA[0],
        activeAvatar.speakColorA[1],
        activeAvatar.speakColorA[2],
      );
      backdropMat.uniforms.uSpeakColorB.value.setRGB(
        activeAvatar.speakColorB[0],
        activeAvatar.speakColorB[1],
        activeAvatar.speakColorB[2],
      );

      // Sync subtle sunray halo plane behind avatar (widens slightly for Believe headdress)
      const targetSunScaleX = activeAvatar.id === "believe" ? 1.12 : 1.0;
      const targetSunScaleY = activeAvatar.id === "believe" ? 1.06 : 1.0;
      sunrayMesh.scale.x = THREE.MathUtils.damp(sunrayMesh.scale.x, targetSunScaleX, 6.0, dt);
      sunrayMesh.scale.y = THREE.MathUtils.damp(sunrayMesh.scale.y, targetSunScaleY, 6.0, dt);
      sunrayMesh.position.y = floatY + (activeAvatar.id === "believe" ? 0.10 : 0.14);
      sunrayMat.uniforms.uTime.value = elapsed;
      sunrayMat.uniforms.uEnergy.value = totalEnergy;
      sunrayMat.uniforms.uSpeakingMix.value = speakingMix;
      sunrayMat.uniforms.uListeningMix.value = listeningMix;
      sunrayMat.uniforms.uThinkingMix.value = thinkingMix;
      sunrayMat.uniforms.uPaletteMode.value = paletteModeMix;
      sunrayMat.uniforms.uSpeakColorA.value.setRGB(
        activeAvatar.speakColorA[0],
        activeAvatar.speakColorA[1],
        activeAvatar.speakColorA[2],
      );
      sunrayMat.uniforms.uSpeakColorB.value.setRGB(
        activeAvatar.speakColorB[0],
        activeAvatar.speakColorB[1],
        activeAvatar.speakColorB[2],
      );

      // Smoothly adapt portrait plane dimensions so both looks frame distortion-free
      const targetScaleX = activeAvatar.planeSize[0] / avatarPlaneW;
      const targetScaleY = activeAvatar.planeSize[1] / avatarPlaneH;
      avatarMesh.scale.x = THREE.MathUtils.damp(avatarMesh.scale.x, targetScaleX, 10.0, dt);
      avatarMesh.scale.y = THREE.MathUtils.damp(avatarMesh.scale.y, targetScaleY, 10.0, dt);
      avatarMat.uniforms.uPlaneAspect.value = activeAvatar.planeSize[0] / activeAvatar.planeSize[1];

      // Sync active avatar texture, hair mask & exact facial landmarks
      const cached = textureCache.get(activeAvatar.id);
      if (cached) {
        if (avatarMat.uniforms.uTexture.value !== cached.tex) {
          avatarMat.uniforms.uTexture.value = cached.tex;
        }
        if (cached.maskTex && avatarMat.uniforms.uHairMaskTex.value !== cached.maskTex) {
          avatarMat.uniforms.uHairMaskTex.value = cached.maskTex;
        }
        avatarMat.uniforms.uHasHairMask.value = activeAvatar.hasHairMask && cached.maskTex ? 1 : 0;
        avatarMat.uniforms.uImgAspect.value = cached.aspect;
        avatarMat.uniforms.uHasTexture.value = 1;
      } else {
        avatarMat.uniforms.uHasTexture.value = 0;
        avatarMat.uniforms.uHasHairMask.value = 0;
      }
      avatarMat.uniforms.uHasHairCrystals.value = activeAvatar.hasHairCrystals ? 1 : 0;
      avatarMat.uniforms.uMouthPreOpen.value = activeAvatar.mouthPreOpen;
      avatarMat.uniforms.uTallMask.value = paletteModeMix;
      avatarMat.uniforms.uHairBreeze.value = activeAvatar.hairBreeze;

      avatarMat.uniforms.uImgSize.value.set(activeAvatar.imgSize[0], activeAvatar.imgSize[1]);
      avatarMat.uniforms.uFaceCenter.value.set(
        activeAvatar.faceCenter[0],
        activeAvatar.faceCenter[1],
      );
      avatarMat.uniforms.uZoomY.value = activeAvatar.zoomY;
      avatarMat.uniforms.uMouthCenterPx.value.set(
        activeAvatar.mouthCenterPx[0],
        activeAvatar.mouthCenterPx[1],
      );
      avatarMat.uniforms.uMouthScale.value = activeAvatar.mouthScale;
      avatarMat.uniforms.uTiltCos.value = activeAvatar.tiltCos;
      avatarMat.uniforms.uTiltSin.value = activeAvatar.tiltSin;
      avatarMat.uniforms.uSeamOffset.value = activeAvatar.seamOffset;
      avatarMat.uniforms.uEyeLeftPx.value.set(
        activeAvatar.eyeLeftPx[0],
        activeAvatar.eyeLeftPx[1],
      );
      avatarMat.uniforms.uEyeRightPx.value.set(
        activeAvatar.eyeRightPx[0],
        activeAvatar.eyeRightPx[1],
      );
      avatarMat.uniforms.uEyeRadiusPx.value.set(
        activeAvatar.eyeRadiusPx[0],
        activeAvatar.eyeRadiusPx[1],
      );
      avatarMat.uniforms.uBrowLiftPx.value = activeAvatar.browLiftPx;
      avatarMat.uniforms.uSpeakColorA.value.setRGB(
        activeAvatar.speakColorA[0],
        activeAvatar.speakColorA[1],
        activeAvatar.speakColorA[2],
      );
      avatarMat.uniforms.uSpeakColorB.value.setRGB(
        activeAvatar.speakColorB[0],
        activeAvatar.speakColorB[1],
        activeAvatar.speakColorB[2],
      );

      // Living head posture: thinking tilt, attentive listening nod, conversational sway, yawn stretch
      const thinkRoll = thinkingMix * thinkGlanceSide * 0.048;
      const idleRoll = Math.sin(elapsed * 0.55) * 0.012;
      const listenNod = listeningMix * Math.sin(elapsed * 3.1) * Math.min(0.035, inLevel * 0.06);
      const speakNod = speakingMix * Math.sin(elapsed * 2.4) * Math.min(0.028, outMid * 0.055);
      const thinkYaw = thinkingMix * thinkGlanceSide * 0.065;

      avatarMesh.position.y = floatY + 0.14;
      avatarMesh.rotation.y = pointerCurrent.x * 0.12 + thinkYaw + Math.sin(elapsed * 0.42) * 0.018;
      avatarMesh.rotation.x = -pointerCurrent.y * 0.08 + yawnHeadPitch + listenNod + speakNod + exprHeadPitch;
      avatarMesh.rotation.z = idleRoll + thinkRoll + speakingMix * Math.sin(elapsed * 1.35) * 0.014 + exprHeadRoll;

      avatarMat.uniforms.uTime.value = elapsed;
      avatarMat.uniforms.uInLevel.value = inLevel;
      avatarMat.uniforms.uOutLow.value = outLow;
      avatarMat.uniforms.uOutMid.value = outMid;
      avatarMat.uniforms.uOutHigh.value = outHigh;
      avatarMat.uniforms.uMouthOpen.value = mouthOpen;
      avatarMat.uniforms.uMouthWide.value = mouthWide;
      avatarMat.uniforms.uLipRound.value = lipRound;
      avatarMat.uniforms.uSibilance.value = sibilance;
      avatarMat.uniforms.uBlinkLeft.value = effectiveBlinkLeft;
      avatarMat.uniforms.uBlinkRight.value = effectiveBlinkRight;
      avatarMat.uniforms.uGaze.value.set(gazeX, gazeY);
      avatarMat.uniforms.uBrowRaise.value = browRaise;
      avatarMat.uniforms.uBrowAsym.value = browAsym;
      avatarMat.uniforms.uHappySquint.value = happySquint;
      avatarMat.uniforms.uSmile.value = smile;
      avatarMat.uniforms.uYawn.value = yawnLevel;
      avatarMat.uniforms.uListeningMix.value = listeningMix;
      avatarMat.uniforms.uSpeakingMix.value = speakingMix;
      avatarMat.uniforms.uThinkingMix.value = thinkingMix;

      // Smooth live appearance transitions (hair, iris eye color, lipstick)
      const appState = appearanceRef.current;
      const targetHairMix = appState.hairColor ? 1 : 0;
      const targetEyeMix = appState.eyeColor ? 1 : 0;
      const targetLipMix = appState.lipColor ? 1 : 0;

      if (appState.hairColor) {
        const [r, g, b] = hexToRgbNorm(appState.hairColor);
        targetColTmp.setRGB(r, g, b);
        hairColCur.lerp(targetColTmp, 1 - Math.exp(-5.0 * dt));
      }
      if (appState.eyeColor) {
        const [r, g, b] = hexToRgbNorm(appState.eyeColor);
        targetColTmp.setRGB(r, g, b);
        eyeColCur.lerp(targetColTmp, 1 - Math.exp(-5.5 * dt));
      }
      if (appState.lipColor) {
        const [r, g, b] = hexToRgbNorm(appState.lipColor);
        targetColTmp.setRGB(r, g, b);
        lipColCur.lerp(targetColTmp, 1 - Math.exp(-5.5 * dt));
      }

      hairMix = THREE.MathUtils.damp(hairMix, targetHairMix, 5.0, dt);
      eyeMix = THREE.MathUtils.damp(eyeMix, targetEyeMix, 5.5, dt);
      lipMix = THREE.MathUtils.damp(lipMix, targetLipMix, 5.5, dt);

      avatarMat.uniforms.uIrisLeftPx.value.set(
        activeAvatar.irisLeftPx[0],
        activeAvatar.irisLeftPx[1],
      );
      avatarMat.uniforms.uIrisRightPx.value.set(
        activeAvatar.irisRightPx[0],
        activeAvatar.irisRightPx[1],
      );
      avatarMat.uniforms.uIrisRadiusPx.value = activeAvatar.irisRadiusPx;
      avatarMat.uniforms.uHairColor.value.copy(hairColCur);
      avatarMat.uniforms.uHairMix.value = hairMix;
      avatarMat.uniforms.uEyeColor.value.copy(eyeColCur);
      avatarMat.uniforms.uEyeMix.value = eyeMix;
      avatarMat.uniforms.uLipColor.value.copy(lipColCur);
      avatarMat.uniforms.uLipMix.value = lipMix;

      // 3D perspective moving binary matrix tunnel
      binaryMat.uniforms.uTime.value = elapsed;
      binaryMat.uniforms.uEnergy.value = totalEnergy;
      binaryMat.uniforms.uListeningMix.value = listeningMix;
      binaryMat.uniforms.uSpeakingMix.value = speakingMix;
      binaryMat.uniforms.uThinkingMix.value = thinkingMix;
      binaryMat.uniforms.uPaletteMode.value = paletteModeMix;
      binaryMat.uniforms.uPointer.value.copy(pointerCurrent);
      binaryMat.uniforms.uSpeakColorA.value.setRGB(
        activeAvatar.speakColorA[0],
        activeAvatar.speakColorA[1],
        activeAvatar.speakColorA[2],
      );
      binaryMat.uniforms.uSpeakColorB.value.setRGB(
        activeAvatar.speakColorB[0],
        activeAvatar.speakColorB[1],
        activeAvatar.speakColorB[2],
      );

      if (composer) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

      scheduleNext();
    }

    tick();

    return () => {
      isDisposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);

      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerleave", handlePointerLeave);
      window.removeEventListener("resize", handleResize);
      renderer.domElement.removeEventListener("webglcontextlost", handleContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", handleContextRestored);

      backdropGeo.dispose();
      backdropMat.dispose();
      sunrayGeo.dispose();
      sunrayMat.dispose();
      avatarGeo.dispose();
      avatarMat.dispose();
      placeholderTex.dispose();
      for (const entry of textureCache.values()) {
        entry.tex.dispose();
        entry.maskTex?.dispose();
      }
      textureCache.clear();
      binaryGeo.dispose();
      binaryMat.dispose();
      binaryAtlas.dispose();
      if (composer) {
        composer.dispose();
      }
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [audioEngineRef]);

  if (webglUnavailable) {
    return (
      <div
        className="fixed inset-0 flex items-center justify-center"
        style={{
          background:
            "radial-gradient(circle at 50% 48%, rgba(168, 206, 255, 0.42) 0%, rgba(56, 112, 178, 0.22) 26%, rgba(14, 22, 42, 0.92) 52%, #050811 82%)",
        }}
      >
        <div className="relative h-64 w-64 overflow-hidden rounded-full shadow-[0_0_120px_rgba(150,198,255,0.48)]">
          <img
            src={avatar.imageUrl}
            alt={avatar.name}
            className="h-full w-full object-cover"
            style={{ objectPosition: avatar.thumbPosition }}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      className="fixed inset-0 z-0 h-full w-full overflow-hidden select-none"
      aria-hidden="true"
    />
  );
}
