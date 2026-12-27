export type AvatarId = "cher" | "believe";

export interface AvatarProfile {
  id: AvatarId;
  name: string;
  voice: string;
  imageUrl: string;
  thumbPosition: string;
  imgSize: [number, number];
  // World-space plane size [width, height] for distortion-free framing
  planeSize: [number, number];
  faceCenter: [number, number];
  zoomY: number;
  // Enable Strong Enough platinum-hair mask & diamond hair-crystal glints
  hasHairMask: boolean;
  hasHairCrystals: boolean;
  // Subtle flag (0..1) if the source photo already has a slightly parted mouth showing teeth
  mouthPreOpen: number;
  // 0 = full 5-color cycle (Strong Enough untouched), 1 = green & turquoise only (Believe)
  paletteMode: number;
  // 0 = still hair, 1 = subtle natural breeze flowing through hair & filaments
  hairBreeze: number;
  // Measured mouth center in WebGL pixel coordinates (y from bottom = height - y_top)
  mouthCenterPx: [number, number];
  // Scale factor relative to 182px reference mouth width
  mouthScale: number;
  // Rotation into mouth-aligned axes: cos/sin of tilt angle
  tiltCos: number;
  tiltSin: number;
  seamOffset: number;
  // Measured eye centers in WebGL pixel coordinates (y from bottom = height - y_top)
  eyeLeftPx: [number, number];
  eyeRightPx: [number, number];
  // Half-width and half-height of visible eye aperture in image pixels
  eyeRadiusPx: [number, number];
  // Distance above eye center to eyebrow arch in image pixels
  browLiftPx: number;
  // Exact iris centers & radius in WebGL pixel coordinates (y from bottom = height - y_top)
  irisLeftPx: [number, number];
  irisRightPx: [number, number];
  irisRadiusPx: number;
  // Speaking glow palette (RGB 0..1)
  speakColorA: [number, number, number];
  speakColorB: [number, number, number];
}

export const AVATARS: AvatarProfile[] = [
  {
    id: "cher",
    name: "Strong Enough",
    voice: "es-419-commercial-6",
    imageUrl: "/assets/aistudio/images__1__e2d3de7c.jpeg",
    thumbPosition: "52% 28%",
    imgSize: [335, 597],
    planeSize: [1.96, 3.08],
    faceCenter: [0.50, 0.535],
    zoomY: 0.87,
    hasHairMask: true,
    hasHairCrystals: true,
    mouthPreOpen: 0,
    paletteMode: 0,
    hairBreeze: 1,
    mouthCenterPx: [178, 597 - 297],
    mouthScale: 0.43,
    tiltCos: 0.9969,
    tiltSin: -0.0787,
    seamOffset: -1.0,
    eyeLeftPx: [124, 597 - 172],
    eyeRightPx: [223, 597 - 167.5],
    eyeRadiusPx: [28, 9.5],
    browLiftPx: 23,
    irisLeftPx: [125.5, 597 - 171.5],
    irisRightPx: [221.5, 597 - 167.5],
    irisRadiusPx: 9.0,
    speakColorA: [0.84, 0.86, 1.0],
    speakColorB: [0.98, 0.70, 0.84],
  },
  {
    id: "believe",
    name: "Believe",
    voice: "es-419-commercial-6",
    imageUrl: "/assets/aistudio/cher_believe_hd.jpg",
    thumbPosition: "50% 34%",
    imgSize: [848, 1264],
    planeSize: [2.04, 3.04],
    faceCenter: [0.50, 0.50],
    zoomY: 0.98,
    hasHairMask: false,
    hasHairCrystals: false,
    mouthPreOpen: 0,
    paletteMode: 1,
    hairBreeze: 1,
    mouthCenterPx: [426, 1264 - 739],
    mouthScale: 0.95,
    tiltCos: 1.0,
    tiltSin: 0.0,
    seamOffset: 0.0,
    eyeLeftPx: [322, 1264 - 501],
    eyeRightPx: [523, 1264 - 502],
    eyeRadiusPx: [46, 19],
    browLiftPx: 50,
    irisLeftPx: [322, 1264 - 501],
    irisRightPx: [523, 1264 - 502],
    irisRadiusPx: 22.0,
    speakColorA: [0.22, 0.94, 0.88],
    speakColorB: [0.26, 0.98, 0.54],
  },
];

export const DEFAULT_AVATAR: AvatarProfile = AVATARS[0];

export function getAvatarById(id?: string): AvatarProfile {
  if (!id) return DEFAULT_AVATAR;
  return AVATARS.find((a) => a.id === id) ?? DEFAULT_AVATAR;
}

export function detectLookIntent(text: string): AvatarId | null {
  const norm = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (
    /\b(look|estilo|avatar|imagen|foto|cambia\s+a|cambiate\s+a|usa|ponte|pon\s+el|quiero\s+(?:ver|el)?)\b[\s\S]{0,24}\bbelieve\b/.test(
      norm,
    ) ||
    /\bbelieve\s+(look|estilo|avatar)\b/.test(norm) ||
    /^\s*believe\s*[.!?]*\s*$/.test(norm)
  ) {
    return "believe";
  }
  if (
    /\b(strong\s*enoug?h?t?|look\s+original|vuelve\s+a\s+strong|tu\s+look\s+anterior|primer\s+look)\b/.test(
      norm,
    )
  ) {
    return "cher";
  }
  return null;
}
