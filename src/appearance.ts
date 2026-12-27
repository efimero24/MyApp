export interface AppearanceState {
  hairColor: string | null;
  eyeColor: string | null;
  lipColor: string | null;
}

export interface AppearancePatch {
  hairColor?: string | null;
  eyeColor?: string | null;
  lipColor?: string | null;
  resetAll?: boolean;
  label?: string;
}

export const DEFAULT_APPEARANCE: AppearanceState = {
  hairColor: null,
  eyeColor: null,
  lipColor: null,
};

const STORAGE_KEY = "sona_cher_appearance_v1";

// Palettes inspired by the user's attached Cher reference photos
// (Believe fiery red, dark burgundy/black with blue eyes, warm amber-hazel eyes, glossy coral/terracotta lips)
export const HAIR_PRESETS: Record<string, string | null> = {
  original: null,
  platino: "#ebe7e3",
  blanco: "#f0ece8",
  rojo: "#c62420",
  roja: "#c62420",
  pelirrojo: "#c63c1f",
  pelirroja: "#c63c1f",
  carmesi: "#a81b22",
  cobrizo: "#963420",
  cobre: "#963420",
  burdeos: "#6f1d28",
  vino: "#621826",
  caoba: "#5b2420",
  negro: "#19171c",
  negra: "#19171c",
  azabache: "#141318",
  castano: "#4c2f21",
  castano_claro: "#7c563a",
  cafe: "#482c1f",
  marron: "#523222",
  chocolate: "#3e2318",
  rubio: "#d4a962",
  rubia: "#d4a962",
  dorado: "#cfa04f",
  miel: "#b58446",
  cenizo: "#a8a19a",
  gris: "#9ea4ad",
  plata: "#b8bec8",
  plateado: "#b8bec8",
  morado: "#6e2e99",
  violeta: "#7e3db5",
  lila: "#a678d6",
  rosa: "#cc5c90",
  fucsia: "#bd2f72",
  azul: "#1f53a6",
  turquesa: "#1e8b94",
  verde: "#1f7d52",
  esmeralda: "#177048",
};

export const EYE_PRESETS: Record<string, string | null> = {
  original: null,
  azul: "#5c9ce6",
  azules: "#5c9ce6",
  azul_hielo: "#82c5f2",
  celeste: "#74bef0",
  celestes: "#74bef0",
  turquesa: "#2cb3b8",
  verde: "#3c9c62",
  verdes: "#3c9c62",
  esmeralda: "#248f56",
  miel: "#b57f38",
  ambar: "#bf8130",
  avellana: "#8c6533",
  dorado: "#bd8d38",
  cafe: "#613a1e",
  cafes: "#613a1e",
  marron: "#5c361c",
  marrones: "#5c361c",
  negro: "#221c1a",
  negros: "#221c1a",
  gris: "#8f9aa8",
  grises: "#8f9aa8",
  violeta: "#8b5ad9",
  violetas: "#8b5ad9",
  morado: "#7e48cc",
  morados: "#7e48cc",
  rojo: "#b83030",
  rojos: "#b83030",
  rosa: "#d46a9c",
};

export const LIP_PRESETS: Record<string, string | null> = {
  original: null,
  nude: "#c98c7a",
  durazno: "#d98268",
  coral: "#d96a56",
  salmon: "#de7460",
  terracota: "#b55d52",
  rojo: "#bf1d2b",
  rojos: "#bf1d2b",
  carmesi: "#a81828",
  cereza: "#b01e35",
  vino: "#731c2e",
  burdeos: "#6b1b2c",
  ciruela: "#6b2448",
  rosa: "#d45d89",
  rosado: "#d45d89",
  rosados: "#d45d89",
  fucsia: "#c73276",
  magenta: "#ba2a6e",
  morado: "#7a366c",
  violeta: "#733482",
  cafe: "#874e40",
  marron: "#7c4538",
  chocolate: "#5e3028",
  negro: "#2a171f",
  negros: "#2a171f",
  brillo: "#dc7e6e",
};

