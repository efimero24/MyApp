import { useEffect, useState } from "react";
import { Bookmark, Plus, Trash2, X } from "lucide-react";
import {
  MEMORY_CATEGORY_LABELS,
  MEMORY_CATEGORY_OPTIONS,
} from "../memory.ts";
import type { MemoryCategory, MemoryItem } from "../memory.ts";

interface MemoryDrawerProps {
  open: boolean;
  memories: MemoryItem[];
  onClose: () => void;
  onAdd: (entry: { categoria: MemoryCategory; clave: string; valor: string }) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
}

export function MemoryDrawer({
  open,
  memories,
  onClose,
  onAdd,
  onDelete,
  onClearAll,
}: MemoryDrawerProps) {
  const [categoria, setCategoria] = useState<MemoryCategory>("nacimiento");
  const [clave, setClave] = useState("");
  const [valor, setValor] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!open) {
      setConfirmClear(false);
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanValor = valor.trim();
    if (!cleanValor) return;
    onAdd({
      categoria,
      clave: clave.trim() || MEMORY_CATEGORY_LABELS[categoria],
      valor: cleanValor,
    });
    setClave("");
    setValor("");
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-end bg-black/55 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="memory-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="flex h-full max-h-[42rem] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-white/14 bg-[#0b1020]/96 text-[#eef2f7] shadow-[0_24px_64px_rgba(0,0,0,0.62)]">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Bookmark className="h-4 w-4 text-[#d4c8ff]" aria-hidden="true" />
            <h2 id="memory-drawer-title" className="text-sm font-semibold tracking-[0.01em] text-white">
              Memoria de Cher
            </h2>
            <span className="text-xs text-white/45">({memories.length})</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar memoria"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-white/60 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/75"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-2.5 border-b border-white/10 bg-white/[0.02] p-4">
          <p className="text-xs leading-relaxed text-white/55">
            Cher guarda aquí tus datos importantes para recordarlos en cada conversación. También puedes agregarlos manualmente.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={categoria}
              onChange={(e) => setCategoria(e.target.value as MemoryCategory)}
              aria-label="Categoría del recuerdo"
              className="h-9 rounded-lg border border-white/12 bg-[#12182d] px-2.5 text-xs text-white focus:border-white/35 focus:outline-none"
            >
              {MEMORY_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={clave}
              onChange={(e) => setClave(e.target.value)}
              placeholder="Etiqueta (ej. Fecha)"
              aria-label="Etiqueta del recuerdo"
              className="h-9 rounded-lg border border-white/12 bg-[#12182d] px-2.5 text-xs text-white placeholder:text-white/35 focus:border-white/35 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              placeholder="Ej. 14/05/1992, 08:30 AM, Bogotá"
              aria-label="Detalle a recordar"
              className="h-9 min-w-0 flex-1 rounded-lg border border-white/12 bg-[#12182d] px-3 text-xs text-white placeholder:text-white/35 focus:border-white/35 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!valor.trim()}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#e9eff8] px-3 text-xs font-medium text-[#070b14] transition-colors hover:bg-white disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7adbf2]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Guardar</span>
            </button>
          </div>
        </form>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {memories.length === 0 ? (
            <div className="flex h-full min-h-[10rem] flex-col items-center justify-center gap-2 text-center px-4">
              <p className="text-sm font-medium text-white/65">Sin recuerdos guardados</p>
              <p className="max-w-xs text-xs leading-relaxed text-white/40">
                Cuéntale a Cher tu nombre, fecha, hora y lugar de nacimiento, tus metas o preferencias y los guardará automáticamente aquí.
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {memories.map((item) => (
                <li
                  key={item.id}
                  className="group flex items-start justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[11px] text-white/45">
                      <span className="font-medium text-[#d4c8ff]/90">
                        {MEMORY_CATEGORY_LABELS[item.categoria]}
                      </span>
                      {item.clave && item.clave !== MEMORY_CATEGORY_LABELS[item.categoria] && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{item.clave}</span>
                        </>
                      )}
                    </div>
                    <p className="mt-0.5 break-words text-xs leading-relaxed text-white/88">
                      {item.valor}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDelete(item.id)}
                    aria-label={`Borrar ${item.clave}`}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white/35 transition-colors hover:bg-[#f59c9c]/15 hover:text-[#f8b4b4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {memories.length > 0 && (
          <div className="flex items-center justify-between border-t border-white/10 px-4 py-3 text-xs">
            <span className="text-white/40">Guardado localmente en este navegador</span>
            {confirmClear ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded-lg px-2.5 py-1 text-white/60 hover:bg-white/10 hover:text-white"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClear(false);
                  }}
                  className="rounded-lg bg-[#f59c9c]/20 px-2.5 py-1 font-medium text-[#fbd5d5] hover:bg-[#f59c9c]/32"
                >
                  Confirmar
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="rounded-lg px-2.5 py-1 text-white/55 transition-colors hover:bg-white/10 hover:text-[#fbd5d5]"
              >
                Borrar todo
              </button>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
