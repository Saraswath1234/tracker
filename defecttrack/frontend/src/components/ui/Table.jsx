import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";

function startColumnResize(e) {
  e.preventDefault();
  e.stopPropagation();
  const th = e.currentTarget.closest("th");
  if (!th) return;
  const startX = e.clientX;
  const startWidth = th.getBoundingClientRect().width;
  const onMove = (ev) => {
    const next = Math.max(60, Math.round(startWidth + (ev.clientX - startX)));
    th.style.width = `${next}px`;
    th.style.minWidth = `${next}px`;
    th.style.maxWidth = `${next}px`;
  };
  const onUp = () => {
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
  };
  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
}

function ResizeHandle() {
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      onMouseDown={startColumnResize}
      onClick={(e) => e.stopPropagation()}
      title="Drag to resize column"
      className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize select-none hover:bg-brand-500/40"
    />
  );
}

export function SortHeader({ label, field, sort, order, onSort, className = "" }) {
  const active = sort === field;
  const Icon = !active ? ArrowUpDown : order === "asc" ? ArrowUp : ArrowDown;
  return (
    <th className={`relative whitespace-nowrap border-r border-line last:border-r-0 px-4 py-3.5 text-left font-bold text-ink ${className}`} aria-sort={active ? (order === "asc" ? "ascending" : "descending") : "none"}>
      <button onClick={() => onSort(field)} className="inline-flex items-center gap-1.5 font-bold text-ink hover:text-brand-600">
        {label}<Icon className={`h-3.5 w-3.5 ${active ? "text-brand-600" : "text-muted opacity-60"}`} />
      </button>
      <ResizeHandle />
    </th>
  );
}

export function Th({ children, className = "" }) {
  return (
    <th className={`relative whitespace-nowrap border-r border-line last:border-r-0 px-4 py-3.5 text-left font-bold text-ink ${className}`}>
      {children}
      <ResizeHandle />
    </th>
  );
}

export function TableShell({ children, className = "" }) {
  return (
    <div className={`overflow-x-auto ${className}`}>
      <table className="w-max min-w-full border-collapse text-sm [&_th]:border-r [&_th]:border-line [&_th:last-child]:border-r-0 [&_td]:border-r [&_td]:border-line [&_td:last-child]:border-r-0">{children}</table>
    </div>
  );
}

export const theadClass = "border-b border-line bg-canvas text-xs font-bold tracking-wide text-ink";
export const rowClass = "border-b border-line last:border-0 transition-colors hover:bg-canvas/60";

export function Pagination({ page, pageSize, total, onPage, onPageSize }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="flex flex-col items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm sm:flex-row">
      <span className="text-muted">{total ? `Showing ${from}–${to} of ${total}` : "No results"}</span>
      <div className="flex items-center gap-3">
        {onPageSize && (
          <label className="flex items-center gap-2 text-muted">
            Rows
            <select className="input w-auto py-1" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
              {[10, 20, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        )}
        <div className="flex items-center gap-1">
          <button className="rounded-md border border-line p-1.5 disabled:opacity-40" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button>
          <span className="px-2 tabular-nums">Page {page} of {pages}</span>
          <button className="rounded-md border border-line p-1.5 disabled:opacity-40" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></button>
        </div>
      </div>
    </div>
  );
}
