import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Button from "./Button";
import { ErrorBanner } from "./States";

export default function Modal({ title, description, onClose, children, footer, size = "md" }) {
  const ref = useRef(null);
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const first = ref.current?.querySelector("input, select, textarea, button:not([aria-label=Close])");
    first?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const width = { sm: "max-w-md", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" }[size];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <div ref={ref} className={`flex max-h-[calc(100vh-2rem)] w-full flex-col ${width} rounded-lg bg-white shadow-xl`}>
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div>
            <h2 id="modal-title" className="text-base font-semibold">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
          </div>
          <button onClick={onClose} className="rounded p-1 text-muted hover:bg-canvas hover:text-ink" aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex shrink-0 justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>}
      </div>
    </div>
  );
}

/** Confirmation with optional required comment. onConfirm may throw; the error is shown in the dialog. */
export function ConfirmDialog({ title, message, confirmLabel, variant = "primary", commentLabel, commentRequired, onConfirm, onClose }) {
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const go = async () => {
    if (commentRequired && !comment.trim()) return setError(`${commentLabel} is required.`);
    setBusy(true);
    setError(null);
    try {
      await onConfirm(comment.trim());
      onClose();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };
  return (
    <Modal title={title} onClose={onClose} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={variant} loading={busy} onClick={go}>{confirmLabel}</Button></>}>
      <div className="space-y-4">
        <ErrorBanner message={error} />
        {message && <p className="text-sm text-muted">{message}</p>}
        {commentLabel && (
          <div>
            <label className="label" htmlFor="confirm-comment">{commentLabel}{commentRequired && <span className="text-danger-600"> *</span>}</label>
            <textarea id="confirm-comment" rows={4} className="input" value={comment} onChange={(e) => setComment(e.target.value)} />
          </div>
        )}
      </div>
    </Modal>
  );
}
