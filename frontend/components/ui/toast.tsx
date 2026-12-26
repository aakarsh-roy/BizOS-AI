"use client";

import { AlertTriangle, CheckCircle2, X } from "lucide-react";
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface ToastItem {
  id: number;
  tone: "success" | "error";
  text: string;
}

interface ToastApi {
  success: (text: string) => void;
  error: (text: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

/** `const toast = useToast(); toast.success("Lead saved")` */
export function useToast(): ToastApi {
  const context = use(ToastContext);
  if (!context) throw new Error("useToast needs ToastProvider above it");
  return context;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const add = useCallback((tone: ToastItem["tone"], text: string) => {
    const id = nextId.current++;
    // Repeating a message replaces it instead of stacking copies.
    setItems((current) => [...current.filter((item) => item.text !== text), { id, tone, text }].slice(-3));
  }, []);
  const remove = useCallback((id: number) => setItems((current) => current.filter((item) => item.id !== id)), []);

  const value = useMemo<ToastApi>(
    () => ({ success: (text) => add("success", text), error: (text) => add("error", text) }),
    [add],
  );

  return (
    <ToastContext value={value}>
      {children}
      <div
        aria-live="polite"
        aria-relevant="additions"
        data-toasts
        // Top on phones and bottom centre elsewhere, clear of dialog buttons and the bottom bar.
        className="pointer-events-none fixed inset-x-4 top-16 z-70 flex flex-col items-center gap-2 sm:top-auto sm:bottom-6"
      >
        {items.map((item) => (
          <Toast key={item.id} item={item} onClose={remove} />
        ))}
      </div>
    </ToastContext>
  );
}

function Toast({ item, onClose }: { item: ToastItem; onClose: (id: number) => void }) {
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(() => onClose(item.id), item.tone === "error" ? 9000 : 5000);
    return () => clearTimeout(timer);
  }, [item, onClose, paused]);

  const Icon = item.tone === "error" ? AlertTriangle : CheckCircle2;
  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="pointer-events-auto flex w-full max-w-sm animate-pop items-start gap-2.5 rounded-md border border-line bg-raised py-2 pr-2 pl-3.5 text-sm shadow-float"
    >
      <Icon
        aria-hidden="true"
        className={cn("mt-1.5 size-4 shrink-0", item.tone === "error" ? "text-danger" : "text-success")}
      />
      <p className="flex-1 py-1">{item.text}</p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => onClose(item.id)}
        className="grid size-7 shrink-0 place-items-center rounded-sm text-muted hover:bg-hover hover:text-ink"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}
