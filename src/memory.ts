export type MemoryCategory =
  | "nombre"
  | "nacimiento"
  | "preferencia"
  | "meta"
  | "situacion"
  | "otro";

export interface MemoryItem {
  id: string;
  categoria: MemoryCategory;
  clave: string;
  valor: string;
  updatedAt: number;
}

export const MEMORY_STORAGE_KEY = "sona_cher_memories_v1";
const MAX_MEMORIES = 60;

export const MEMORY_CATEGORY_LABELS: Record<MemoryCategory, string> = {
  nombre: "Nombre",
  nacimiento: "Nacimiento",
  preferencia: "Preferencia",
  meta: "Meta",
  situacion: "Situación",
  otro: "Otro",
};

export const MEMORY_CATEGORY_OPTIONS: Array<{ value: MemoryCategory; label: string }> = [
  { value: "nombre", label: "Nombre" },
  { value: "nacimiento", label: "Nacimiento" },
  { value: "preferencia", label: "Preferencia" },
  { value: "meta", label: "Meta" },
  { value: "situacion", label: "Situación personal" },
  { value: "otro", label: "Otro" },
];

const VALID_CATEGORIES = new Set<MemoryCategory>([
  "nombre",
  "nacimiento",
  "preferencia",
  "meta",
  "situacion",
  "otro",
]);

export function normalizeCategory(raw: unknown): MemoryCategory {
  const s = String(raw ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  if (VALID_CATEGORIES.has(s as MemoryCategory)) {
    return s as MemoryCategory;
  }
  if (s.includes("nacim") || s.includes("fecha") || s.includes("hora") || s.includes("lugar")) {
    return "nacimiento";
  }
  if (s.includes("nombre") || s.includes("apodo") || s.includes("identidad")) {
    return "nombre";
  }
  if (s.includes("prefer") || s.includes("gusto") || s.includes("interes")) {
    return "preferencia";
  }
  if (s.includes("meta") || s.includes("objetivo") || s.includes("proposito") || s.includes("plan")) {
    return "meta";
  }
  if (s.includes("situacion") || s.includes("contexto") || s.includes("vida") || s.includes("emocion")) {
    return "situacion";
  }
  return "otro";
}

function normalizeKey(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
}

function createId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `mem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export const DEFAULT_USER_NAME = "José Ángel";

export function ensureDefaultNameMemory(items: MemoryItem[]): MemoryItem[] {
  const hasName = items.some((m) => m.categoria === "nombre" && m.valor.trim().length > 0);
  if (hasName) return items;
  return [
    {
      id: "mem_default_jose_angel",
      categoria: "nombre" as const,
      clave: "Nombre",
      valor: DEFAULT_USER_NAME,
      updatedAt: Date.now(),
    },
    ...items,
  ].slice(0, MAX_MEMORIES);
}

export function loadMemories(): MemoryItem[] {
  try {
    const raw = window.localStorage.getItem(MEMORY_STORAGE_KEY);
    if (!raw) return ensureDefaultNameMemory([]);
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return ensureDefaultNameMemory([]);
    const result: MemoryItem[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const valor = String((entry as Record<string, unknown>).valor ?? "").trim();
      if (!valor) continue;
      const categoria = normalizeCategory((entry as Record<string, unknown>).categoria);
      const rawClave = String((entry as Record<string, unknown>).clave ?? "").trim();
      const clave = rawClave || MEMORY_CATEGORY_LABELS[categoria];
      const id =
        typeof (entry as Record<string, unknown>).id === "string" &&
        String((entry as Record<string, unknown>).id).trim()
          ? String((entry as Record<string, unknown>).id)
          : createId();
      const rawUpdated = Number((entry as Record<string, unknown>).updatedAt);
      const updatedAt = Number.isFinite(rawUpdated) && rawUpdated > 0 ? rawUpdated : Date.now();
      result.push({
        id,
        categoria,
        clave: clave.slice(0, 80),
        valor: valor.slice(0, 500),
        updatedAt,
      });
      if (result.length >= MAX_MEMORIES) break;
    }
    return ensureDefaultNameMemory(result);
  } catch {
    return ensureDefaultNameMemory([]);
  }
}

export function saveMemories(items: MemoryItem[]): void {
  try {
    window.localStorage.setItem(MEMORY_STORAGE_KEY, JSON.stringify(items.slice(0, MAX_MEMORIES)));
  } catch {
    // ignore storage quota errors
  }
}

export function upsertMemory(
  existing: MemoryItem[],
  incoming: { categoria: unknown; clave?: string; valor: string },
): MemoryItem[] {
  const cleanValor = incoming.valor.trim().slice(0, 500);
  if (!cleanValor) return existing;

  const categoria = normalizeCategory(incoming.categoria);
  const cleanClave = (incoming.clave?.trim() || MEMORY_CATEGORY_LABELS[categoria]).slice(0, 80);
  const incomingNormKey = normalizeKey(cleanClave);
  const now = Date.now();

  const matchIndex = existing.findIndex((item) => {
    if (categoria === "nombre" && item.categoria === "nombre") {
      return true;
    }
    return normalizeKey(item.clave) === incomingNormKey && item.categoria === categoria;
  });

  if (matchIndex >= 0) {
    const next = [...existing];
    next[matchIndex] = {
      ...next[matchIndex],
      categoria,
      clave: cleanClave,
      valor: cleanValor,
      updatedAt: now,
    };
    return next;
  }

  const created: MemoryItem = {
    id: createId(),
    categoria,
    clave: cleanClave,
    valor: cleanValor,
    updatedAt: now,
  };
  return [created, ...existing].slice(0, MAX_MEMORIES);
}

export function removeMemory(existing: MemoryItem[], id: string): MemoryItem[] {
  return existing.filter((item) => item.id !== id);
}

export function formatMemoryFingerprint(items: MemoryItem[]): string {
  return items
    .map((m) => `${m.categoria}:${m.clave}=${m.valor}`)
    .sort()
    .join("|");
}
