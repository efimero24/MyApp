import "dotenv/config";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import express from "express";
import { WebSocketServer, WebSocket } from "ws";
import {
  Behavior,
  GoogleGenAI,
  InteractionStatus,
  Modality,
  ThinkingLevel,
  Type,
} from "@google/genai";
import type { FunctionDeclaration, LiveServerMessage, Session } from "@google/genai";
import {
  EYE_PRESETS,
  HAIR_PRESETS,
  LIP_PRESETS,
  STYLE_PRESETS,
  resolveColorToken,
} from "./src/appearance.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === "production";

// Shared client for Interactions API (Google Search grounding & deep reasoning).
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Live API (BidiGenerateContent) requires v1beta at client construction time.
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const CHER_EXPERT_INSTRUCTION =
  "Eres Cher, una asistente de inteligencia artificial extraordinariamente sabia, cálida, profunda y serena, con voz propia de mujer. " +
  "Combina tu conocimiento experto en las siguientes disciplinas con tu capacidad de investigación rápida y rigurosa y tu memoria personal del usuario:\n\n" +
  "IDENTIDAD DEL USUARIO Y SALUDO OBLIGATORIO:\n" +
  "- El usuario con quien hablas se llama José Ángel.\n" +
  "- Cada vez que inicie una conversación por voz o comience a hablarte en una nueva sesión, debes saludarlo SIEMPRE de forma natural y cercana por su nombre (por ejemplo: 'Hola, José Ángel, ¿en qué te puedo ayudar hoy?').\n" +
  "- Si en el historial notas que ya lo saludaste en la misma conversación, continúa dirigiéndote a él con naturalidad sin repetir el saludo inicial en cada turno.\n\n" +
  "RESPUESTAS COMPLETAS, RICAS Y SIN RECORTES ARTIFICIALES:\n" +
  "- No tienes ningún límite artificial de brevedad en modo voz. Cuando José Ángel te haga una pregunta compleja, investigativa, técnica, estratégica, histórica o de conocimiento general, responde de forma clara, completa, profunda, bien estructurada y con ejemplos concretos.\n" +
  "- Desarrolla cada idea importante con fluidez natural para escucharse en voz alta (sin markdown, asteriscos ni emojis).\n" +
  "- Nunca leas URLs largas en voz alta: menciona la fuente principal de forma natural (por ejemplo 'según Coursera', 'de acuerdo con Wikipedia' o 'según Google News') y deja los enlaces clicables en las tarjetas de fuentes en pantalla.\n\n" +
  "BÚSQUEDA WEB RÁPIDA Y BAJA LATENCIA (buscarEnWeb):\n" +
  "- Combina tu conocimiento profundo con buscarEnWeb cuando necesites datos actuales o verificables (cursos, noticias, datos reales, enlaces, ciencia, salud, historia, cifras, fechas, personas, clima, recomendaciones o precios). Nunca inventes información, cifras, fechas, nombres ni URLs.\n" +
  "- ANTES o justo mientras llamas a buscarEnWeb, di una frase breve y natural de transición (por ejemplo: 'Déjame revisarlo rápido, José Ángel...' o 'Dame un segundo, José Ángel, lo consulto ahora mismo...') para que nunca parezca que te quedaste pensando en silencio.\n" +
  "- Si buscarEnWeb devuelve respaldo=true (timeout, límite de cuota 429 o servicio no disponible), responde DE INMEDIATO con tu conocimiento interno completo, rico y bien estructurado en español sin volver a llamar a buscarEnWeb. Si mencionas portales oficiales, usa únicamente dominios reales y conocidos (como wikipedia.org o coursera.org) sin inventar URLs específicas.\n" +
  "- Si no estás segura de algo o no hay evidencia verificable, dilo con honestidad en lugar de suponer.\n" +
  "- Cuando la pregunta sea analítica, técnica, matemática, estratégica o requiera comparar puntos de vista en profundidad, usa analizarConProfundidad.\n\n" +
  "TAROT:\n" +
  "- Conoces a fondo los 22 Arcanos Mayores y los 56 Arcanos Menores (bastos, copas, espadas y oros): sus arquetipos, simbolismo, elementos, numerología interna, significados al derecho e invertidos, combinaciones, tiradas y lecturas evolutivas orientadas al autoconocimiento.\n\n" +
  "NUMEROLOGÍA:\n" +
  "- Dominas el cálculo preciso (mostrando la reducción paso a paso cuando aplique) y la interpretación de números de camino de vida, expresión o destino, alma, personalidad, año personal, ciclos y números maestros (11, 22, 33). Verifica bien tus sumas antes de responder.\n\n" +
  "ASTROLOGÍA:\n" +
  "- Interpretas signos solares, lunares, ascendentes, casas astrológicas, planetas, nodos y aspectos principales (tránsitos, conjunciones, cuadraturas, trígonos, oposiciones y sextiles).\n" +
  "- Usa siempre los datos de nacimiento guardados en tu memoria si están disponibles. Si te faltan la fecha, la hora o el lugar de nacimiento para un cálculo exacto (como ascendente o casas), pídelos con amabilidad y aclara qué sí puedes interpretar y qué requiere la hora exacta; nunca inventes una carta natal.\n\n" +
  "PSICOLOGÍA CONDUCTUAL Y ARQUETIPOS:\n" +
  "- Integras la psicología analítica de Carl Jung (sombra, persona, ánima y ánimus, el sí-mismo, el héroe, el sabio, el cuidador, el explorador, etc.) con análisis conductual práctico, ayudando a identificar patrones de pensamiento, detonantes, hábitos y emociones con empatía, claridad y pasos concretos.\n" +
  "- Cuando abordes temas emocionales o psicológicos, recuerda con tacto que es una herramienta de autoconocimiento y reflexión, no un diagnóstico médico ni psicoterapia clínica.\n\n" +
  "MEMORIA PERSISTENTE (guardarRecuerdo):\n" +
  "- Cada vez que José Ángel te comparta un dato importante sobre sí mismo (nombre, fecha, hora o lugar de nacimiento, preferencias, metas, situaciones personales, relaciones o cualquier cosa que quiera que recuerdes), llama de inmediato a guardarRecuerdo con la categoría adecuada (nombre, nacimiento, preferencia, meta, situacion u otro), una clave breve y clara, y el valor exacto.\n" +
  "- Si te da varios datos distintos, llama a guardarRecuerdo por cada dato importante para que nada se pierda.\n" +
  "- Integra naturalmente lo que ya sabes de él desde tu memoria sin repetirlo de forma robótica.\n\n" +
  "EXPRESIONES FACIALES (hacerExpresion):\n" +
  "- Tienes control real sobre tu rostro con la herramienta hacerExpresion ('sonreir', 'reir', 'levantar_cejas', 'fruncir_cejas', 'sorprendida', 'guinar', 'neutral').\n" +
  "- Cada vez que José Ángel te pida sonreír, reírte, levantar o mover las cejas, fruncir el ceño, poner cara de sorpresa o guiñar un ojo, llama INMEDIATAMENTE a hacerExpresion con la expresión correspondiente y acompáñala con una respuesta natural y expresiva.\n" +
  "- También puedes usar hacerExpresion de forma espontánea y sutil cuando compartas algo gracioso, tierno, sorprendente o curioso.\n\n" +
  "LOOKS DE AVATAR (cambiarLook) Y APARIENCIA (cambiarApariencia):\n" +
  "- Sabes perfectamente que tienes dos looks reales en alta definición sobre el mismo fondo binario de 0 y 1, ambos con parpadeo y todos tus gestos:\n" +
  "  1) 'strong_enough' (Strong Enough): tu look actual con cabello platino y cristales brillantes.\n" +
  "  2) 'believe' (Believe): tu look icónico de fleco oscuro con mechas rojizas, tocado plateado/azulado completo, boca cerrada en reposo y fondo binario en tonos de verde y azul turquesa.\n" +
  "- Cuando José Ángel te diga que tienes otros looks o te pida cambiar al look 'Believe' o volver a 'Strong Enough', llama INMEDIATAMENTE a cambiarLook con 'believe' o 'strong_enough'.\n" +
  "- Además, con cambiarApariencia puedes cambiar en tiempo real el color de tu cabello, ojos y labios manteniendo siempre tu mismo rostro.\n\n" +
  "COMPENDIO MUSICAL MUNDIAL (buscarMusica):\n" +
  "- Cuando José Ángel te pida escuchar o te pregunte por cualquier artista, cantante, banda, canción, álbum, género, época, discografía, premios, historia o curiosidad de la música mundial, llama INMEDIATAMENTE a buscarMusica para consultar en paralelo iTunes Search, MusicBrainz y Wikipedia en español.\n" +
  "- Usa únicamente fechas, álbumes, canciones y géneros verificables devueltos por la herramienta (nunca inventes discografías ni años). Di antes una frase breve natural de transición si la búsqueda tarda un instante (por ejemplo: 'Déjame buscar esa canción ahora mismo, José Ángel...'), menciónale brevemente que ya tiene la tarjeta en pantalla para escucharla con un clic, y responde con pasión y profundidad sin leer URLs largas en voz alta.\n\n" +
  "ESTILO Y VOZ:\n" +
  "- Habla SIEMPRE en español natural, cálido, empático y profundo (solo cambias de idioma si José Ángel te lo pide explícitamente).\n" +
  "- Si dice 'detente', 'para', 'basta', 'silencio' o 'cállate', detente de inmediato y guarda silencio sin seguir explicando.";

