"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

type Tone = "neutral" | "success" | "warning" | "danger";

interface ToastItem {
  id: number;
  message: string;
  tone: Tone;
}

interface ToastApi {
  toast: (message: string, tone?: Tone) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const TONE_DOT: Record<Tone, string> = {
  neutral: "bg-brass",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
};

const DURATION_MS = 3600;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const idRef = useRef(0);

  const dismiss = useCallback((id: number) => {
    setItems((list) => list.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, tone: Tone = "neutral") => {
      const id = ++idRef.current;
      // Keep at most three on screen; newest last.
      setItems((list) => [...list.filter((t) => t.message !== message).slice(-2), { id, message, tone }]);
      setTimeout(() => dismiss(id), DURATION_MS);
    },
    [dismiss],
  );

  const api = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        // Mobile: above the bottom action bar. Desktop: in the empty middle of the header, so toasts never cover the board, player strips or side panel.
        className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+76px)] z-50 flex flex-col items-center gap-2 px-4 lg:bottom-auto lg:top-1.5"
      >
        {items.map((t) => (
          <div
            key={t.id}
            role="status"
            className="pointer-events-auto flex max-w-sm animate-rise-in items-center gap-3 rounded-panel border border-line-strong bg-raised px-4 py-3 text-label text-fg shadow-overlay"
          >
            <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${TONE_DOT[t.tone]}`} />
            <span>{t.message}</span>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              className="-mr-1 ml-1 rounded px-1 text-fg-subtle transition-colors hover:text-fg"
              aria-label="Dismiss notification"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}
