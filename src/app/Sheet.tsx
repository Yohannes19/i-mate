import { useEffect, useId, useRef, type ReactNode } from "react";

/** A modal sheet: a native <dialog>, so focus is trapped, Escape closes it and the
 * page behind is inert, with no extra code. A bottom sheet on a phone (thumb reach),
 * a centred card on larger screens. Focus returns to whatever opened it on close. */
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // Unique per sheet: one can open on top of another, and a shared id would give the
  // upper sheet the lower one's name.
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      aria-labelledby={titleId}
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-3xl border border-rule bg-surface p-0 pb-[env(safe-area-inset-bottom)] text-ink shadow-2xl backdrop:bg-black/50 sm:m-auto sm:max-w-md sm:rounded-3xl"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-rule bg-surface px-5 py-4">
        <h2 id={titleId} className="scoreboard text-3xl">
          {title}
        </h2>
        <button
          type="button"
          onClick={() => ref.current?.close()}
          className="h-12 rounded-lg border border-control px-4 text-base font-medium hover:bg-canvas"
        >
          Close
        </button>
      </div>
      {children}
    </dialog>
  );
}