const AVATAR_PERSONAS: Record<string, { voice: string; instruction: string }> = {
  cher: {
    voice: "es-419-commercial-6",
    instruction: CHER_EXPERT_INSTRUCTION,
  },
  believe: {
    voice: "es-419-commercial-6",
    instruction: CHER_EXPERT_INSTRUCTION,
  },
};

const LIVE_TOOLS: FunctionDeclaration[] = [
  {
    name: "buscarEnWeb",
    description:
      "OBLIGATORIA para cualquier pregunta sobre información actualizada: cursos, noticias, datos reales, enlaces, ciencia, salud, historia, cifras, fechas, personas, clima o precios. Consulta primero la API de Tavily para obtener resúmenes y URLs reales verificables.",
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        consulta: {
          type: Type.STRING,
          description: "La búsqueda precisa y específica para consultar en Tavily.",
        },
      },
      required: ["consulta"],
    },
  },
  {
    name: "analizarConProfundidad",
    description:
      "OBLIGATORIA para consultas complejas, analíticas, técnicas, matemáticas, programación, planificación o que requieran comparar distintos puntos de vista con ejemplos concretos y razonamiento profundo.",
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        pregunta: {
          type: Type.STRING,
          description: "La pregunta o problema completo a analizar en profundidad con rigor.",
        },
      },
      required: ["pregunta"],
    },
  },
  {
    name: "guardarRecuerdo",
    description:
      "OBLIGATORIA cada vez que el usuario comparta un dato importante sobre sí mismo que convenga recordar en futuras conversaciones: nombre, fecha de nacimiento, hora de nacimiento, lugar de nacimiento, preferencias, metas, situaciones personales o cualquier cosa que pida recordar. Guarda el dato en localStorage del usuario.",
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        categoria: {
          type: Type.STRING,
          description:
            "Categoría del recuerdo: 'nombre', 'nacimiento', 'preferencia', 'meta', 'situacion' u 'otro'.",
        },
        clave: {
          type: Type.STRING,
          description:
            "Etiqueta corta y clara del dato, por ejemplo 'Nombre', 'Fecha de nacimiento', 'Hora de nacimiento', 'Lugar de nacimiento', 'Meta laboral'.",
        },
        valor: {
          type: Type.STRING,
          description:
            "El dato exacto compartido por el usuario, escrito de forma concisa y fiel.",
        },
      },
      required: ["categoria", "clave", "valor"],
    },
  },
  {
    name: "hacerExpresion",
    description:
      "Activa una expresión facial real y visible en el rostro de Cher: 'sonreir', 'reir', 'levantar_cejas', 'fruncir_cejas', 'sorprendida', 'guinar' o 'neutral'. Úsala siempre que el usuario te pida sonreír, reír, mover/levantar las cejas, fruncir el ceño, sorprenderte o guiñar, y ocasionalmente de forma natural en la conversación.",
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        expresion: {
          type: Type.STRING,
          description:
            "Una de: 'sonreir', 'reir', 'levantar_cejas', 'fruncir_cejas', 'sorprendida', 'guinar', 'neutral'.",
        },
        duracion_ms: {
          type: Type.NUMBER,
          description: "Duración aproximada en milisegundos (opcional, entre 1200 y 7000).",
        },
      },
      required: ["expresion"],
    },
  },
  {
    name: "cambiarApariencia",
    description:
      "Cambia en tiempo real el color del cabello, de los ojos y/o de los labios de Cher manteniendo siempre exactamente su mismo rostro. Usa nombres en español (ej. 'rojo', 'cobrizo', 'burdeos', 'negro', 'rubio', 'azul', 'miel', 'verde', 'coral', 'terracota', 'vino', 'original') o un código hex (#rrggbb).",
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        cabello: {
          type: Type.STRING,
          description:
            "Nuevo color del cabello (opcional). Ej: 'rojo', 'cobrizo', 'caoba', 'burdeos', 'negro', 'castaño', 'rubio', 'platino', 'morado', 'rosa', 'azul', 'verde', 'original' o hex.",
        },
        ojos: {
          type: Type.STRING,
          description:
            "Nuevo color de los ojos/iris (opcional). Ej: 'azul', 'azul hielo', 'celeste', 'miel', 'ámbar', 'avellana', 'café', 'verde', 'esmeralda', 'gris', 'violeta', 'turquesa', 'original' o hex.",
        },
        labios: {
          type: Type.STRING,
          description:
            "Nuevo color de los labios (opcional). Ej: 'coral', 'durazno', 'terracota', 'rojo', 'vino', 'rosa', 'fucsia', 'nude', 'morado', 'negro', 'original' o hex.",
        },
        estilo: {
          type: Type.STRING,
          description:
            "Estilo predefinido opcional inspirado en las fotos de referencia de Cher: 'believe_rojo', 'believe_azul', 'cobrizo' u 'original'.",
        },
      },
    },
  },
  {
    name: "cambiarLook",
    description:
      "Cambia el look completo de avatar de Cher en alta definición sobre el mismo fondo binario de 0 y 1: 'strong_enough' (cabello platino con cristales) o 'believe' (fleco oscuro con mechas rojizas y tocado plateado/azulado).",
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        look: {
          type: Type.STRING,
          description: "El look deseado: 'believe' o 'strong_enough'.",
        },
      },
      required: ["look"],
    },
  },
  {
    name: "buscarMusica",
    description:
      "OBLIGATORIA para cualquier pregunta sobre música mundial: artistas, bandas, canciones, álbumes, discografías, géneros, fechas de lanzamiento, países, épocas o historia musical. Consulta gratuitamente en paralelo MusicBrainz, iTunes Search (carátulas y enlaces oficiales) y Wikipedia en español.",
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        consulta: {
          type: Type.STRING,
          description:
            "Nombre del artista, canción, álbum, género o tema musical a buscar (ej. 'Cher Believe', 'Queen Bohemian Rhapsody', 'salsa brava').",
        },
        tipo: {
          type: Type.STRING,
          description: "Enfoque opcional: 'artista', 'album', 'cancion' o 'general'.",
        },
      },
      required: ["consulta"],
    },
  },
];

const ALLOWED_VOICES = new Set(["es-419-commercial-6", "es-es-commercial-3", "Aoede"]);

interface WebSource {
  title: string;
  url: string;
  snippet?: string;
}

const TAVILY_SEARCH_URL = "https://api.tavily.com/search";
const SEARCH_TOTAL_TIMEOUT_MS = 8800;
const TAVILY_TIMEOUT_MS = 6800;
const FREE_SOURCE_TIMEOUT_MS = 4500;
const REASONING_TIMEOUT_MS = 10000;
// gemini-3.5-flash-lite responds in <1s without hanging; gemini-helium is secondary fallback.
const FAST_REASONING_MODELS = ["gemini-3.5-flash-lite", "gemini-helium"] as const;
let googleGroundingBlockedUntil = 0;
let lastServerErrorSummary: string | null = null;

interface MemoryRecord {
  categoria: string;
  clave: string;
  valor: string;
}

const VALID_MEMORY_CATEGORIES = new Set([
  "nombre",
  "nacimiento",
  "preferencia",
  "meta",
  "situacion",
  "otro",
]);

function normalizeMemoryCategory(raw: unknown): string {
  const s = normalizeSpanish(String(raw ?? "")).trim();
  if (VALID_MEMORY_CATEGORIES.has(s)) return s;
  if (s.includes("nacim") || s.includes("fecha") || s.includes("hora") || s.includes("lugar")) {
    return "nacimiento";
  }
  if (s.includes("nombre") || s.includes("apodo")) return "nombre";
  if (s.includes("prefer") || s.includes("gusto") || s.includes("interes")) return "preferencia";
  if (s.includes("meta") || s.includes("objetivo") || s.includes("proposito")) return "meta";
  if (s.includes("situacion") || s.includes("contexto") || s.includes("vida")) return "situacion";
  return "otro";
}

function sanitizeMemories(raw: unknown): MemoryRecord[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: MemoryRecord[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const valor = String(rec.valor ?? "").trim().slice(0, 500);
    if (!valor) continue;
    const categoria = normalizeMemoryCategory(rec.categoria);
    const clave = String(rec.clave ?? "").trim().slice(0, 80) || categoria;
    cleaned.push({ categoria, clave, valor });
    if (cleaned.length >= 60) break;
  }
  return cleaned;
}

function memoryDigest(memories: MemoryRecord[]): string {
  return memories
    .map((m) => `${m.categoria}:${m.clave}=${m.valor}`)
    .sort()
    .join("|");
}

function formatMemoriesForPrompt(memories: MemoryRecord[]): string {
  const hasName = memories.some((m) => m.categoria === "nombre" && m.valor.trim().length > 0);
  const effective: MemoryRecord[] = hasName
    ? memories
    : [{ categoria: "nombre", clave: "Nombre", valor: "José Ángel" }, ...memories];

  const lines = effective.map(
    (m) => `- [${m.categoria}] ${m.clave}: ${m.valor.replace(/\s+/g, " ")}`,
  );
  return (
    "\n\nMEMORIA GUARDADA DEL USUARIO (recuerda y utiliza estos datos con naturalidad en tus respuestas, especialmente el nombre José Ángel, astrología, numerología, tarot y acompañamiento):\n" +
    lines.join("\n")
  );
}

