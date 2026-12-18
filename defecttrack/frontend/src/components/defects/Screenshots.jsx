import { ImagePlus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { blobUrl } from "../../services/api";
import { fmtBytes } from "../../utils/format";

const ACCEPT = ["image/png", "image/jpeg", "image/gif", "image/webp"];

/** Pick screenshots by click, drag-and-drop, or Ctrl+V anywhere on the page. */
export function ScreenshotPicker({ files, onChange, maxMb = 10, onError, compact = false }) {
  const input = useRef(null);
  const [drag, setDrag] = useState(false);
  const [previews, setPreviews] = useState([]);

  const add = (list) => {
    const ok = [];
    for (const f of list) {
      if (!ACCEPT.includes(f.type)) { onError?.(`${f.name || "That file"} isn't an image (PNG, JPEG, GIF or WebP).`); continue; }
      if (f.size > maxMb * 1048576) { onError?.(`${f.name} is larger than ${maxMb} MB.`); continue; }
      const name = f.name && f.name !== "image.png" ? f.name : `pasted-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.png`;
      ok.push(new File([f], name, { type: f.type }));
    }
    if (ok.length) onChange([...files, ...ok]);
  };

  useEffect(() => {
    const onPaste = (e) => {
      if (e.target?.closest?.("[data-discussion-form]")) return;
      const imgs = [...(e.clipboardData?.items || [])].filter((i) => i.kind === "file" && i.type.startsWith("image/")).map((i) => i.getAsFile());
      if (imgs.length) { e.preventDefault(); add(imgs); }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  });

  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach(URL.revokeObjectURL);
  }, [files]);

  return (
    <div>
      <div
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); add([...e.dataTransfer.files]); }}
        role="button" tabIndex={0} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-md border border-dashed px-4 text-center text-sm transition-colors ${compact ? "py-4" : "py-7"} ${
          drag ? "border-brand-600 bg-brand-50" : "border-line hover:border-brand-600 hover:bg-canvas"}`}
      >
        <ImagePlus className="mb-2 h-5 w-5 text-muted" />
        <p><span className="font-medium text-brand-600">Choose images</span>, drag them here, or press <kbd className="rounded border border-line bg-canvas px-1.5 text-xs">Ctrl</kbd> + <kbd className="rounded border border-line bg-canvas px-1.5 text-xs">V</kbd> to paste a screenshot</p>
        <p className="mt-1 text-xs text-muted">PNG, JPEG, GIF or WebP, up to {maxMb} MB each</p>
        <input ref={input} type="file" accept={ACCEPT.join(",")} multiple hidden onChange={(e) => { add([...e.target.files]); e.target.value = ""; }} />
      </div>
      {files.length > 0 && (
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {files.map((f, i) => (
            <li key={i} className="group relative overflow-hidden rounded-md border border-line">
              {previews[i] && <img src={previews[i]} alt={f.name} className="h-24 w-full object-cover" />}
              <p className="truncate px-2 py-1 text-xs text-muted">{f.name} · {fmtBytes(f.size)}</p>
              <button type="button" onClick={() => onChange(files.filter((_, j) => j !== i))}
                className="absolute right-1 top-1 rounded bg-white/90 p-1 text-danger-600 shadow" aria-label={`Remove ${f.name}`}>
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AuthImage({ attachmentId, alt, className }) {
  const [src, setSrc] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let url, live = true;
    blobUrl(`/api/attachments/${attachmentId}`).then((u) => { url = u; live ? setSrc(u) : URL.revokeObjectURL(u); }).catch(() => setFailed(true));
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [attachmentId]);
  if (failed) return <div className={`flex items-center justify-center bg-canvas text-xs text-muted ${className}`}>Image unavailable</div>;
  if (!src) return <div className={`animate-pulse bg-canvas ${className}`} />;
  return <img src={src} alt={alt} className={className} />;
}

export function AttachmentGallery({ attachments, canDelete, onDelete }) {
  const [open, setOpen] = useState(null);
  if (!attachments.length) return <p className="text-sm text-muted">No screenshots attached.</p>;
  return (
    <>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {attachments.map((a) => (
          <li key={a.id} className="overflow-hidden rounded-md border border-line">
            <button onClick={() => setOpen(a)} className="block w-full" aria-label={`Open ${a.file_name}`}>
              <AuthImage attachmentId={a.id} alt={a.file_name} className="h-28 w-full object-cover" />
            </button>
            <div className="flex items-center justify-between gap-1 px-2 py-1.5">
              <span className="truncate text-xs text-muted" title={a.file_name}>{a.file_name}</span>
              {canDelete(a) && (
                <button onClick={() => onDelete(a)} className="rounded p-1 text-muted hover:text-danger-600" aria-label={`Remove ${a.file_name}`}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/80 p-6" onClick={() => setOpen(null)} role="dialog" aria-modal="true">
          <button className="absolute right-4 top-4 rounded bg-white/10 p-2 text-white" aria-label="Close"><X className="h-5 w-5" /></button>
          <AuthImage attachmentId={open.id} alt={open.file_name} className="max-h-full max-w-full rounded object-contain" />
        </div>
      )}
    </>
  );
}
