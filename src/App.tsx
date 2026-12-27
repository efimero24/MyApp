/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Bookmark,
  ExternalLink,
  Hand,
  Mic,
  Music,
  Pause,
  Play,
  Send,
  Square,
  Volume2,
  X,
} from "lucide-react";
import { LiveAudioEngine } from "./audio/liveAudio.ts";
import { AVATARS, detectLookIntent, getAvatarById } from "./avatars.ts";
import type { AvatarId } from "./avatars.ts";
import { MemoryDrawer } from "./components/MemoryDrawer.tsx";
import { OrbScene } from "./components/OrbScene.tsx";
import type { AvatarExpression, ExpressionTrigger, VoicePhase } from "./components/OrbScene.tsx";
import {
  ensureDefaultNameMemory,
  loadMemories,
  removeMemory,
  saveMemories,
  upsertMemory,
} from "./memory.ts";
import type { MemoryCategory, MemoryItem } from "./memory.ts";
import {
  applyAppearancePatch,
  detectAppearanceIntent,
  loadAppearance,
  saveAppearance,
} from "./appearance.ts";
import type { AppearancePatch, AppearanceState } from "./appearance.ts";

interface TranscriptWhisper {
  speaker: "you" | "sona";
  text: string;
}

interface WebSource {
  title: string;
  url: string;
  snippet?: string;
}

interface MusicCard {
  title: string;
  artist: string;
  album?: string;
  year?: string;
  genre?: string;
  artworkUrl?: string;
  url?: string;
  previewUrl?: string;
  sourceName?: string;
  sourceUrl?: string;
  listenUrl?: string;
  listenLabel?: string;
  spotifyUrl?: string;
}

type ToolState = "idle" | "searching" | "thinking";

type ServerMessage =
  | { type: "status"; status: "connecting" | "ready" | "listening" }
  | { type: "toolStatus"; state: ToolState }
  | { type: "toolError"; message: string }
  | { type: "sources"; sources: WebSource[] }
  | { type: "musicCard"; card: MusicCard }
  | { type: "memorySaved"; memory: { categoria: string; clave: string; valor: string } }
  | { type: "expression"; expresion: AvatarExpression; duracionMs?: number }
  | { type: "appearance"; patch: AppearancePatch }
  | { type: "switchLook"; avatarId: AvatarId }
  | { type: "audio"; audio: string }
  | { type: "inputTranscript"; text: string }
  | { type: "outputTranscript"; text: string }
  | { type: "voiceStopCommand" }
  | { type: "interrupted" }
  | { type: "turnComplete" }
  | { type: "error"; message: string }
  | { type: "closed"; reason?: string };

const UNAMBIGUOUS_STOP_RE =
  /(?:^|[\s,.;:!?¿¡])(detente|detenete|callate|silencio|basta|alto\s+ahi)(?:$|[\s,.;:!?¿¡])/i;
const SHORT_STOP_RE =
  /^\s*(?:ya\s+|por\s+favor\s+|oye\s+|hey\s+)?(para|parale|stop|alto)(?:\s+ya|\s+por\s+favor)?\s*[.!?]*\s*$/i;

function isVoiceStopPhrase(text: string): boolean {
  const norm = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  if (!norm) return false;
  return UNAMBIGUOUS_STOP_RE.test(norm) || SHORT_STOP_RE.test(norm);
}

function detectExpressionIntent(text: string): AvatarExpression | null {
  const norm = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (/\b(riete|rie|reir|carcajada|jaja|jajaja|jejej)\b/.test(norm)) return "reir";
  if (/\b(sonrie|sonreir|sonrisa|sonrieme)\b/.test(norm)) return "sonreir";
  if (/\b(levanta|alza|mueve|sube)\s+(las?\s+|tus?\s+|una\s+)?cejas?\b/.test(norm)) return "levantar_cejas";
  if (/\b(frunce|arruga)\s+(el\s+)?ceno\b/.test(norm) || /\bfrunce\s+(las?\s+)?cejas?\b/.test(norm)) return "fruncir_cejas";
  if (/\b(sorprendete|cara\s+de\s+sorpresa|sorprendida)\b/.test(norm)) return "sorprendida";
  if (/\b(guina|guinazo|guinar|guineme)\b/.test(norm)) return "guinar";
  return null;
}