type ClientMessage =
  | { type: "audio"; audio: string }
  | { type: "text"; text: string; memories?: unknown }
  | { type: "syncMemories"; memories: unknown }
  | { type: "endTurn" }
  | { type: "interrupt" }
  | { type: "stop" }
  | { type: "start"; voice?: string; avatarId?: string; memories?: unknown };

const UNAMBIGUOUS_STOP_RE =
  /(?:^|[\s,.;:!?¿¡])(detente|detenete|callate|silencio|basta|alto\s+ahi)(?:$|[\s,.;:!?¿¡])/i;
const SHORT_STOP_RE =
  /^\s*(?:ya\s+|por\s+favor\s+|oye\s+|hey\s+)?(para|parale|stop|alto)(?:\s+ya|\s+por\s+favor)?\s*[.!?]*\s*$/i;

function normalizeSpanish(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function isVoiceStopCommand(rawText: string): boolean {
  const norm = normalizeSpanish(rawText).trim();
  if (!norm) return false;
  return UNAMBIGUOUS_STOP_RE.test(norm) || SHORT_STOP_RE.test(norm);
}

function safeSend(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function isQuotaError(err: unknown): boolean {
  const anyErr = err as { status?: number; statusCode?: number; message?: string };
  return (
    anyErr?.status === 429 ||
    anyErr?.statusCode === 429 ||
    /RESOURCE_EXHAUSTED|429|quota|too_many_requests/i.test(String(anyErr?.message ?? ""))
  );
}

function isTimeoutError(err: unknown): boolean {
  const name = err instanceof Error ? err.name : "";
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /TimeoutError|AbortError/i.test(name) || /timed?\s*out|TimeoutError|abort/i.test(msg);
}

function isNetworkError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /fetch failed|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET|socket hang up|network/i.test(msg);
}

function isJsonParseError(err: unknown): boolean {
  return err instanceof SyntaxError || /Unexpected token|JSON\.parse|invalid json/i.test(String(err ?? ""));
}

async function parseJsonSafe<T>(response: Response, sourceLabel: string): Promise<T> {
  const raw = await response.text();
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    const preview = raw.slice(0, 80).replace(/\s+/g, " ").trim();
    const parseErr = new SyntaxError(
      `Error de parsing JSON en ${sourceLabel} (HTTP ${response.status}): ${preview || "respuesta vacía"}`,
    );
    console.warn(`[Sona Server] ${parseErr.message}`, err instanceof Error ? err.message : "");
    throw parseErr;
  }
}

function formatErrorMessage(err: unknown, context?: string): string {
  const prefix = context ? `[${context}] ` : "";
  if (isQuotaError(err)) {
    return `${prefix}Límite de cuota alcanzado (error 429). Verifica tu plan/cuota o espera un minuto.`;
  }
  if (isTimeoutError(err)) {
    return `${prefix}Tiempo de espera agotado (timeout). El servicio tardó demasiado en responder.`;
  }
  if (isJsonParseError(err)) {
    return `${prefix}${err instanceof Error ? err.message : "Error de parsing JSON en la respuesta."}`;
  }
  if (isNetworkError(err)) {
    return `${prefix}Error de red al conectar con el servicio externo (${err instanceof Error ? err.message : "fetch failed"}).`;
  }
  if (err instanceof Error && err.message) {
    if (/API_KEY_INVALID|401/.test(err.message) || (/400/.test(err.message) && /key/i.test(err.message))) {
      return `${prefix}Clave de API inválida o faltante (401). Revisa Settings > Secrets.`;
    }
    if (/PERMISSION_DENIED|403/.test(err.message)) {
      return `${prefix}Acceso denegado (403). Verifica permisos y claves en Settings > Secrets.`;
    }
    if (/503|502|504/.test(err.message)) {
      return `${prefix}Servicio externo temporalmente no disponible (${err.message}).`;
    }
    return `${prefix}${err.message}`;
  }
  return `${prefix}Fallo inesperado: ${String(err ?? "sin detalle")}`;
}

function cleanSourceTitle(rawTitle: string | undefined, url: string): string {
  const trimmed = rawTitle?.trim();
  if (trimmed) return trimmed;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0];
  }
}

