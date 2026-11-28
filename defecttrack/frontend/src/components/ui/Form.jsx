import { Check, ChevronDown } from "lucide-react";
import { useRef, useState } from "react";
import { useAppData } from "../../context/AppDataContext";
import { useClickOutside } from "../../hooks/useClickOutside";

/** Project scope dropdown placed inside page headers instead of the top navbar. */
export function ProjectFilter({ className = "" }) {
  const { projects, projectId, selectedProject, setProjectId } = useAppData();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useClickOutside(ref, () => setOpen(false), open);

  const currentLabel = selectedProject ? selectedProject.name : "All projects";

  const choose = (id) => {
    setProjectId(id);
    setOpen(false);
  };

  return (
    <div className={`inline-flex items-center gap-2.5 ${className}`}>
      <span id="project-filter-label" className="shrink-0 text-sm font-medium text-muted">Projects</span>
      <div className="relative" ref={ref}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-labelledby="project-filter-label"
          aria-haspopup="listbox"
          aria-expanded={open}
          title={currentLabel}
          className="inline-flex min-w-[200px] max-w-full items-center justify-between gap-3 rounded-xl border border-line bg-white px-3.5 py-2 text-sm shadow-sm transition-colors hover:border-brand-600/40"
        >
          <span className="max-w-[240px] truncate font-semibold text-ink sm:max-w-[300px]">{currentLabel}</span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
        </button>

        {open && (
          <div className="absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-line bg-white shadow-lg">
            <ul role="listbox" aria-label="Projects" className="max-h-60 overflow-y-auto py-1">
              <li>
                <button
                  type="button"
                  role="option"
                  aria-selected={projectId === "all"}
                  onClick={() => choose("all")}
                  className={`flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-sm hover:bg-canvas ${
                    projectId === "all" ? "bg-brand-50 font-semibold text-brand-700" : "text-ink"
                  }`}
                >
                  <span>All projects</span>
                  {projectId === "all" && <Check className="h-4 w-4 shrink-0 text-brand-600" />}
                </button>
              </li>
              {projects.map((p) => {
                const selected = String(p.id) === String(projectId);
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => choose(p.id)}
                      className={`flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-sm hover:bg-canvas ${
                        selected ? "bg-brand-50 font-semibold text-brand-700" : "text-ink"
                      }`}
                    >
                      <span className="min-w-0 truncate">{p.name}</span>
                      {selected && <Check className="h-4 w-4 shrink-0 text-brand-600" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

export function Field({ label, required, error, hint, htmlFor, children, className = "" }) {
  return (
    <div className={className}>
      {label && (
        <label className="label" htmlFor={htmlFor}>
          {label}{required && <span className="text-danger-600"> *</span>}
        </label>
      )}
      {children}
      {error ? <p className="mt-1 text-xs text-danger-600" role="alert">{error}</p> : hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

export const inputClass = (error) => `input ${error ? "border-danger-600 focus:border-danger-600 focus:ring-danger-50" : ""}`;

/** Checkbox list for choosing several people. */
export function CheckList({ options, value, onChange, empty = "Nobody to choose yet." }) {
  if (!options.length) return <p className="rounded-md border border-dashed border-line px-3 py-3 text-sm text-muted">{empty}</p>;
  const toggle = (id) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  return (
    <div className="max-h-44 overflow-y-auto rounded-md border border-line">
      {options.map((o) => (
        <label key={o.id} className="flex cursor-pointer items-center gap-2.5 border-b border-line px-3 py-2 text-sm last:border-0 hover:bg-canvas">
          <input type="checkbox" className="h-4 w-4 shrink-0 accent-brand-600" checked={value.includes(o.id)} onChange={() => toggle(o.id)} />
          <div className="min-w-0 flex-1">
            <p className="truncate">{o.full_name}</p>
            {o.email && <p className="truncate text-xs text-muted">{o.email}</p>}
          </div>
        </label>
      ))}
    </div>
  );
}

export function Tabs({ tabs, active, onChange }) {
  return (
    <div className="mb-6 flex flex-wrap gap-1 border-b border-line" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={active === t.id} onClick={() => onChange(t.id)}
          className={`whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
            active === t.id ? "border-brand-600 text-brand-700" : "border-transparent text-muted hover:text-ink"}`}>
          {t.label}
        </button>
      ))}
    </div>
  );
}