function formatElapsed(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function getStatusLabel(phase: VoicePhase): string {
  switch (phase) {
    case "connecting":
      return "Conectando";
    case "listening":
      return "Escuchando";
    case "speaking":
      return "Hablando";
    case "error":
      return "Error de conexión";
    default:
      return "Listo";
  }
}

export default function App() {
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [toolState, setToolState] = useState<ToolState>("idle");
  const [awaitingReply, setAwaitingReply] = useState(false);
  const [briefNotice, setBriefNotice] = useState<string | null>(null);
  const [interactionVersion, setInteractionVersion] = useState(0);
  const [sources, setSources] = useState<WebSource[]>([]);
  const [musicCard, setMusicCard] = useState<MusicCard | null>(null);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [textInput, setTextInput] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [whisper, setWhisper] = useState<TranscriptWhisper | null>(null);
  const [memories, setMemories] = useState<MemoryItem[]>(() => loadMemories());
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [expressionTrigger, setExpressionTrigger] = useState<ExpressionTrigger | null>(null);
  const [appearance, setAppearance] = useState<AppearanceState>(() => loadAppearance());
  const [activeAvatarId, setActiveAvatarId] = useState<AvatarId>(() => {
    try {
      const saved = window.localStorage.getItem("sona_active_avatar_v1");
      return saved === "believe" ? "believe" : "cher";
    } catch {
      return "cher";
    }
  });

  const activeAvatar = getAvatarById(activeAvatarId);

  const audioEngineRef = useRef<LiveAudioEngine | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const timerRef = useRef<number | null>(null);
  const replyTimeoutRef = useRef<number | null>(null);
  const toolTimeoutRef = useRef<number | null>(null);
  const noticeTimeoutRef = useRef<number | null>(null);
  const phaseRef = useRef<VoicePhase>("idle");
  const memoriesRef = useRef<MemoryItem[]>(memories);
  const activeAvatarIdRef = useRef<AvatarId>(activeAvatarId);
  const expressionSeqRef = useRef(0);
  const isStoppingRef = useRef(false);
  const inputBufferRef = useRef("");
  const lastVoiceAppearanceRef = useRef<string>("");
  const lastVoiceLookRef = useRef<string>("");

  const bumpInteraction = useCallback(() => {
    setInteractionVersion((v) => v + 1);
  }, []);

  const stopPreviewAudio = useCallback(() => {
    const el = previewAudioRef.current;
    if (el) {
      el.pause();
      el.currentTime = 0;
    }
    setIsPlayingPreview(false);
  }, []);

  const toggleMusicPreview = useCallback(() => {
    const url = musicCard?.previewUrl;
    if (!url) return;
    if (isPlayingPreview && previewAudioRef.current) {
      previewAudioRef.current.pause();
      setIsPlayingPreview(false);
      return;
    }
    if (!previewAudioRef.current || previewAudioRef.current.src !== url) {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
      const next = new Audio(url);
      next.volume = 0.72;
      next.onended = () => setIsPlayingPreview(false);
      next.onerror = () => setIsPlayingPreview(false);
      previewAudioRef.current = next;
    }
    previewAudioRef.current
      .play()
      .then(() => setIsPlayingPreview(true))
      .catch(() => setIsPlayingPreview(false));
  }, [isPlayingPreview, musicCard?.previewUrl]);

  const triggerExpression = useCallback((type: AvatarExpression, durationMs?: number) => {
    expressionSeqRef.current += 1;
    setExpressionTrigger({ id: expressionSeqRef.current, type, durationMs });
    setInteractionVersion((v) => v + 1);
  }, []);

  const flashNotice = useCallback((label: string) => {
    if (noticeTimeoutRef.current !== null) {
      window.clearTimeout(noticeTimeoutRef.current);
    }
    setBriefNotice(label);
    noticeTimeoutRef.current = window.setTimeout(() => {
      setBriefNotice(null);
      noticeTimeoutRef.current = null;
    }, 1800);
  }, []);

  const handleSwitchLook = useCallback(
    (nextId: AvatarId) => {
      if (nextId === activeAvatarIdRef.current) return;
      activeAvatarIdRef.current = nextId;
      setActiveAvatarId(nextId);
      try {
        window.localStorage.setItem("sona_active_avatar_v1", nextId);
      } catch {
        // ignore storage quota errors
      }
      bumpInteraction();
      const target = getAvatarById(nextId);
      flashNotice(`Look ${target.name}`);
    },
    [bumpInteraction, flashNotice],
  );

  const handleApplyAppearance = useCallback(
    (patch: AppearancePatch) => {
      let didChange = false;
      setAppearance((prev) => {
        const next = applyAppearancePatch(prev, patch);
        didChange =
          next.hairColor !== prev.hairColor ||
          next.eyeColor !== prev.eyeColor ||
          next.lipColor !== prev.lipColor;
        return didChange ? next : prev;
      });
      bumpInteraction();
      if (didChange || patch.resetAll) {
        flashNotice(patch.label ?? (patch.resetAll ? "Look original" : "Nuevo estilo"));
      }
    },
    [bumpInteraction, flashNotice],
  );

  const startReplyWait = useCallback(() => {
    setAwaitingReply(true);
    if (replyTimeoutRef.current !== null) {
      window.clearTimeout(replyTimeoutRef.current);
    }
    replyTimeoutRef.current = window.setTimeout(() => {
      setAwaitingReply(false);
      replyTimeoutRef.current = null;
    }, 12000);
  }, []);

  const clearReplyWait = useCallback(() => {
    setAwaitingReply(false);
    if (replyTimeoutRef.current !== null) {
      window.clearTimeout(replyTimeoutRef.current);
      replyTimeoutRef.current = null;
    }
  }, []);

  const updateToolState = useCallback((next: ToolState) => {
    setToolState(next);
    if (toolTimeoutRef.current !== null) {
      window.clearTimeout(toolTimeoutRef.current);
      toolTimeoutRef.current = null;
    }
    if (next !== "idle") {
      toolTimeoutRef.current = window.setTimeout(() => {
        setToolState("idle");
        setErrorMessage((prev) =>
          prev ?? "La búsqueda tardó demasiado y se canceló automáticamente.",
        );
        toolTimeoutRef.current = null;
      }, 15000);
    }
  }, []);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    memoriesRef.current = memories;
    saveMemories(memories);
  }, [memories]);

  useEffect(() => {
    saveAppearance(appearance);
  }, [appearance]);

  useEffect(() => {
    activeAvatarIdRef.current = activeAvatarId;
  }, [activeAvatarId]);

  const syncMemoriesToServer = useCallback((next: MemoryItem[]) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: "syncMemories",
          memories: next.map((m) => ({
            categoria: m.categoria,
            clave: m.clave,
            valor: m.valor,
          })),
        }),
      );
    }
  }, []);

  const handleAddMemory = useCallback(
    (entry: { categoria: MemoryCategory; clave: string; valor: string }) => {
      bumpInteraction();
      setMemories((prev) => {
        const next = upsertMemory(prev, entry);
        memoriesRef.current = next;
        saveMemories(next);
        syncMemoriesToServer(next);
        return next;
      });
      flashNotice("Recuerdo guardado");
    },
    [bumpInteraction, flashNotice, syncMemoriesToServer],
  );

  const handleDeleteMemory = useCallback(
    (id: string) => {
      bumpInteraction();
      setMemories((prev) => {
        const next = ensureDefaultNameMemory(removeMemory(prev, id));
        memoriesRef.current = next;
        saveMemories(next);
        syncMemoriesToServer(next);
        return next;
      });
    },
    [bumpInteraction, syncMemoriesToServer],
  );

  const handleClearMemories = useCallback(() => {
    bumpInteraction();
    const seeded = ensureDefaultNameMemory([]);
    setMemories(seeded);
    memoriesRef.current = seeded;
    saveMemories(seeded);
    syncMemoriesToServer(seeded);
    flashNotice("Memoria reiniciada");
  }, [bumpInteraction, flashNotice, syncMemoriesToServer]);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const teardownSession = useCallback(
    (nextPhase: VoicePhase = "idle", preserveError = false) => {
      stopTimer();
      clearReplyWait();
      inputBufferRef.current = "";

      const ws = wsRef.current;
      wsRef.current = null;
      if (ws) {
        try {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "stop" }));
          }
          ws.onopen = null;
          ws.onmessage = null;
          ws.onerror = null;
          ws.onclose = null;
          ws.close();
        } catch {
          // ignore close errors
        }
      }

      audioEngineRef.current?.stop();
      setPhase(nextPhase);
      updateToolState("idle");
      if (!preserveError) {
        setErrorMessage(null);
      }
      if (nextPhase === "idle") {
        setElapsedSec(0);
      }
    },
    [clearReplyWait, stopTimer, updateToolState],
  );

  const handleStop = useCallback(() => {
    bumpInteraction();
    isStoppingRef.current = true;
    teardownSession("idle");
    setWhisper(null);
    setBriefNotice(null);
    window.setTimeout(() => {
      isStoppingRef.current = false;
    }, 50);
  }, [bumpInteraction, teardownSession]);

  const handleInterruptNow = useCallback(
    (fromVoiceCommand = false) => {
      bumpInteraction();
      clearReplyWait();
      updateToolState("idle");
      inputBufferRef.current = "";
      audioEngineRef.current?.interruptOutput();
      const ws = wsRef.current;
      if (!fromVoiceCommand && ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "interrupt" }));
      }
      if (phaseRef.current !== "idle" && phaseRef.current !== "error") {
        setPhase("listening");
      }
      setWhisper(null);
      flashNotice("Detenido");
    },
    [bumpInteraction, clearReplyWait, flashNotice, updateToolState],
  );

  const handleSendAudioTurn = useCallback(() => {
    bumpInteraction();
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    inputBufferRef.current = "";
    startReplyWait();
    ws.send(JSON.stringify({ type: "endTurn" }));
    flashNotice("Pregunta enviada");
  }, [bumpInteraction, flashNotice, startReplyWait]);

  const handleRecord = useCallback(
    async (initialPrompt?: string) => {
      if (phaseRef.current !== "idle" && phaseRef.current !== "error") return;

      bumpInteraction();
      isStoppingRef.current = false;
      setErrorMessage(null);
      setBriefNotice(null);
      setWhisper(null);
      updateToolState("idle");
      clearReplyWait();
      inputBufferRef.current = "";
      setElapsedSec(0);
      setPhase("connecting");

      if (!audioEngineRef.current) {
        audioEngineRef.current = new LiveAudioEngine();
      }
      const engine = audioEngineRef.current;

      try {
        await engine.startCapture(
          (base64Chunk) => {
            const ws = wsRef.current;
            if (ws && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: "audio", audio: base64Chunk }));
            }
          },
          (isPlaying) => {
            if (isStoppingRef.current) return;
            if (phaseRef.current === "idle" || phaseRef.current === "error") return;
            setPhase(isPlaying ? "speaking" : "listening");
            if (!isPlaying) {
              setWhisper((prev) => (prev?.speaker === "sona" ? null : prev));
            }
          },
        );
      } catch (err) {
        const msg =
          err instanceof Error && /denied|permission/i.test(err.message)
            ? "Se denegó el permiso del micrófono. Permite el acceso e inténtalo de nuevo."
            : err instanceof Error
              ? err.message
              : "No se pudo acceder al micrófono.";
        setErrorMessage(msg);
        teardownSession("error", true);
        return;
      }

      if (isStoppingRef.current) {
        engine.stop();
        return;
      }

      const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${wsProtocol}//${window.location.host}/live`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (wsRef.current !== ws || isStoppingRef.current) return;
        const payloadMemories = memoriesRef.current.map((m) => ({
          categoria: m.categoria,
          clave: m.clave,
          valor: m.valor,
        }));
        ws.send(
          JSON.stringify({
            type: "start",
            avatarId: activeAvatarIdRef.current,
            voice: getAvatarById(activeAvatarIdRef.current).voice,
            memories: payloadMemories,
          }),
        );
        if (initialPrompt && initialPrompt.trim()) {
          const clean = initialPrompt.trim();
          setWhisper({ speaker: "you", text: clean });
          startReplyWait();
          ws.send(
            JSON.stringify({
              type: "text",
              text: clean,
              memories: payloadMemories,
            }),
          );
        }
        timerRef.current = window.setInterval(() => {
          setElapsedSec((prev) => prev + 1);
        }, 1000);
      };

      ws.onmessage = (event) => {
        if (wsRef.current !== ws || isStoppingRef.current) return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(event.data) as ServerMessage;
        } catch (parseErr) {
          console.error("[Sona UI] Error de parsing JSON desde /live:", parseErr);
          return;
        }

        if (msg.type === "status") {
          if (msg.status === "listening" || msg.status === "ready") {
            setPhase((current) => (current === "speaking" ? "speaking" : "listening"));
          } else if (msg.status === "connecting") {
            setPhase("connecting");
          }
          return;
        }

        if (msg.type === "toolStatus") {
          updateToolState(msg.state);
          return;
        }

        if (msg.type === "toolError") {
          updateToolState("idle");
          clearReplyWait();
          const detail = msg.message || "Error de herramienta sin detalle del servidor.";
          console.warn("[Sona UI] toolError:", detail);
          setErrorMessage(detail);
          return;
        }

        if (msg.type === "sources") {
          if (Array.isArray(msg.sources) && msg.sources.length > 0) {
            setSources(msg.sources);
          }
          return;
        }

        if (msg.type === "musicCard" && msg.card?.title) {
          stopPreviewAudio();
          setMusicCard(msg.card);
          return;
        }

        if (msg.type === "memorySaved" && msg.memory?.valor) {
          setMemories((prev) => {
            const next = upsertMemory(prev, msg.memory);
            memoriesRef.current = next;
            saveMemories(next);
            return next;
          });
          flashNotice("Recuerdo guardado");
          return;
        }

        if (msg.type === "expression" && msg.expresion) {
          triggerExpression(msg.expresion, msg.duracionMs);
          return;
        }

        if (msg.type === "appearance" && msg.patch) {
          handleApplyAppearance(msg.patch);
          return;
        }

        if (msg.type === "switchLook" && msg.avatarId) {
          handleSwitchLook(msg.avatarId);
          return;
        }

        if (msg.type === "audio" && msg.audio) {
          clearReplyWait();
          bumpInteraction();
          engine.enqueueOutputPcm(msg.audio);
          return;
        }

        if (msg.type === "voiceStopCommand") {
          handleInterruptNow(true);
          return;
        }

        if (msg.type === "inputTranscript" && msg.text.trim()) {
          bumpInteraction();
          inputBufferRef.current = `${inputBufferRef.current}${msg.text}`.slice(-120);
          if (isVoiceStopPhrase(inputBufferRef.current)) {
            handleInterruptNow(false);
            return;
          }
          const askedExpr = detectExpressionIntent(msg.text);
          if (askedExpr) {
            triggerExpression(askedExpr);
          }
          const askedLook = detectAppearanceIntent(inputBufferRef.current);
          if (askedLook) {
            const lookKey = JSON.stringify(askedLook);
            if (lookKey !== lastVoiceAppearanceRef.current) {
              lastVoiceAppearanceRef.current = lookKey;
              handleApplyAppearance(askedLook);
            }
          }
          const askedAvatar = detectLookIntent(inputBufferRef.current);
          if (askedAvatar && askedAvatar !== lastVoiceLookRef.current) {
            lastVoiceLookRef.current = askedAvatar;
            handleSwitchLook(askedAvatar);
          }
          setWhisper((prev) => ({
            speaker: "you",
            text: prev?.speaker === "you" ? `${prev.text}${msg.text}` : msg.text.trimStart(),
          }));
          return;
        }

        if (msg.type === "outputTranscript" && msg.text.trim()) {
          clearReplyWait();
          bumpInteraction();
          setWhisper((prev) => ({
            speaker: "sona",
            text: prev?.speaker === "sona" ? `${prev.text}${msg.text}` : msg.text.trimStart(),
          }));
          return;
        }

        if (msg.type === "interrupted") {
          clearReplyWait();
          engine.interruptOutput();
          setPhase("listening");
          setWhisper(null);
          return;
        }

        if (msg.type === "turnComplete") {
          clearReplyWait();
          inputBufferRef.current = "";
          lastVoiceAppearanceRef.current = "";
          lastVoiceLookRef.current = "";
          if (!engine.sampleTelemetry().isOutputPlaying) {
            setWhisper(null);
          }
          return;
        }

        if (msg.type === "error") {
          const detail = msg.message || "Error de conexión en Gemini Live sin detalle.";
          console.error("[Sona UI] live error:", detail);
          setErrorMessage(detail);
          teardownSession("error", true);
          return;
        }

        if (msg.type === "closed") {
          if (!isStoppingRef.current && phaseRef.current !== "error") {
            teardownSession("idle");
          }
        }
      };

      ws.onerror = (evt) => {
        if (wsRef.current !== ws || isStoppingRef.current) return;
        console.error("[Sona UI] WebSocket /live error:", evt);
        setErrorMessage("Error de red: no se pudo establecer conexión WebSocket con /live.");
        teardownSession("error", true);
      };

      ws.onclose = (evt) => {
        if (wsRef.current !== ws || isStoppingRef.current) return;
        if (evt.code !== 1000 && evt.reason) {
          console.warn(`[Sona UI] WebSocket /live cerrado (code=${evt.code}): ${evt.reason}`);
        }
        if (phaseRef.current !== "error" && phaseRef.current !== "idle") {
          teardownSession("idle");
        }
      };
    },
    [bumpInteraction, clearReplyWait, flashNotice, handleApplyAppearance, handleInterruptNow, handleSwitchLook, startReplyWait, stopPreviewAudio, teardownSession, triggerExpression, updateToolState],
  );

  const handleSubmitText = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const clean = textInput.trim();
      if (!clean) return;
      bumpInteraction();
      setTextInput("");
      if (isVoiceStopPhrase(clean)) {
        handleInterruptNow(false);
        return;
      }
      const askedExpr = detectExpressionIntent(clean);
      if (askedExpr) {
        triggerExpression(askedExpr);
      }
      const askedLook = detectAppearanceIntent(clean);
      if (askedLook) {
        handleApplyAppearance(askedLook);
      }
      const askedAvatar = detectLookIntent(clean);
      if (askedAvatar) {
        handleSwitchLook(askedAvatar);
      }
      setWhisper({ speaker: "you", text: clean });
      setErrorMessage(null);
      startReplyWait();

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: "text",
            text: clean,
            memories: memoriesRef.current.map((m) => ({
              categoria: m.categoria,
              clave: m.clave,
              valor: m.valor,
            })),
          }),
        );
      } else {
        void handleRecord(clean);
      }
    },
    [bumpInteraction, handleApplyAppearance, handleInterruptNow, handleRecord, handleSwitchLook, startReplyWait, textInput, triggerExpression],
  );

  useEffect(() => {
    return () => {
      if (noticeTimeoutRef.current !== null) {
        window.clearTimeout(noticeTimeoutRef.current);
      }
      stopPreviewAudio();
      isStoppingRef.current = true;
      teardownSession("idle");
      audioEngineRef.current?.dispose();
      audioEngineRef.current = null;
    };
  }, [stopPreviewAudio, teardownSession]);

  const isSessionActive =
    phase === "connecting" || phase === "listening" || phase === "speaking";
  const isThinking =
    toolState === "searching" || toolState === "thinking" || (awaitingReply && phase !== "speaking");

  const statusLabel = briefNotice
    ? briefNotice
    : toolState === "searching"
      ? "Buscando en la web"
      : isThinking && phase !== "speaking"
        ? "Pensando"
        : getStatusLabel(phase);

  const trimmedWhisper =
    whisper && whisper.text.length > 220
      ? `…${whisper.text.slice(-220).trimStart()}`
      : whisper?.text;

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#050811] text-[#eef2f7]">
      <OrbScene
        audioEngineRef={audioEngineRef}
        phase={phase}
        avatar={activeAvatar}
        isThinking={isThinking}
        interactionVersion={interactionVersion}
        expressionTrigger={expressionTrigger}
        appearance={appearance}
      />

      {/* 3-zone top bar: frosted dark capsules for sharp legibility over all avatars */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-10 flex items-center justify-between gap-3 px-4 py-3.5 sm:gap-6 sm:px-8 sm:py-5">
        <span className="font-display inline-flex items-center rounded-full border border-white/15 bg-slate-900/55 px-3.5 py-1.5 text-base font-medium tracking-[-0.02em] text-white backdrop-blur-md drop-shadow-[0_1px_4px_rgba(0,0,0,0.65)] whitespace-nowrap shrink-0 sm:text-lg">
          Sona
        </span>

        <button
          type="button"
          onClick={() => {
            const nextIdx = (AVATARS.findIndex((a) => a.id === activeAvatar.id) + 1) % AVATARS.length;
            handleSwitchLook(AVATARS[nextIdx].id);
          }}
          title="Cambiar entre Strong Enough y Believe"
          aria-label={`Cambiar look (actual: ${activeAvatar.name})`}
          className="pointer-events-auto flex items-center gap-2 rounded-full border border-white/15 bg-slate-900/55 px-3 py-1.5 text-xs font-medium tracking-[0.02em] text-white backdrop-blur-md drop-shadow-[0_1px_4px_rgba(0,0,0,0.65)] transition-colors hover:bg-slate-900/75 hover:border-white/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/75 whitespace-nowrap shrink-0"
        >
          <img
            src={activeAvatar.imageUrl}
            alt=""
            className="h-5 w-5 rounded-full object-cover shrink-0 border border-white/30"
            style={{ objectPosition: activeAvatar.thumbPosition }}
          />
          <span>{activeAvatar.name}</span>
        </button>

        <div className="flex items-center gap-2 shrink-0 sm:gap-2.5">
          <button
            type="button"
            onClick={() => {
              bumpInteraction();
              setMemoryOpen(true);
            }}
            aria-label="Abrir memoria guardada"
            className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-white/15 bg-slate-900/55 px-3 py-1.5 text-xs font-medium tracking-[0.02em] text-white/95 backdrop-blur-md drop-shadow-[0_1px_4px_rgba(0,0,0,0.65)] transition-colors hover:bg-slate-900/75 hover:border-white/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/75 whitespace-nowrap shrink-0"
          >
            <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Memoria</span>
            {memories.length > 0 && (
              <span className="font-mono-tabular text-[11px] text-[#e0d6ff]">
                {memories.length}
              </span>
            )}
          </button>

          <div
            className="flex items-center gap-2 rounded-full border border-white/15 bg-slate-900/55 px-3 py-1.5 text-xs font-medium tracking-[0.02em] text-white backdrop-blur-md drop-shadow-[0_1px_4px_rgba(0,0,0,0.65)] whitespace-nowrap shrink-0"
            role="status"
            aria-live="polite"
          >
            {phase === "speaking" ? (
              <Volume2 className="h-3.5 w-3.5 text-[#f7d5aa]" aria-hidden="true" />
            ) : phase === "listening" ? (
              <Mic className="h-3.5 w-3.5 text-[#8ce6fa]" aria-hidden="true" />
            ) : phase === "error" ? (
              <AlertCircle className="h-3.5 w-3.5 text-[#fca5a5]" aria-hidden="true" />
            ) : null}
            <span
              className={
                phase === "speaking"
                  ? "text-[#fde6c8]"
                  : isThinking
                    ? "text-[#e3daff]"
                    : phase === "listening"
                      ? "text-[#caf3fc]"
                      : phase === "error"
                        ? "text-[#fecaca]"
                        : "text-white/95"
              }
            >
              {statusLabel}
            </span>
          </div>
        </div>
      </header>

      {/* Bottom anchor: quiet whisper caption, optional music card, optional sources, optional error, compact voice dock */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-10 flex flex-col items-center gap-3 px-4 pb-6 sm:gap-3.5 sm:px-5 sm:pb-8">
        {trimmedWhisper && isSessionActive && (phase === "speaking" || whisper?.speaker === "you") && (
          <p className="max-w-lg rounded-xl bg-slate-900/45 px-3.5 py-1.5 text-center text-sm leading-relaxed text-white/95 backdrop-blur-sm drop-shadow-[0_1px_3px_rgba(0,0,0,0.7)] [text-wrap:balance]">
            <span className="mr-2 font-medium text-white/65">
              {whisper?.speaker === "you" ? "Tú" : activeAvatar.name}
            </span>
            {trimmedWhisper}
          </p>
        )}

        {musicCard && (() => {
          const listenHref =
            musicCard.listenUrl ||
            musicCard.url ||
            `https://www.youtube.com/results?search_query=${encodeURIComponent(
              `${musicCard.title} ${musicCard.artist}`.trim(),
            )}`;
          const sourceLabel = musicCard.sourceName || (musicCard.url?.includes("apple.com") ? "iTunes / Apple Music" : "YouTube");
          const sourceHref = musicCard.sourceUrl || musicCard.url || listenHref;
          const listenButtonText = musicCard.previewUrl
            ? musicCard.listenLabel || "Abrir"
            : musicCard.listenLabel
              ? `Escuchar en ${musicCard.listenLabel}`
              : "Escuchar";

          return (
            <div className="pointer-events-auto flex w-full max-w-lg flex-col gap-2 rounded-2xl border border-white/15 bg-slate-900/75 p-3 shadow-[0_12px_36px_rgba(0,0,0,0.5)] backdrop-blur-md">
              <div className="flex items-center gap-3">
                {musicCard.artworkUrl ? (
                  <a
                    href={listenHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`Escuchar ${musicCard.title}`}
                    className="shrink-0 overflow-hidden rounded-lg border border-white/20 transition-opacity hover:opacity-90"
                  >
                    <img
                      src={musicCard.artworkUrl}
                      alt={musicCard.title}
                      className="h-14 w-14 object-cover"
                    />
                  </a>
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white/85">
                    <Music className="h-6 w-6" aria-hidden="true" />
                  </div>
                )}

                <div className="min-w-0 flex-1 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
                  <a
                    href={listenHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block truncate text-sm font-semibold text-white underline-offset-4 hover:underline"
                    title={`Abrir "${musicCard.title}" para escuchar`}
                  >
                    {musicCard.title}
                  </a>
                  <p className="truncate text-xs text-slate-200">
                    {musicCard.artist}
                    {musicCard.album ? ` · ${musicCard.album}` : ""}
                  </p>
                  {(musicCard.year || musicCard.genre) && (
                    <p className="mt-0.5 truncate text-[11px] text-slate-300">
                      {[musicCard.year, musicCard.genre].filter(Boolean).join(" · ")}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {musicCard.previewUrl && (
                    <button
                      type="button"
                      onClick={toggleMusicPreview}
                      aria-label={isPlayingPreview ? "Pausar vista previa" : "Escuchar vista previa de 30 segundos"}
                      title={isPlayingPreview ? "Pausar" : "Reproducir muestra (30s)"}
                      className="flex h-9 items-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-2.5 text-xs font-medium text-white transition-colors hover:bg-white/25"
                    >
                      {isPlayingPreview ? (
                        <>
                          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Pausa</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5 translate-x-[0.5px]" aria-hidden="true" />
                          <span>Play</span>
                        </>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      stopPreviewAudio();
                      setMusicCard(null);
                    }}
                    aria-label="Ocultar tarjeta musical"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/15 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/12 pt-2 text-[11px]">
                <div className="flex items-center gap-1.5 min-w-0 text-slate-300">
                  <span className="shrink-0 text-slate-400">Fuente:</span>
                  <a
                    href={sourceHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="truncate font-medium text-slate-100 underline decoration-white/35 underline-offset-2 transition-colors hover:text-white hover:decoration-white/85"
                  >
                    {sourceLabel}
                  </a>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <a
                    href={listenHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/14 px-2.5 py-1 font-medium text-white transition-colors hover:bg-white/24"
                  >
                    <span>{listenButtonText}</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                  {musicCard.spotifyUrl && (
                    <a
                      href={musicCard.spotifyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/8 px-2.5 py-1 font-medium text-slate-100 transition-colors hover:bg-white/18 hover:text-white"
                    >
                      <span>Spotify</span>
                      <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {sources.length > 0 && (
          <div className="pointer-events-auto flex max-w-2xl flex-wrap items-center justify-center gap-x-3 gap-y-1.5 rounded-xl border border-white/15 bg-slate-900/75 px-3.5 py-2 text-xs text-slate-200 shadow-[0_8px_24px_rgba(0,0,0,0.4)] backdrop-blur-md">
            <span className="font-medium text-slate-300">Fuentes:</span>
            {sources.map((src, idx) => (
              <span key={src.url} className="inline-flex items-center gap-3">
                {idx > 0 && <span aria-hidden="true" className="text-slate-400">·</span>}
                <a
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={src.snippet || src.url}
                  className="text-white underline decoration-white/40 underline-offset-4 transition-colors hover:text-white hover:decoration-white/90"
                >
                  {src.title}
                </a>
              </span>
            ))}
            <button
              type="button"
              onClick={() => setSources([])}
              aria-label="Ocultar fuentes"
              className="ml-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-slate-300 transition-colors hover:bg-white/15 hover:text-white"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        )}

        {errorMessage && (
          <div
            className="pointer-events-auto flex max-w-md items-center gap-3 rounded-xl border border-[#f59c9c]/25 bg-[#191018]/90 px-4 py-2.5 text-xs text-[#fbd5d5]"
            role="alert"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-[#f59c9c]" aria-hidden="true" />
            <span className="leading-snug">{errorMessage}</span>
            <button
              type="button"
              onClick={() => {
                setErrorMessage(null);
                setPhase("idle");
              }}
              aria-label="Cerrar error"
              className="ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white/60 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        <div
          className="pointer-events-auto flex w-full max-w-2xl flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-white/12 bg-[#0a0f1c]/82 p-1.5 shadow-[0_14px_48px_rgba(0,0,0,0.48)] sm:flex-nowrap"
          role="group"
          aria-label="Controles de voz"
        >
          {!isSessionActive ? (
            <button
              type="button"
              onClick={() => void handleRecord()}
              aria-label="Iniciar conversación de voz"
              className="flex h-11 items-center gap-2 rounded-xl bg-[#e9eff8] px-4 text-sm font-medium text-[#070b14] transition-[background-color,color,transform] duration-150 ease-out hover:bg-white active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7adbf2] whitespace-nowrap shrink-0"
            >
              <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Grabar</span>
            </button>
          ) : phase === "speaking" ? (
            <button
              type="button"
              onClick={() => handleInterruptNow(false)}
              aria-label="Interrumpir respuesta"
              className="flex h-11 items-center gap-2 rounded-xl bg-[#f2c896]/20 px-4 text-sm font-medium text-[#fde7cb] transition-[background-color,color,transform] duration-150 ease-out hover:bg-[#f2c896]/30 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2c896] whitespace-nowrap shrink-0"
            >
              <Hand className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Silenciar</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSendAudioTurn}
              disabled={phase === "connecting"}
              aria-label="Enviar pregunta de audio"
              className="flex h-11 items-center gap-2 rounded-xl bg-[#7adbf2]/22 px-4 text-sm font-medium text-[#cef5ff] transition-[background-color,color,transform] duration-150 ease-out hover:bg-[#7adbf2]/34 disabled:opacity-50 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7adbf2] whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Enviar audio</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleStop}
            disabled={!isSessionActive}
            aria-label="Detener sesión"
            className={`flex h-11 items-center gap-2 rounded-xl px-3.5 text-sm font-medium transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70 whitespace-nowrap shrink-0 ${
              isSessionActive
                ? "bg-white/10 text-white hover:bg-white/18"
                : "bg-transparent text-white/30"
            }`}
          >
            <Square className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true" />
            <span>Detener</span>
          </button>

          <form onSubmit={handleSubmitText} className="flex min-w-0 flex-1 items-center gap-1.5 pl-1">
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder={`Pregúntale a ${activeAvatar.name}…`}
              aria-label={`Escribir pregunta para ${activeAvatar.name}`}
              className="h-10 min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-3 text-sm text-white placeholder:text-white/40 focus:border-white/30 focus:bg-white/8 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!textInput.trim()}
              aria-label="Enviar pregunta"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white transition-colors hover:bg-white/20 disabled:bg-transparent disabled:text-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/75"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>

          <div
            className="hidden h-5 w-px bg-white/12 shrink-0 sm:block"
            aria-hidden="true"
          />

          <div className="hidden min-w-[4.5rem] items-center justify-center px-2 text-xs text-white/65 whitespace-nowrap shrink-0 sm:flex">
            <span className={isSessionActive ? "font-mono-tabular text-white/85" : "text-white/50"}>
              {isSessionActive ? formatElapsed(elapsedSec) : "En espera"}
            </span>
          </div>
        </div>
      </div>

      <MemoryDrawer
        open={memoryOpen}
        memories={memories}
        onClose={() => setMemoryOpen(false)}
        onAdd={handleAddMemory}
        onDelete={handleDeleteMemory}
        onClearAll={handleClearMemories}
      />
    </main>
  );
}