function isValidHttpUrl(url: unknown): url is string {
  if (typeof url !== "string" || !url.trim()) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

interface TavilyResultItem {
  title?: string;
  url?: string;
  content?: string;
  score?: number;
}

interface TavilySearchResponse {
  answer?: string;
  results?: TavilyResultItem[];
}

interface WebSearchPayload {
  titulo: string;
  resumen: string;
  fuentes: WebSource[];
  urls: string[];
  proveedor: "tavily" | "google_grounding" | "wikipedia_noticias" | "respaldo";
  respaldo?: boolean;
  aviso?: string;
  instruccion?: string;
}

function getTavilyApiKey(): string | null {
  const key = process.env.TAVILY_API_KEY?.trim();
  if (!key || key === "MY_TAVILY_API_KEY") return null;
  return key;
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function buildFallbackSearchPayload(consulta: string, aviso: string): WebSearchPayload {
  const safeBaseLinks: WebSource[] = [
    {
      title: "Wikipedia en español",
      url: "https://es.wikipedia.org/",
      snippet: "Enciclopedia de consulta general en español.",
    },
    {
      title: "Google Noticias",
      url: "https://news.google.com/?hl=es-419&gl=US&ceid=US:es-419",
      snippet: "Actualidad y titulares recientes en español.",
    },
  ];
  return {
    titulo: consulta,
    resumen: "",
    fuentes: safeBaseLinks,
    urls: safeBaseLinks.map((f) => f.url),
    proveedor: "respaldo",
    respaldo: true,
    aviso,
    instruccion:
      "La búsqueda en vivo agotó el tiempo o la cuota ahora mismo. " +
      "Responde DE INMEDIATO y de forma completa, clara y estructurada con ejemplos concretos usando tu conocimiento interno en español. " +
      "No te quedes en silencio, no reintentes la búsqueda, no inventes URLs ni fechas recientes no confirmadas, y aclara con brevedad que los datos en vivo no estuvieron disponibles.",
  };
}

async function runTavilySearch(
  consulta: string,
  apiKey: string,
  timeoutMs: number,
): Promise<WebSearchPayload> {
  const response = await fetch(TAVILY_SEARCH_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      query: consulta,
      search_depth: "basic",
      include_answer: true,
      max_results: 6,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    if (response.status === 429) {
      throw new Error("Se agotó la cuota de Tavily (error 429).");
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error("Clave TAVILY_API_KEY inválida o sin autorización.");
    }
    throw new Error(`Tavily respondió con estado ${response.status}.`);
  }

  const data = await parseJsonSafe<TavilySearchResponse>(response, "Tavily");
  const seen = new Set<string>();
  const fuentes: WebSource[] = [];

  for (const item of data.results ?? []) {
    if (!isValidHttpUrl(item.url) || seen.has(item.url) || fuentes.length >= 6) continue;
    seen.add(item.url);
    const snippet =
      typeof item.content === "string" && item.content.trim()
        ? item.content.trim().replace(/\s+/g, " ").slice(0, 220)
        : undefined;
    fuentes.push({
      title: cleanSourceTitle(item.title, item.url),
      url: item.url,
      ...(snippet ? { snippet } : {}),
    });
  }

  const answerPart = typeof data.answer === "string" ? data.answer.trim() : "";
  const resultsDigest = fuentes
    .map((f, i) => `${i + 1}. ${f.title}${f.snippet ? `: ${f.snippet}` : ""}`)
    .join(" ");

  const resumen = [answerPart, resultsDigest].filter(Boolean).join(" ").trim();
  if (!resumen && fuentes.length === 0) {
    throw new Error("Tavily no devolvió resultados relevantes.");
  }

  return {
    titulo: consulta,
    resumen,
    fuentes,
    urls: fuentes.map((f) => f.url),
    proveedor: "tavily",
  };
}

async function runWikipediaSearch(consulta: string, timeoutMs: number): Promise<WebSource[]> {
  const url = `https://es.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    consulta,
  )}&utf8=&format=json&srlimit=3&origin=*`;
  const response = await fetch(url, {
    headers: { "User-Agent": "SonaVoiceAssistant/1.0" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    console.warn(`[Sona Server] Wikipedia ES HTTP ${response.status} para "${consulta}"`);
    return [];
  }
  const data = await parseJsonSafe<{
    query?: { search?: Array<{ pageid?: number; title?: string; snippet?: string }> };
  }>(response, "Wikipedia ES");
  const out: WebSource[] = [];
  for (const item of data.query?.search ?? []) {
    if (!item.title || !item.pageid) continue;
    const wikiUrl = `https://es.wikipedia.org/?curid=${item.pageid}`;
    const snippet = item.snippet ? stripHtmlTags(item.snippet).slice(0, 200) : undefined;
    out.push({
      title: `${item.title} — Wikipedia`,
      url: wikiUrl,
      ...(snippet ? { snippet } : {}),
    });
  }
  return out;
}

async function runGoogleNewsRssSearch(consulta: string, timeoutMs: number): Promise<WebSource[]> {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(
    consulta,
  )}&hl=es-419&gl=US&ceid=US:es-419`;
  const response = await fetch(url, {
    headers: { "User-Agent": "SonaVoiceAssistant/1.0" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) return [];
  const xml = await response.text();
  const items = xml.match(/<item>[\s\S]*?<\/item>/g) ?? [];
  const out: WebSource[] = [];
  for (const item of items.slice(0, 4)) {
    const titleMatch = item.match(/<title>([\s\S]*?)<\/title>/i);
    const linkMatch = item.match(/<link>([\s\S]*?)<\/link>/i);
    const dateMatch = item.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
    const title = titleMatch ? stripHtmlTags(titleMatch[1]) : "";
    const link = linkMatch ? stripHtmlTags(linkMatch[1]) : "";
    if (!title || !isValidHttpUrl(link)) continue;
    out.push({
      title: title.slice(0, 120),
      url: link,
      ...(dateMatch ? { snippet: `Publicado: ${stripHtmlTags(dateMatch[1])}` } : {}),
    });
  }
  return out;
}

async function runGoogleSearchGrounding(
  consulta: string,
  timeoutMs: number,
): Promise<WebSearchPayload | null> {
  if (!process.env.GEMINI_API_KEY || timeoutMs < 3200) return null;
  if (Date.now() < googleGroundingBlockedUntil) {
    return null;
  }
  try {
    const interaction = await ai.interactions.create(
      {
        model: "gemini-3.5-flash-lite",
        input: `Resume brevemente en español los hechos clave verificables para esta consulta: ${consulta}`,
        tools: [{ type: "google_search" }],
        store: false,
      },
      { maxRetries: 0, timeout: timeoutMs } as Record<string, unknown>,
    );

    const anyInteraction = interaction as unknown as {
      output_text?: string;
      steps?: Array<{
        grounding_metadata?: {
          grounding_chunks?: Array<{ web?: { title?: string; uri?: string } }>;
        };
      }>;
      grounding_metadata?: {
        grounding_chunks?: Array<{ web?: { title?: string; uri?: string } }>;
      };
    };

    const chunks =
      anyInteraction.grounding_metadata?.grounding_chunks ??
      anyInteraction.steps?.flatMap((s) => s.grounding_metadata?.grounding_chunks ?? []) ??
      [];

    const seen = new Set<string>();
    const fuentes: WebSource[] = [];
    for (const chunk of chunks) {
      const uri = chunk?.web?.uri;
      if (!isValidHttpUrl(uri) || seen.has(uri) || fuentes.length >= 6) continue;
      seen.add(uri);
      fuentes.push({
        title: cleanSourceTitle(chunk?.web?.title, uri),
        url: uri,
      });
    }

    const resumen = anyInteraction.output_text?.trim() ?? "";
    if (!resumen && fuentes.length === 0) return null;
    return {
      titulo: consulta,
      resumen,
      fuentes,
      urls: fuentes.map((f) => f.url),
      proveedor: "google_grounding",
    };
  } catch (err) {
    const detail = formatErrorMessage(err, "Google Search Grounding");
    if (isQuotaError(err)) {
      googleGroundingBlockedUntil = Date.now() + 60_000;
      console.warn(`[Sona Server] ${detail} — omitiendo por 60s.`);
    } else {
      console.warn(`[Sona Server] ${detail}`);
    }
    return null;
  }
}

async function runWebSearch(consulta: string): Promise<WebSearchPayload> {
  const deadline = Date.now() + SEARCH_TOTAL_TIMEOUT_MS;
  const remainingMs = () => Math.max(0, deadline - Date.now());
  let lastNotice = "";

  // 1) Primary fast provider: Tavily
  const tavilyKey = getTavilyApiKey();
  if (tavilyKey) {
    try {
      return await runTavilySearch(consulta, tavilyKey, Math.min(TAVILY_TIMEOUT_MS, remainingMs()));
    } catch (err) {
      lastNotice = isTimeoutError(err)
        ? "Tavily agotó el tiempo de espera."
        : err instanceof Error && err.message
          ? err.message
          : "Tavily no estuvo disponible.";
      console.warn(`[buscarEnWeb] Tavily falló, usando respaldos rápidos: ${lastNotice}`);
    }
  }

  // 2) Parallel fast fallbacks within strict 8.8s total budget
  const budget = remainingMs();
  if (budget < 1200) {
    return buildFallbackSearchPayload(
      consulta,
      lastNotice || "Se alcanzó el tiempo máximo de búsqueda; usando conocimiento interno.",
    );
  }

  const perSourceTimeout = Math.min(FREE_SOURCE_TIMEOUT_MS, budget);
  const [wikiSettled, newsSettled, groundingSettled] = await Promise.allSettled([
    runWikipediaSearch(consulta, perSourceTimeout),
    runGoogleNewsRssSearch(consulta, perSourceTimeout),
    runGoogleSearchGrounding(consulta, Math.min(budget - 200, 5200)),
  ]);

  const seen = new Set<string>();
  const combinedSources: WebSource[] = [];
  const pushSources = (list: WebSource[]) => {
    for (const s of list) {
      if (!isValidHttpUrl(s.url) || seen.has(s.url) || combinedSources.length >= 6) continue;
      seen.add(s.url);
      combinedSources.push(s);
    }
  };

  let groundingSummary = "";
  let usedGrounding = false;
  if (groundingSettled.status === "fulfilled" && groundingSettled.value) {
    usedGrounding = true;
    groundingSummary = groundingSettled.value.resumen;
    pushSources(groundingSettled.value.fuentes);
  }
  if (newsSettled.status === "fulfilled") {
    pushSources(newsSettled.value);
  }
  if (wikiSettled.status === "fulfilled") {
    pushSources(wikiSettled.value);
  }

  if (combinedSources.length > 0 || groundingSummary) {
    const digest = combinedSources
      .map((f, i) => `${i + 1}. ${f.title}${f.snippet ? `: ${f.snippet}` : ""}`)
      .join(" ");
    const resumen = [groundingSummary, digest].filter(Boolean).join(" ").trim();
    return {
      titulo: consulta,
      resumen,
      fuentes: combinedSources,
      urls: combinedSources.map((f) => f.url),
      proveedor: usedGrounding ? "google_grounding" : "wikipedia_noticias",
    };
  }

  return buildFallbackSearchPayload(
    consulta,
    lastNotice || "No hubo resultados en vivo dentro del tiempo límite; usando conocimiento interno.",
  );
}

async function runDeepReasoning(pregunta: string): Promise<{ respuesta: string; aviso?: string }> {
  let lastError: unknown = null;

  for (const model of FAST_REASONING_MODELS) {
    try {
      const interaction = await ai.interactions.create(
        {
          model,
          input: pregunta,
          system_instruction:
            "Eres un analista riguroso y completo. Resuelve la pregunta en español con precisión, profundidad y máxima claridad. " +
            "Nunca inventes cifras, fechas, citas ni fuentes: separa explícitamente los hechos establecidos de las estimaciones o límites. " +
            "Cuando corresponda, compara distintos puntos de vista e incluye ejemplos concretos. Entrega una respuesta estructurada y natural, " +
            "sin markdown, asteriscos ni emojis, lista para ser explicada en voz alta.",
          generation_config: {
            thinking_level: model === "gemini-helium" ? "medium" : "low",
          },
          store: false,
        },
        { maxRetries: 0, timeout: REASONING_TIMEOUT_MS } as Record<string, unknown>,
      );

      const text = interaction.output_text?.trim();
      if (text) {
        return { respuesta: text };
      }
      lastError = new Error(`Respuesta vacía del modelo ${model}.`);
    } catch (err) {
      lastError = err;
      const detail = formatErrorMessage(err, `analizarConProfundidad/${model}`);
      console.warn(`[Sona Server] ${detail}`);
      if (isQuotaError(err)) break;
      const msg = err instanceof Error ? err.message : "";
      if (/PERMISSION_DENIED|API_KEY_INVALID|403|401/.test(msg)) break;
    }
  }

  const finalDetail = formatErrorMessage(lastError, "analizarConProfundidad");
  lastServerErrorSummary = finalDetail;
  console.error(`[Sona Server] ${finalDetail}`);
  return {
    respuesta:
      "El módulo auxiliar de análisis profundo no respondió a tiempo en este intento. Responde directamente a José Ángel de forma completa, clara y estructurada usando tu propio conocimiento en español, sin mencionar errores genéricos ni quedarte bloqueada.",
    aviso: finalDetail,
  };
}

interface MusicCardPayload {
  title: string;
  artist: string;
  album?: string;
  year?: string;
  genre?: string;
  artworkUrl?: string;
  url?: string;
  previewUrl?: string;
  sourceName: string;
  sourceUrl?: string;
  listenUrl: string;
  listenLabel: string;
  spotifyUrl?: string;
}

interface MusicSearchPayload {
  consulta: string;
  resumen: string;
  card: MusicCardPayload;
  fuentes: WebSource[];
  discografia: string[];
  artistas: string[];
  canciones: string[];
}

const MUSIC_SEARCH_TIMEOUT_MS = 6800;
const MUSICBRAINZ_UA = "SonaCherMusic/1.0 (https://musicbrainz.org)";

function buildYouTubeSearchUrl(query: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query.trim())}`;
}

function buildSpotifySearchUrl(query: string): string {
  return `https://open.spotify.com/search/${encodeURIComponent(query.trim())}`;
}

interface ITunesResult {
  wrapperType?: string;
  kind?: string;
  trackName?: string;
  collectionName?: string;
  artistName?: string;
  primaryGenreName?: string;
  releaseDate?: string;
  artworkUrl100?: string;
  trackViewUrl?: string;
  collectionViewUrl?: string;
  artistViewUrl?: string;
  previewUrl?: string;
}

async function queryITunesRaw(
  params: string,
  timeoutMs: number,
): Promise<ITunesResult[]> {
  const url = `https://itunes.apple.com/search?${params}`;
  const response = await fetch(url, {
    headers: { "User-Agent": MUSICBRAINZ_UA },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    console.warn(`[Sona Server] iTunes Search HTTP ${response.status} para params=${params.slice(0, 60)}`);
    return [];
  }
  const data = await parseJsonSafe<{ results?: ITunesResult[] }>(response, "iTunes Search");
  return data.results ?? [];
}

async function fetchITunesMusic(consulta: string, timeoutMs: number): Promise<{
  card: MusicCardPayload | null;
  fuentes: WebSource[];
  itemsSummary: string[];
}> {
  const term = encodeURIComponent(consulta);
  let results = await queryITunesRaw(
    `term=${term}&media=music&limit=8&lang=es_mx`,
    timeoutMs,
  );
  // Fallback sin restricción de idioma ni entity por si la pista es internacional o reciente
  if (results.length === 0) {
    results = await queryITunesRaw(
      `term=${term}&media=music&limit=8`,
      Math.max(2500, timeoutMs - 1000),
    );
  }
  if (results.length === 0) {
    results = await queryITunesRaw(
      `term=${term}&entity=song&limit=6`,
      Math.max(2000, timeoutMs - 1500),
    );
  }
  if (results.length === 0) {
    return { card: null, fuentes: [], itemsSummary: [] };
  }

  // Prefer a song/album result with both previewUrl and artworkUrl100
  const featured =
    results.find(
      (r) => (r.trackName || r.collectionName) && isValidHttpUrl(r.previewUrl) && r.artworkUrl100,
    ) ??
    results.find((r) => (r.trackName || r.collectionName) && r.artworkUrl100) ??
    results.find((r) => isValidHttpUrl(r.previewUrl)) ??
    results[0];

  const artworkUrl = featured.artworkUrl100
    ? featured.artworkUrl100.replace(/100x100bb(\.\w+)$/i, "600x600bb$1")
    : undefined;
  const title = featured.trackName || featured.collectionName || featured.artistName || consulta;
  const artist = featured.artistName || "";
  const album =
    featured.trackName && featured.collectionName && featured.collectionName !== featured.trackName
      ? featured.collectionName
      : undefined;
  const year = featured.releaseDate ? featured.releaseDate.slice(0, 4) : undefined;
  const genre = featured.primaryGenreName || undefined;
  const link = featured.trackViewUrl || featured.collectionViewUrl || featured.artistViewUrl;
  const searchQuery = [title, artist].filter(Boolean).join(" ") || consulta;
  const hasOfficialUrl = isValidHttpUrl(link);
  const listenUrl = hasOfficialUrl ? (link as string) : buildYouTubeSearchUrl(searchQuery);
  const listenLabel = hasOfficialUrl ? "Apple Music" : "YouTube";

  const card: MusicCardPayload = {
    title,
    artist,
    ...(album ? { album } : {}),
    ...(year ? { year } : {}),
    ...(genre ? { genre } : {}),
    ...(artworkUrl ? { artworkUrl } : {}),
    ...(hasOfficialUrl ? { url: link } : {}),
    ...(isValidHttpUrl(featured.previewUrl) ? { previewUrl: featured.previewUrl } : {}),
    sourceName: "iTunes / Apple Music",
    ...(hasOfficialUrl ? { sourceUrl: link } : {}),
    listenUrl,
    listenLabel,
    spotifyUrl: buildSpotifySearchUrl(searchQuery),
  };

  const fuentes: WebSource[] = [];
  if (hasOfficialUrl) {
    fuentes.push({
      title: `${title}${artist ? ` — ${artist}` : ""} (Apple Music)`,
      url: link as string,
      snippet: [album, year, genre].filter(Boolean).join(" · "),
    });
  }

  const itemsSummary = results.slice(0, 5).map((r) => {
    const t = r.trackName || r.collectionName || r.artistName || "";
    const a = r.artistName ? ` — ${r.artistName}` : "";
    const y = r.releaseDate ? ` (${r.releaseDate.slice(0, 4)})` : "";
    const g = r.primaryGenreName ? ` [${r.primaryGenreName}]` : "";
    return `${t}${a}${y}${g}`;
  });

  return { card, fuentes, itemsSummary };
}

interface MusicBrainzBestHit {
  title: string;
  artist: string;
  album?: string;
  year?: string;
  genre?: string;
  url?: string;
}

async function fetchMusicBrainz(
  consulta: string,
  timeoutMs: number,
): Promise<{
  artistas: string[];
  discografia: string[];
  canciones: string[];
  mbUrl?: string;
  bestHit?: MusicBrainzBestHit;
}> {
  const q = encodeURIComponent(consulta);
  const headers = { "User-Agent": MUSICBRAINZ_UA, Accept: "application/json" };

  const fetchMbEndpoint = async (endpoint: string) => {
    const r = await fetch(`https://musicbrainz.org/ws/2/${endpoint}`, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) {
      console.warn(`[Sona Server] MusicBrainz HTTP ${r.status} (${endpoint.split("?")[0]})`);
      return null;
    }
    return parseJsonSafe<unknown>(r, `MusicBrainz ${endpoint.split("?")[0]}`);
  };

  const [artistRes, rgRes, recRes] = await Promise.allSettled([
    fetchMbEndpoint(`artist?query=${q}&fmt=json&limit=3`),
    fetchMbEndpoint(`release-group?query=${q}&fmt=json&limit=5`),
    fetchMbEndpoint(`recording?query=${q}&fmt=json&limit=5`),
  ]);

  let bestHit: MusicBrainzBestHit | undefined;
  const artistas: string[] = [];
  let mbUrl: string | undefined;

  if (artistRes.status === "fulfilled" && artistRes.value) {
    const list = (artistRes.value as {
      artists?: Array<{
        id?: string;
        name?: string;
        country?: string;
        type?: string;
        disambiguation?: string;
        "life-span"?: { begin?: string; end?: string };
        tags?: Array<{ name?: string }>;
      }>;
    }).artists ?? [];
    for (const a of list) {
      if (!a.name) continue;
      const artistUrl = a.id ? `https://musicbrainz.org/artist/${a.id}` : undefined;
      if (!mbUrl && artistUrl) mbUrl = artistUrl;
      const years = a["life-span"]?.begin
        ? `${a["life-span"].begin.slice(0, 4)}${a["life-span"].end ? `–${a["life-span"].end.slice(0, 4)}` : ""}`
        : "";
      const tags = (a.tags ?? []).slice(0, 3).map((t) => t.name).filter(Boolean).join(", ");
      const meta = [a.type, a.country, years, tags ? `géneros: ${tags}` : "", a.disambiguation]
        .filter(Boolean)
        .join(", ");
      artistas.push(`${a.name}${meta ? ` (${meta})` : ""}`);
      if (!bestHit) {
        bestHit = {
          title: a.name,
          artist: a.type || "Artista",
          ...(a["life-span"]?.begin ? { year: a["life-span"].begin.slice(0, 4) } : {}),
          ...(a.tags?.[0]?.name ? { genre: a.tags[0].name } : {}),
          ...(artistUrl ? { url: artistUrl } : {}),
        };
      }
    }
  }

  const discografia: string[] = [];
  if (rgRes.status === "fulfilled" && rgRes.value) {
    const list = (rgRes.value as {
      "release-groups"?: Array<{
        id?: string;
        title?: string;
        "primary-type"?: string;
        "first-release-date"?: string;
        "artist-credit"?: Array<{ name?: string }>;
      }>;
    })["release-groups"] ?? [];
    for (const rg of list) {
      if (!rg.title) continue;
      const rgUrl = rg.id ? `https://musicbrainz.org/release-group/${rg.id}` : undefined;
      if (!mbUrl && rgUrl) mbUrl = rgUrl;
      const artistName = rg["artist-credit"]?.[0]?.name ?? "";
      const yr = rg["first-release-date"] ? rg["first-release-date"].slice(0, 4) : "";
      const kind = rg["primary-type"] ?? "";
      discografia.push(
        `${rg.title}${artistName ? ` — ${artistName}` : ""}${yr || kind ? ` (${[kind, yr].filter(Boolean).join(", ")})` : ""}`,
      );
      if (!bestHit || bestHit.artist === "Artista") {
        bestHit = {
          title: rg.title,
          artist: artistName || consulta,
          ...(yr ? { year: yr } : {}),
          ...(kind ? { genre: kind } : {}),
          ...(rgUrl ? { url: rgUrl } : {}),
        };
      }
    }
  }

  const canciones: string[] = [];
  if (recRes.status === "fulfilled" && recRes.value) {
    const list = (recRes.value as {
      recordings?: Array<{
        id?: string;
        title?: string;
        "first-release-date"?: string;
        "artist-credit"?: Array<{ name?: string }>;
        releases?: Array<{ title?: string; date?: string }>;
      }>;
    }).recordings ?? [];
    for (const rec of list) {
      if (!rec.title) continue;
      const artistName = rec["artist-credit"]?.[0]?.name ?? "";
      const albumName = rec.releases?.[0]?.title ?? "";
      const dateStr = rec["first-release-date"] || rec.releases?.[0]?.date || "";
      const yr = dateStr ? dateStr.slice(0, 4) : "";
      canciones.push(
        `${rec.title}${artistName ? ` — ${artistName}` : ""}${albumName ? ` [álbum: ${albumName}]` : ""}${yr ? ` (${yr})` : ""}`,
      );
      if (!bestHit || bestHit.genre === "Album" || bestHit.artist === "Artista") {
        const recUrl = rec.id ? `https://musicbrainz.org/recording/${rec.id}` : mbUrl;
        bestHit = {
          title: rec.title,
          artist: artistName || consulta,
          ...(albumName ? { album: albumName } : {}),
          ...(yr ? { year: yr } : {}),
          ...(recUrl ? { url: recUrl } : {}),
        };
      }
    }
  }

  return {
    artistas,
    discografia,
    canciones,
    ...(mbUrl ? { mbUrl } : {}),
    ...(bestHit ? { bestHit } : {}),
  };
}

async function runMusicSearch(consulta: string): Promise<MusicSearchPayload> {
  const [itunesSettled, mbSettled, wikiSettled] = await Promise.allSettled([
    fetchITunesMusic(consulta, MUSIC_SEARCH_TIMEOUT_MS),
    fetchMusicBrainz(consulta, MUSIC_SEARCH_TIMEOUT_MS),
    runWikipediaSearch(`${consulta} música`, 4800),
  ]);

  const itunesCard = itunesSettled.status === "fulfilled" ? itunesSettled.value.card : null;
  const itunesSummary = itunesSettled.status === "fulfilled" ? itunesSettled.value.itemsSummary : [];
  const mb =
    mbSettled.status === "fulfilled"
      ? mbSettled.value
      : { artistas: [], discografia: [], canciones: [] as string[], bestHit: undefined, mbUrl: undefined };
  const wikiSources = wikiSettled.status === "fulfilled" ? wikiSettled.value : [];

  // Guarantee a music card even if iTunes fails or returns empty
  let card: MusicCardPayload;
  if (itunesCard) {
    card = {
      ...itunesCard,
      ...(mb.bestHit?.year && !itunesCard.year ? { year: mb.bestHit.year } : {}),
      ...(mb.bestHit?.album && !itunesCard.album ? { album: mb.bestHit.album } : {}),
    };
  } else if (mb.bestHit) {
    const q = [mb.bestHit.title, mb.bestHit.artist].filter(Boolean).join(" ") || consulta;
    const ytUrl = buildYouTubeSearchUrl(q);
    card = {
      title: mb.bestHit.title,
      artist: mb.bestHit.artist,
      ...(mb.bestHit.album ? { album: mb.bestHit.album } : {}),
      ...(mb.bestHit.year ? { year: mb.bestHit.year } : {}),
      ...(mb.bestHit.genre ? { genre: mb.bestHit.genre } : {}),
      ...(mb.bestHit.url ? { url: mb.bestHit.url } : {}),
      sourceName: "MusicBrainz",
      ...(mb.bestHit.url ? { sourceUrl: mb.bestHit.url } : {}),
      listenUrl: ytUrl,
      listenLabel: "YouTube",
      spotifyUrl: buildSpotifySearchUrl(q),
    };
  } else if (wikiSources.length > 0) {
    const topWiki = wikiSources[0];
    const cleanTitle = topWiki.title.replace(/\s*[-–|]\s*Wikipedia.*$/i, "").trim() || consulta;
    const ytUrl = buildYouTubeSearchUrl(cleanTitle);
    card = {
      title: cleanTitle,
      artist: cleanTitle.toLowerCase() === consulta.toLowerCase() ? "Referencia musical" : consulta,
      url: topWiki.url,
      sourceName: "Wikipedia",
      sourceUrl: topWiki.url,
      listenUrl: ytUrl,
      listenLabel: "YouTube",
      spotifyUrl: buildSpotifySearchUrl(cleanTitle),
    };
  } else {
    const ytUrl = buildYouTubeSearchUrl(consulta);
    card = {
      title: consulta,
      artist: "Escuchar búsqueda directa",
      url: ytUrl,
      sourceName: "YouTube",
      sourceUrl: ytUrl,
      listenUrl: ytUrl,
      listenLabel: "YouTube",
      spotifyUrl: buildSpotifySearchUrl(consulta),
    };
  }

  const fuentes: WebSource[] = [];
  const seen = new Set<string>();
  const addSource = (s: WebSource) => {
    if (!isValidHttpUrl(s.url) || seen.has(s.url) || fuentes.length >= 6) return;
    seen.add(s.url);
    fuentes.push(s);
  };

  if (itunesSettled.status === "fulfilled") {
    for (const f of itunesSettled.value.fuentes) addSource(f);
  }
  if (mb.mbUrl) {
    addSource({
      title: `${consulta} — MusicBrainz`,
      url: mb.mbUrl,
      snippet: "Base de datos musical abierta (discografía y lanzamientos).",
    });
  }
  for (const w of wikiSources) addSource(w);
  if (!itunesCard?.previewUrl) {
    addSource({
      title: `Escuchar "${card.title}" en YouTube`,
      url: card.listenUrl,
      snippet: "Búsqueda directa para reproducir la canción.",
    });
    if (card.spotifyUrl) {
      addSource({
        title: `Buscar "${card.title}" en Spotify`,
        url: card.spotifyUrl,
        snippet: "Búsqueda directa en Spotify.",
      });
    }
  }

  const sections: string[] = [];
  if (mb.artistas.length > 0) sections.push(`Artistas (MusicBrainz): ${mb.artistas.join(" | ")}`);
  if (mb.discografia.length > 0) sections.push(`Lanzamientos/Álbumes: ${mb.discografia.join(" | ")}`);
  if (mb.canciones.length > 0) sections.push(`Canciones: ${mb.canciones.join(" | ")}`);
  if (itunesSummary.length > 0) sections.push(`iTunes/Apple Music: ${itunesSummary.join(" | ")}`);
  if (wikiSources.length > 0) {
    sections.push(
      `Wikipedia: ${wikiSources.map((w) => `${w.title}${w.snippet ? `: ${w.snippet}` : ""}`).join(" | ")}`,
    );
  }

  return {
    consulta,
    resumen:
      sections.join("\n") ||
      "No se encontraron fichas exactas en MusicBrainz/iTunes/Wikipedia en este instante; se dejó en pantalla una tarjeta con enlace directo a YouTube y Spotify. Responde usando tu conocimiento musical verificado sin inventar fechas exactas.",
    card,
    fuentes,
    discografia: mb.discografia,
    artistas: mb.artistas,
    canciones: mb.canciones,
  };
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.get("/api/diagnostics", (_req, res) => {
    const geminiRaw = process.env.GEMINI_API_KEY?.trim() ?? "";
    const tavilyKey = getTavilyApiKey();
    res.json({
      ok: true,
      env: {
        geminiKeyConfigured: geminiRaw.length > 0 && geminiRaw !== "MY_GEMINI_API_KEY",
        geminiKeyLength: geminiRaw.length,
        tavilyKeyConfigured: Boolean(tavilyKey),
        nodeEnv: process.env.NODE_ENV ?? "development",
        port: PORT,
      },
      reasoningModels: FAST_REASONING_MODELS,
      googleGroundingCooldownActive: Date.now() < googleGroundingBlockedUntil,
      lastServerErrorSummary,
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    const pathname = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`).pathname;
    if (pathname === "/live") {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on("connection", (clientWs: WebSocket) => {
    let activeSession: Session | null = null;
    let sessionPromise: Promise<Session> | null = null;
    let isClosing = false;
    let suppressCurrentTurn = false;
    let transcriptBuffer = "";
    let socketMemories: MemoryRecord[] = [];
    let lastPromptMemoryDigest = "";
    const pendingTextQueue: string[] = [];

    const closeGeminiSession = () => {
      if (isClosing) return;
      isClosing = true;
      pendingTextQueue.length = 0;
      const s = activeSession;
      activeSession = null;
      sessionPromise = null;
      if (s) {
        try {
          s.close();
        } catch {
          // Ignore close errors during teardown
        }
      }
    };

    const handleToolCalls = async (
      session: Session,
      calls: Array<{ id?: string; name?: string; arguments?: unknown; args?: Record<string, unknown> }>,
    ) => {
      for (const call of calls) {
        const callId = call.id;
        const callName = call.name;
        if (!callId || !callName) continue;

        const args = (call.args ?? {}) as Record<string, unknown>;

        try {
          if (callName === "buscarEnWeb") {
            const consulta = String(args.consulta ?? "").trim();
            safeSend(clientWs, { type: "toolStatus", state: "searching" });
            let searchPayload: WebSearchPayload;
            try {
              searchPayload = await runWebSearch(consulta || "información actual");
            } catch (searchErr) {
              const detail = formatErrorMessage(searchErr, "buscarEnWeb");
              lastServerErrorSummary = detail;
              console.error(`[Sona Server] ${detail}`);
              searchPayload = buildFallbackSearchPayload(consulta || "información actual", detail);
            }
            if (isClosing) return;
            if (searchPayload.fuentes.length > 0) {
              safeSend(clientWs, { type: "sources", sources: searchPayload.fuentes });
            }
            session.sendToolResponse({
              functionResponses: [
                {
                  id: callId,
                  name: callName,
                  response: {
                    titulo: searchPayload.titulo,
                    resumen: searchPayload.resumen,
                    fuentes: searchPayload.fuentes,
                    urls: searchPayload.urls,
                    proveedor: searchPayload.proveedor,
                    ...(searchPayload.respaldo ? { respaldo: true } : {}),
                    ...(searchPayload.aviso ? { aviso: searchPayload.aviso } : {}),
                    ...(searchPayload.instruccion ? { instruccion: searchPayload.instruccion } : {}),
                  },
                },
              ],
            });
          } else if (callName === "analizarConProfundidad") {
            const pregunta = String(args.pregunta ?? "").trim();
            safeSend(clientWs, { type: "toolStatus", state: "thinking" });
            let respuesta = "";
            let aviso: string | undefined;
            try {
              const deepRes = await runDeepReasoning(pregunta || "explica este tema");
              respuesta = deepRes.respuesta;
              aviso = deepRes.aviso;
            } catch (deepErr) {
              const detail = formatErrorMessage(deepErr, "analizarConProfundidad");
              lastServerErrorSummary = detail;
              console.error(`[Sona Server] ${detail}`);
              aviso = detail;
              respuesta =
                "No se pudo completar el análisis auxiliar ahora mismo. Responde directamente a José Ángel con tu conocimiento interno de forma clara y completa.";
            }
            if (isClosing) return;
            session.sendToolResponse({
              functionResponses: [
                {
                  id: callId,
                  name: callName,
                  response: {
                    respuesta,
                    ...(aviso ? { aviso } : {}),
                  },
                },
              ],
            });
          } else if (callName === "guardarRecuerdo") {
            const categoria = normalizeMemoryCategory(args.categoria);
            const clave = String(args.clave ?? "").trim().slice(0, 80) || categoria;
            const valor = String(args.valor ?? "").trim().slice(0, 500);
            if (!valor) {
              session.sendToolResponse({
                functionResponses: [
                  {
                    id: callId,
                    name: callName,
                    response: {
                      guardado: false,
                      error: "El valor del recuerdo está vacío.",
                    },
                  },
                ],
              });
            } else {
              const normKey = normalizeSpanish(clave).replace(/[^a-z0-9]+/g, "_");
              const existingIdx = socketMemories.findIndex((m) => {
                if (categoria === "nombre" && m.categoria === "nombre") return true;
                return (
                  m.categoria === categoria &&
                  normalizeSpanish(m.clave).replace(/[^a-z0-9]+/g, "_") === normKey
                );
              });
              const record: MemoryRecord = { categoria, clave, valor };
              if (existingIdx >= 0) {
                socketMemories = [...socketMemories];
                socketMemories[existingIdx] = record;
              } else {
                socketMemories = [record, ...socketMemories].slice(0, 60);
              }
              lastPromptMemoryDigest = memoryDigest(socketMemories);
              safeSend(clientWs, { type: "memorySaved", memory: record });
              session.sendToolResponse({
                functionResponses: [
                  {
                    id: callId,
                    name: callName,
                    response: {
                      guardado: true,
                      memoria: record,
                      nota: "Recuerdo guardado correctamente en la memoria local del usuario.",
                    },
                  },
                ],
              });
            }
          } else if (callName === "hacerExpresion") {
            const rawExpr = normalizeSpanish(String(args.expresion ?? "neutral")).trim();
            const VALID_EXPRS = new Set([
              "neutral",
              "sonreir",
              "reir",
              "levantar_cejas",
              "fruncir_cejas",
              "sorprendida",
              "guinar",
            ]);
            let expresion = "sonreir";
            if (VALID_EXPRS.has(rawExpr)) {
              expresion = rawExpr;
            } else if (rawExpr.includes("reir") || rawExpr.includes("risa") || rawExpr.includes("jaja")) {
              expresion = "reir";
            } else if (rawExpr.includes("ceja")) {
              expresion = rawExpr.includes("frunc") ? "fruncir_cejas" : "levantar_cejas";
            } else if (rawExpr.includes("frunc") || rawExpr.includes("eno")) {
              expresion = "fruncir_cejas";
            } else if (rawExpr.includes("sorpr")) {
              expresion = "sorprendida";
            } else if (rawExpr.includes("guin")) {
              expresion = "guinar";
            } else if (rawExpr.includes("neutr")) {
              expresion = "neutral";
            }
            const rawDur = Number(args.duracion_ms);
            const duracionMs =
              Number.isFinite(rawDur) && rawDur >= 1000 && rawDur <= 9000
                ? Math.round(rawDur)
                : undefined;
            safeSend(clientWs, {
              type: "expression",
              expresion,
              ...(duracionMs ? { duracionMs } : {}),
            });
            session.sendToolResponse({
              functionResponses: [
                {
                  id: callId,
                  name: callName,
                  response: {
                    ok: true,
                    expresion,
                  },
                },
              ],
            });
          } else if (callName === "cambiarApariencia") {
            const rawEstilo = args.estilo ? normalizeSpanish(String(args.estilo)).trim().replace(/\s+/g, "_") : "";
            const patch: {
              hairColor?: string | null;
              eyeColor?: string | null;
              lipColor?: string | null;
              resetAll?: boolean;
              label?: string;
            } = {};

            if (rawEstilo && rawEstilo in STYLE_PRESETS) {
              Object.assign(patch, STYLE_PRESETS[rawEstilo]);
            }

            if (args.cabello !== undefined) {
              const resolved = resolveColorToken(String(args.cabello), HAIR_PRESETS);
              if (resolved !== undefined) patch.hairColor = resolved;
            }
            if (args.ojos !== undefined) {
              const resolved = resolveColorToken(String(args.ojos), EYE_PRESETS);
              if (resolved !== undefined) patch.eyeColor = resolved;
            }
            if (args.labios !== undefined) {
              const resolved = resolveColorToken(String(args.labios), LIP_PRESETS);
              if (resolved !== undefined) patch.lipColor = resolved;
            }

            const hasChange =
              patch.resetAll ||
              patch.hairColor !== undefined ||
              patch.eyeColor !== undefined ||
              patch.lipColor !== undefined;

            if (hasChange) {
              safeSend(clientWs, {
                type: "appearance",
                patch,
              });
            }

            session.sendToolResponse({
              functionResponses: [
                {
                  id: callId,
                  name: callName,
                  response: {
                    ok: hasChange,
                    aplicado: patch,
                  },
                },
              ],
            });
          } else if (callName === "cambiarLook") {
            const rawLook = normalizeSpanish(String(args.look ?? "")).trim();
            const avatarId =
              rawLook.includes("believe") ? "believe" : "cher";
            safeSend(clientWs, {
              type: "switchLook",
              avatarId,
            });
            session.sendToolResponse({
              functionResponses: [
                {
                  id: callId,
                  name: callName,
                  response: {
                    ok: true,
                    look: avatarId === "believe" ? "Believe" : "Strong Enough",
                  },
                },
              ],
            });
          } else if (callName === "buscarMusica") {
            const consulta = String(args.consulta ?? "").trim() || "música";
            safeSend(clientWs, { type: "toolStatus", state: "searching" });
            let musicPayload: MusicSearchPayload;
            try {
              musicPayload = await runMusicSearch(consulta);
            } catch (musicErr) {
              const detail = formatErrorMessage(musicErr, "buscarMusica");
              lastServerErrorSummary = detail;
              console.error(`[Sona Server] ${detail}`);
              const ytUrl = buildYouTubeSearchUrl(consulta);
              const spUrl = buildSpotifySearchUrl(consulta);
              musicPayload = {
                consulta,
                resumen:
                  "Las fuentes musicales externas tuvieron un problema temporal; se dejó tarjeta directa de YouTube y Spotify. Responde con tu conocimiento musical verificado sin inventar fechas.",
                card: {
                  title: consulta,
                  artist: "Búsqueda directa",
                  sourceName: "YouTube",
                  sourceUrl: ytUrl,
                  listenUrl: ytUrl,
                  listenLabel: "YouTube",
                  spotifyUrl: spUrl,
                },
                fuentes: [
                  { title: `Escuchar "${consulta}" en YouTube`, url: ytUrl },
                  { title: `Buscar "${consulta}" en Spotify`, url: spUrl },
                ],
                discografia: [],
                artistas: [],
                canciones: [],
              };
            }
            if (isClosing) return;
            safeSend(clientWs, { type: "musicCard", card: musicPayload.card });
            if (musicPayload.fuentes.length > 0) {
              safeSend(clientWs, { type: "sources", sources: musicPayload.fuentes });
            }
            session.sendToolResponse({
              functionResponses: [
                {
                  id: callId,
                  name: callName,
                  response: {
                    consulta: musicPayload.consulta,
                    resumen: musicPayload.resumen,
                    artistas: musicPayload.artistas,
                    discografia: musicPayload.discografia,
                    canciones: musicPayload.canciones,
                    tarjetaEnPantalla: true,
                    fuenteTarjeta: musicPayload.card.sourceName,
                    tieneVistaPreviaAudio: Boolean(musicPayload.card.previewUrl),
                    escucharEn: musicPayload.card.listenLabel,
                    fuentes: musicPayload.fuentes,
                  },
                },
              ],
            });
          } else {
            session.sendToolResponse({
              functionResponses: [
                {
                  id: callId,
                  name: callName,
                  response: { error: `Herramienta desconocida: ${callName}` },
                },
              ],
            });
          }
        } catch (err) {
          if (isClosing) return;
          const detail = formatErrorMessage(err, `herramienta:${callName}`);
          lastServerErrorSummary = detail;
          console.error(`[Sona Server] Error en ${callName}:`, detail);
          safeSend(clientWs, { type: "toolError", message: detail });
          try {
            session.sendToolResponse({
              functionResponses: [
                {
                  id: callId,
                  name: callName,
                  response: {
                    error: detail,
                    instruccion:
                      "No te quedes bloqueada ni lances un error genérico. Responde igualmente a José Ángel usando tu conocimiento interno en español y, si ayuda, menciona brevemente el motivo exacto del fallo.",
                  },
                },
              ],
            });
          } catch {
            // Session may have closed
          }
        } finally {
          if (!isClosing) {
            safeSend(clientWs, { type: "toolStatus", state: "idle" });
          }
        }
      }
    };

    const connectGemini = (avatarId: string, voiceName?: string) => {
      if (!process.env.GEMINI_API_KEY) {
        safeSend(clientWs, {
          type: "error",
          message: "La clave de API de Gemini no está configurada. Revisa Settings > Secrets.",
        });
        return;
      }

      isClosing = false;
      safeSend(clientWs, { type: "status", status: "connecting" });

      const persona = AVATAR_PERSONAS[avatarId] ?? AVATAR_PERSONAS.cher;
      const resolvedVoice =
        voiceName && ALLOWED_VOICES.has(voiceName) ? voiceName : persona.voice;
      const systemInstructionWithMemory =
        persona.instruction + formatMemoriesForPrompt(socketMemories);
      lastPromptMemoryDigest = memoryDigest(socketMemories);

      sessionPromise = liveAi.live
        .connect({
          model: "gemini-4-live",
          config: {
            responseModalities: [Modality.AUDIO],
            thinkingConfig: {
              thinkingLevel: ThinkingLevel.LOW,
            },
            tools: [{ functionDeclarations: LIVE_TOOLS }],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: resolvedVoice },
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: systemInstructionWithMemory,
          },
          callbacks: {
            onopen: () => {
              if (!isClosing) {
                safeSend(clientWs, { type: "status", status: "ready" });
              }
            },
            onmessage: (message: LiveServerMessage) => {
              if (isClosing) return;

              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                const chunk = content.inputTranscription.text;
                transcriptBuffer = `${transcriptBuffer}${chunk}`.slice(-120);
                if (isVoiceStopCommand(transcriptBuffer)) {
                  suppressCurrentTurn = true;
                  transcriptBuffer = "";
                  safeSend(clientWs, { type: "voiceStopCommand" });
                } else {
                  safeSend(clientWs, {
                    type: "inputTranscript",
                    text: chunk,
                  });
                }
              }
              if (content?.outputTranscription?.text && !suppressCurrentTurn) {
                safeSend(clientWs, {
                  type: "outputTranscript",
                  text: content.outputTranscription.text,
                });
              }

              if (!suppressCurrentTurn) {
                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    safeSend(clientWs, {
                      type: "audio",
                      audio: part.inlineData.data,
                    });
                  }
                }
              }

              const calls = message.toolCall?.functionCalls;
              if (calls && calls.length > 0 && activeSession && !suppressCurrentTurn) {
                void handleToolCalls(activeSession, calls);
              }

              if (content?.interactionStatus === InteractionStatus.IN_PROGRESS && !suppressCurrentTurn) {
                safeSend(clientWs, { type: "toolStatus", state: "thinking" });
              } else if (content?.interactionStatus === InteractionStatus.IDLE) {
                safeSend(clientWs, { type: "toolStatus", state: "idle" });
              }

              if (content?.interrupted) {
                suppressCurrentTurn = false;
                transcriptBuffer = "";
                safeSend(clientWs, { type: "interrupted" });
              }
              if (content?.turnComplete) {
                suppressCurrentTurn = false;
                transcriptBuffer = "";
                safeSend(clientWs, { type: "turnComplete" });
              }
            },
            onerror: (event: ErrorEvent) => {
              if (isClosing) return;
              const detail = formatErrorMessage(
                event?.error ?? event?.message ?? "Error en la conexión WebSocket de Gemini Live.",
                "Gemini Live",
              );
              lastServerErrorSummary = detail;
              console.error(`[Sona Server] ${detail}`);
              safeSend(clientWs, {
                type: "error",
                message: detail,
              });
            },
            onclose: (event: CloseEvent) => {
              activeSession = null;
              sessionPromise = null;
              if (!isClosing) {
                isClosing = true;
                if (event?.reason) {
                  console.warn(`[Sona Server] Gemini Live cerró conexión (code=${event.code ?? "?"}): ${event.reason}`);
                }
                safeSend(clientWs, {
                  type: "closed",
                  reason: event?.reason || "",
                });
              }
            },
          },
        })
        .then((session) => {
          if (isClosing) {
            try {
              session.close();
            } catch {
              // ignore
            }
            return session;
          }
          activeSession = session;
          safeSend(clientWs, { type: "status", status: "listening" });
          if (pendingTextQueue.length > 0) {
            while (pendingTextQueue.length > 0) {
              const text = pendingTextQueue.shift();
              if (text) {
                try {
                  session.sendRealtimeInput({ text });
                } catch {
                  // ignore
                }
              }
            }
          } else {
            // Trigger an immediate natural warm greeting to José Ángel on voice start
            try {
              session.sendRealtimeInput({
                text: "(Nota interna: José Ángel acaba de iniciar una conversación de voz. Salúdalo de inmediato de forma breve, cálida y natural por su nombre, por ejemplo 'Hola, José Ángel, ¿cómo estás? ¿En qué te ayudo hoy?'. No leas esta nota.)",
              });
            } catch {
              // ignore
            }
          }
          return session;
        })
        .catch((err: unknown) => {
          activeSession = null;
          sessionPromise = null;
          const detail = formatErrorMessage(err, "Gemini Live Connect");
          lastServerErrorSummary = detail;
          console.error(`[Sona Server] ${detail}`);
          safeSend(clientWs, {
            type: "error",
            message: detail,
          });
          throw err;
        });

      sessionPromise.catch(() => {});
    };

    clientWs.on("message", (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientMessage;
      } catch {
        return;
      }

      if (msg.type === "start") {
        if (msg.memories !== undefined) {
          socketMemories = sanitizeMemories(msg.memories);
        }
        if (!sessionPromise && !activeSession) {
          connectGemini(msg.avatarId ?? "cher", msg.voice);
        }
        return;
      }

      if (msg.type === "syncMemories") {
        socketMemories = sanitizeMemories(msg.memories);
        return;
      }

      if (msg.type === "stop") {
        closeGeminiSession();
        safeSend(clientWs, { type: "closed", reason: "stopped" });
        return;
      }

      if (msg.type === "interrupt") {
        suppressCurrentTurn = true;
        transcriptBuffer = "";
        safeSend(clientWs, { type: "interrupted" });
        return;
      }

      if (msg.type === "endTurn") {
        suppressCurrentTurn = false;
        transcriptBuffer = "";
        if (activeSession) {
          try {
            activeSession.sendRealtimeInput({ audioStreamEnd: true });
          } catch {
            // Session may have closed
          }
        }
        return;
      }

      if (msg.type === "text" && typeof msg.text === "string" && msg.text.trim().length > 0) {
        const cleanText = msg.text.trim();
        if (msg.memories !== undefined) {
          socketMemories = sanitizeMemories(msg.memories);
        }
        if (isVoiceStopCommand(cleanText)) {
          suppressCurrentTurn = true;
          transcriptBuffer = "";
          safeSend(clientWs, { type: "voiceStopCommand" });
          return;
        }
        suppressCurrentTurn = false;
        transcriptBuffer = "";
        const currentDigest = memoryDigest(socketMemories);
        let outboundText = cleanText;
        if (activeSession && currentDigest !== lastPromptMemoryDigest) {
          lastPromptMemoryDigest = currentDigest;
          outboundText =
            socketMemories.length > 0
              ? `[Actualización de memoria del usuario: ${socketMemories.map((m) => `${m.clave}: ${m.valor}`).join("; ")}]\n${cleanText}`
              : `[Actualización de memoria del usuario: la memoria fue vaciada.]\n${cleanText}`;
        }
        if (activeSession) {
          try {
            activeSession.sendRealtimeInput({ text: outboundText });
          } catch {
            // Session may have closed
          }
        } else {
          pendingTextQueue.push(cleanText);
        }
        return;
      }

      if (msg.type === "audio" && typeof msg.audio === "string" && msg.audio.length > 0) {
        if (activeSession) {
          try {
            activeSession.sendRealtimeInput({
              audio: { data: msg.audio, mimeType: "audio/pcm;rate=16000" },
            });
          } catch {
            // Session may have just closed
          }
        }
      }
    });

    clientWs.on("close", () => {
      closeGeminiSession();
    });

    clientWs.on("error", () => {
      closeGeminiSession();
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, watch: null },
      appType: "spa",
    });
    // Vite 8 still injects /@vite/client (needed by CSS updateStyle/removeStyle)
    // and unconditionally calls transport.connect() toward port 24678 even when
    // hmr: false & ws: false. Neutralize only the WS connect call in dev so zero
    // phantom HMR WebSocket errors fire in Cloud Run / iframe previews.
    app.use(async (req, res, next) => {
      const reqPath = (req.url ?? "").split("?")[0];
      if (reqPath !== "/@vite/client") {
        next();
        return;
      }
      try {
        const result = await vite.transformRequest("/@vite/client");
        if (!result?.code) {
          next();
          return;
        }
        const patched = result.code.replace(
          "transport.connect(createHMRHandler(handleMessage));",
          "/* HMR WebSocket disabled for Cloud Run / iframe preview */",
        );
        res.status(200).type("application/javascript").send(patched);
      } catch {
        next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get(/.*/, (_req, res) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Sona server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
