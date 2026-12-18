import { Paperclip, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fmtBytes } from "../../utils/format";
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

/** Confirmation with optional required comment and evidence file upload. onConfirm may throw; the error is shown in the dialog. */
export function ConfirmDialog({ title, message, confirmLabel, variant = "primary", commentLabel, commentRequired, allowFiles = false, filesLabel = "Evidence (screenshots / files)", onConfirm, onClose }) {
  const [comment, setComment] = useState("");
  const [files, setFiles] = useState([]);
  const fileInputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const addFiles = (list) => {
    const blocked = /\.(exe|bat|cmd|sh|msi|ps1|vbs|scr|com)$/i;
    const next = [...files];
    for (const f of list) {
      if (next.length >= 10) { setError("You can attach up to 10 files."); break; }
      if (blocked.test(f.name || "")) { setError(`${f.name}: executable files are not allowed.`); continue; }
      if (f.size > 10 * 1048576) { setError(`${f.name} is larger than 10 MB.`); continue; }
      const name = f.name && f.name !== "image.png" ? f.name : `evidence-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.png`;
      next.push(new File([f], name, { type: f.type || "application/octet-stream" }));
    }
    setFiles(next);
  };

  const go = async () => {
    if (commentRequired && !comment.trim()) return setError(`${commentLabel} is required.`);
    setBusy(true);
    setError(null);
    try {
      await onConfirm(comment.trim(), files);
      onClose();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };
  return (
    <Modal title={title} onClose={onClose} size={allowFiles ? "md" : "sm"}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={variant} loading={busy} onClick={go}>{confirmLabel}</Button></>}>
      <div className="space-y-4">
        <ErrorBanner message={error} />
        {message && <p className="text-sm text-muted">{message}</p>}
        {commentLabel && (
          <div>
            <label className="label" htmlFor="confirm-comment">{commentLabel}{commentRequired && <span className="text-danger-600"> *</span>}</label>
            <textarea
              id="confirm-comment"
              rows={4}
              className="input"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              onPaste={(e) => {
                if (!allowFiles) return;
                const pasted = [...(e.clipboardData?.items || [])].filter((i) => i.kind === "file").map((i) => i.getAsFile()).filter(Boolean);
                if (pasted.length) { e.preventDefault(); addFiles(pasted); }
              }}
            />
          </div>
        )}
        {allowFiles && (
          <div>
            <label className="label">{filesLabel}</label>
            <div
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                if (e.dataTransfer?.files?.length) { e.preventDefault(); addFiles([...e.dataTransfer.files]); }
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fileInputRef.current?.click()}
              className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-line px-3 py-3 text-xs text-muted hover:border-brand-500 hover:bg-canvas"
            >
              <Paperclip className="h-4 w-4 text-brand-600" />
              <span><span className="font-medium text-brand-600">Choose screenshots or files</span>, drag &amp; drop, or press Ctrl+V</span>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files?.length) addFiles([...e.target.files]);
                e.target.value = "";
              }}
            />
            {files.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {files.map((f, idx) => (
                  <div key={idx} className="inline-flex items-center gap-1.5 rounded-md border border-line bg-canvas/60 px-2 py-1 text-xs">
                    <Paperclip className="h-3 w-3 text-brand-600" />
                    <span className="max-w-[11rem] truncate font-medium">{f.name}</span>
                    <span className="text-[11px] text-muted">{fmtBytes(f.size)}</span>
                    <button type="button" onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))} className="rounded p-0.5 text-muted hover:text-danger-600" aria-label={`Remove ${f.name}`}>
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