export const STYLE_PRESETS: Record<string, AppearancePatch> = {
  original: {
    hairColor: null,
    eyeColor: null,
    lipColor: null,
    resetAll: true,
    label: "Look original",
  },
  // Inspired by images__6__31c42f5a.jpeg & images__8__5121f183.jpeg (Believe red hair look)
  believe_rojo: {
    hairColor: "#c62420",
    eyeColor: "#a87436",
    lipColor: "#d66858",
    label: "Estilo Believe rojo",
  },
  // Inspired by images__4__81ab2bc6.jpeg & Cher--Believe_45a4ba5e.jpg (Dark/burgundy + crystal blue eyes)
  believe_azul: {
    hairColor: "#26161b",
    eyeColor: "#6aaee8",
    lipColor: "#d97562",
    label: "Estilo Believe oscuro",
  },
  // Inspired by images__8__5121f183.jpeg (Copper-crimson + hazel-amber + muted rose-terracotta)
  cobrizo: {
    hairColor: "#942b24",
    eyeColor: "#9c7036",
    lipColor: "#b55d52",
    label: "Estilo cobrizo",
  },
};

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export function isValidHexColor(value: string | null | undefined): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value.trim());
}

export function hexToRgbNorm(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return [1, 1, 1];
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return [1, 1, 1];
  return [r, g, b];
}

export function resolveColorToken(
  raw: string | null | undefined,
  presets: Record<string, string | null>,
): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const norm = normalize(raw).replace(/\s+/g, "_");
  if (!norm) return undefined;
  if (
    norm === "original" ||
    norm === "normal" ||
    norm === "natural" ||
    norm === "default" ||
    norm === "anterior" ||
    norm === "quitar" ||
    norm === "restaurar"
  ) {
    return null;
  }
  if (isValidHexColor(raw)) return raw.trim().toLowerCase();
  if (norm in presets) return presets[norm];

  // Compound color helpers (e.g., "azul_claro", "rojo_oscuro", "castano_claro")
  const tokens = norm.split("_");
  for (const tok of tokens) {
    if (tok in presets && presets[tok] !== undefined) {
      return presets[tok];
    }
  }
  if (norm.includes("hielo") || norm.includes("claro") || norm.includes("celeste")) {
    if ("azul_hielo" in presets) return presets.azul_hielo;
  }
  if (norm.includes("carmesi") || norm.includes("crimson") || norm.includes("fuego")) {
    if ("carmesi" in presets) return presets.carmesi;
  }
  if (norm.includes("burdeo") || norm.includes("burgundy") || norm.includes("bordo")) {
    if ("burdeos" in presets) return presets.burdeos;
  }
  if (norm.includes("caoba") || norm.includes("mahogany")) {
    if ("caoba" in presets) return presets.caoba;
  }
  if (norm.includes("ambar") || norm.includes("honey") || norm.includes("hazel")) {
    if ("miel" in presets) return presets.miel;
  }
  if (norm.includes("esmeralda") || norm.includes("emerald")) {
    if ("esmeralda" in presets) return presets.esmeralda;
  }
  if (norm.includes("borgo")) {
    if ("burdeos" in presets) return presets.burdeos;
  }
  if (norm.includes("red") || norm.includes("roj")) return presets.rojo ?? null;
  if (norm.includes("blue") || norm.includes("azul")) return presets.azul ?? null;
  if (norm.includes("green") || norm.includes("verd")) return presets.verde ?? null;
  if (norm.includes("black") || norm.includes("negr")) return presets.negro ?? null;
  if (norm.includes("blonde") || norm.includes("rubi")) return presets.rubio ?? null;
  if (norm.includes("brown") || norm.includes("casta") || norm.includes("marro") || norm.includes("cafe")) {
    return presets.castano ?? presets.cafe ?? null;
  }
  if (norm.includes("pink") || norm.includes("rosa")) return presets.rosa ?? null;
  if (norm.includes("purple") || norm.includes("morad") || norm.includes("violet")) {
    return presets.violeta ?? presets.morado ?? null;
  }
  if (norm.includes("coral") || norm.includes("durazn") || norm.includes("peach")) {
    return presets.coral ?? null;
  }
  return undefined;
}

export function applyAppearancePatch(
  prev: AppearanceState,
  patch: AppearancePatch,
): AppearanceState {
  if (patch.resetAll) {
    return { ...DEFAULT_APPEARANCE };
  }
  return {
    hairColor: patch.hairColor !== undefined ? patch.hairColor : prev.hairColor,
    eyeColor: patch.eyeColor !== undefined ? patch.eyeColor : prev.eyeColor,
    lipColor: patch.lipColor !== undefined ? patch.lipColor : prev.lipColor,
  };
}

