import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

interface ToastOptions {
  message: string;
  /** Shown as a button, e.g. "Undo". */
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
}

const ToastContext = createContext<(toast: ToastOptions) => void>(() => {});

const FADE_AFTER_MS = 4000;

/** Undo beats "Are you sure?": deleting is instant and reversible.
 *
 * Two kinds of message, on purpose:
 * - With an action (Undo): stays until dismissed or replaced. A timer could take
 *   the Undo away before someone slow, or using assistive technology, reaches it.
 * - Without one ("Saved"): nothing can be lost, so it fades after a few seconds
 *   instead of sitting on screen. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastOptions | null>(null);
  const show = useCallback((next: ToastOptions) => setToast(next), []);

  useEffect(() => {
    if (!toast || toast.actionLabel) return;
    const timer = setTimeout(() => setToast(null), FADE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [toast]);
  const value = useMemo(() => show, [show]);

  return (
    <ToastContext value={value}>
      {children}
      {/* The live region exists before its text does, so screen readers announce changes. */}
      <div
        role="status"
        aria-live="polite"
        // Above the round Add button, never on top of it: the main action stays reachable.
        className="pointer-events-none fixed inset-x-0 bottom-[calc(10rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-4 lg:bottom-28"
      >
        {toast && (
          <div className="pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-xl bg-primary py-2 pl-4 pr-2 text-on-primary shadow-xl">
            <p className="flex-1 text-base">{toast.message}</p>
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                className="h-12 rounded-lg px-4 text-base font-bold underline underline-offset-4"
                onClick={async () => {
                  const run = toast.onAction;
                  setToast(null);
                  await run?.();
                }}
              >
                {toast.actionLabel}
              </button>
            )}
            <button
              type="button"
              aria-label="Dismiss"
              className="h-12 w-12 rounded-lg text-xl"
              onClick={() => setToast(null)}
            >
              &times;
            </button>
          </div>
        )}
      </div>
    </ToastContext>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useToast() {
  return useContext(ToastContext);
}