export function loadAppearance(): AppearanceState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE };
    const parsed = JSON.parse(raw) as Partial<AppearanceState>;
    return {
      hairColor: isValidHexColor(parsed.hairColor) ? parsed.hairColor : null,
      eyeColor: isValidHexColor(parsed.eyeColor) ? parsed.eyeColor : null,
      lipColor: isValidHexColor(parsed.lipColor) ? parsed.lipColor : null,
    };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

export function saveAppearance(state: AppearanceState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

const COLOR_WORD_RE =
  "(azul(?:es)?\\s+(?:hielo|claro|oscuro|cielo)|castan[oa]\\s+(?:claro|oscuro)|rosa\\s+(?:seco|claro|oscuro|fuerte)|" +
  "platino|blanco|rojo|roja|rojos|pelirrojo|pelirroja|carmesi|cobrizo|cobre|burdeos|borgo[nñ]a|vino|caoba|" +
  "negro|negra|negros|azabache|casta[nñ]o|casta[nñ]a|cafe|cafes|marron|marrones|chocolate|rubio|rubia|dorado|" +
  "miel|ambar|avellana|cenizo|gris|grises|plata|plateado|morado|morada|morados|violeta|violetas|lila|" +
  "rosa|rosado|rosados|fucsia|magenta|azul|azules|celeste|celestes|turquesa|verde|verdes|esmeralda|" +
  "coral|durazno|salmon|terracota|cereza|ciruela|nude|original|normal|natural)";

function matchFeatureColor(
  normText: string,
  featurePattern: string,
  presets: Record<string, string | null>,
): string | null | undefined {
  const re = new RegExp(`(?:${featurePattern})\\s+(?:de\\s+color\\s+|color\\s+|en\\s+|a\\s+|de\\s+)?${COLOR_WORD_RE}`, "i");
  const m = normText.match(re);
  if (m && m[1]) {
    return resolveColorToken(m[1], presets);
  }
  const reBack = new RegExp(`${COLOR_WORD_RE}\\s+(?:en\\s+)?(?:el\\s+|los\\s+|la\\s+|las\\s+|tu\\s+|tus\\s+)?(?:${featurePattern})`, "i");
  const mb = normText.match(reBack);
  if (mb && mb[1]) {
    return resolveColorToken(mb[1], presets);
  }
  return undefined;
}

export function detectAppearanceIntent(text: string): AppearancePatch | null {
  const norm = normalize(text);
  if (!norm) return null;

  // Full reset commands
  if (
    /\b(vuelve|regresa|restaura|quita|resetea)\b.*\b(original|normal|natural|como antes)\b/.test(norm) ||
    /\blook\s+original\b/.test(norm) ||
    /\bapariencia\s+original\b/.test(norm)
  ) {
    return { ...STYLE_PRESETS.original };
  }

  // Named reference style presets
  if (/\bbelieve\b.*\b(roj|pelirroj|carmesi|cobre|cobriz)/.test(norm)) {
    return { ...STYLE_PRESETS.believe_rojo };
  }
  if (/\bbelieve\b.*\b(azul|oscur|negr|burdeo)/.test(norm)) {
    return { ...STYLE_PRESETS.believe_azul };
  }

  // Must carry change/appearance intent or clear feature+color phrase
  const hasActionVerb =
    /\b(cambia|cambiate|pon|ponte|pintate|tine|tinete|usa|puedes|quiero|hazte|deja|lucir|probar|prueba|volver|vuelve)\b/.test(
      norm,
    );
  const mentionsFeature = /\b(pelo|cabello|melena|flequillo|ojos?|iris|mirada|labios?|boca|labial|pintalabios)\b/.test(
    norm,
  );
  if (!mentionsFeature) return null;
  if (!hasActionVerb && !/\bcolor\b/.test(norm) && !/\b(de|con)\s+(?:pelo|cabello|ojos|labios)\b/.test(norm)) {
    return null;
  }

  const hair = matchFeatureColor(norm, "pelo|cabello|melena|flequillo", HAIR_PRESETS);
  const eye = matchFeatureColor(norm, "ojos?|iris|mirada", EYE_PRESETS);
  const lip = matchFeatureColor(norm, "labios?|labial|pintalabios|boca", LIP_PRESETS);

  if (hair === undefined && eye === undefined && lip === undefined) {
    return null;
  }

  const patch: AppearancePatch = {};
  if (hair !== undefined) patch.hairColor = hair;
  if (eye !== undefined) patch.eyeColor = eye;
  if (lip !== undefined) patch.lipColor = lip;
  return patch;
}
