import { Activity, ArrowRight, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ACTIONS, describeAction } from "../components/defects/historyText";
import PageHeader from "../components/ui/PageHeader";
import { EmptyState, ErrorBanner, Spinner } from "../components/ui/States";
import { Pagination } from "../components/ui/Table";
import { useAppData } from "../context/AppDataContext";
import { useAsync, useDebounce } from "../hooks/useAsync";
import { analyticsService, userService } from "../services/dataService";
import { initials } from "../utils/format";

const EMPTY = { search: "", project_id: "", actor_id: "", action: "", date_from: "", date_to: "" };

function dayKey(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayHeading(iso) {
  const d = new Date(iso);
  const now = new Date();
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(now) - startOf(d)) / 86_400_000);
  const formatted = d.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
  if (diffDays === 0) return `Today · ${formatted}`;
  if (diffDays === 1) return `Yesterday · ${formatted}`;
  return formatted;
}

function fmtClock(iso) {
  return iso ? new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }) : "";
}

function dotColor(action) {
  if (["RETEST_FAILED", "DELETED", "PROJECT_DELETED", "COMMENT_DELETED"].includes(action)) return "bg-danger-600";
  if (["RETEST_PASSED", "CREATED", "RESTORED", "PROJECT_RESTORED"].includes(action)) return "bg-success-600";
  if (["PRIORITY_CHANGED", "FIELD_UPDATED"].includes(action)) return "bg-amber-500";
  return "bg-brand-600";
}

function noteLabel(h) {
  if (h.action === "COMMENTED") return "Comment";
  if (h.action === "STATUS_CHANGED" && h.new_value === "Ready for Retest") return "Developer note";
  if (h.action === "RETEST_PASSED" || h.action === "RETEST_ACCEPTED" || h.action === "RETEST_FAILED") return "Tester feedback";
  if (h.action === "STATUS_CHANGED") return "Reason";
  return "Note";
}

export default function ActivityPage() {
  const { projects, projectId: topProject } = useAppData();
  const [f, setF] = useState(() => ({ ...EMPTY, project_id: topProject === "all" ? "" : topProject }));
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const search = useDebounce(f.search);

  useEffect(() => {
    setF((x) => ({ ...x, project_id: topProject === "all" ? "" : topProject }));
    setPage(1);
  }, [topProject]);

  const params = { ...f, search, page, page_size: pageSize };
  const { data, loading, error, reload } = useAsync(() => analyticsService.activity(params), [JSON.stringify(params)]);
  const people = useAsync(() => userService.options(), []);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setPage(1); };
  const active = Object.values(f).filter(Boolean).length;

  const grouped = useMemo(() => {
    const out = [];
    for (const h of data?.items || []) {
      const key = dayKey(h.created_at);
      const last = out[out.length - 1];
      if (last && last.key === key) last.items.push(h);
      else out.push({ key, label: dayHeading(h.created_at), items: [h] });
    }
    return out;
  }, [data]);

  return (
    <>
      <PageHeader title="Activity History" description="Every recorded change, filterable by project, person and type." />

      <div className="mb-5 space-y-3 rounded-xl border border-line bg-white p-4 shadow-sm">
        <div className="grid gap-3 md:grid-cols-3">
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Project</span>
            <select className="input mt-1" value={f.project_id} onChange={set("project_id")} aria-label="Project">
              <option value="">All projects</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Type</span>
            <select className="input mt-1" value={f.action} onChange={set("action")} aria-label="Change type">
              <option value="">All types</option>
              {Object.entries(ACTIONS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Person</span>
            <select className="input mt-1" value={f.actor_id} onChange={set("actor_id")} aria-label="Person">
              <option value="">Anyone</option>
              {(people.data || []).map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
            </select>
          </label>
        </div>

        <div className="grid gap-3 md:grid-cols-[1fr_170px_170px]">
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Search</span>
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input className="input pl-9" placeholder="Search by defect ID, project, summary, person or comment" value={f.search} onChange={set("search")} aria-label="Search activity" />
            </div>
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">From date</span>
            <input type="date" className="input mt-1" value={f.date_from} onChange={set("date_from")} max={f.date_to || undefined} aria-label="From date" />
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">To date</span>
            <input type="date" className="input mt-1" value={f.date_to} onChange={set("date_to")} min={f.date_from || undefined} aria-label="To date" />
          </label>
        </div>

        {active > 0 && (
          <button onClick={() => { setF(EMPTY); setPage(1); }} className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">
            <X className="h-3.5 w-3.5" /> Clear {active} filter{active > 1 ? "s" : ""}
          </button>
        )}
      </div>

      <ErrorBanner message={error} onRetry={reload} />

      {loading && !data ? (
        <div className="rounded-xl border border-line bg-white p-6 shadow-sm"><Spinner label="Loading activity history" /></div>
      ) : data?.items.length === 0 ? (
        <div className="rounded-xl border border-line bg-white shadow-sm">
          <EmptyState icon={Activity} title={active ? "No activity matches these filters" : "No activity yet"}>
            Changes appear here as soon as defects are logged and updated.
          </EmptyState>
        </div>
      ) : (
        <div className={`space-y-4 ${loading ? "opacity-60" : ""}`}>
          {grouped.map((group) => (
            <section key={group.key} className="overflow-hidden rounded-xl border border-line bg-white shadow-sm">
              <div className="flex items-center justify-between border-b border-line bg-canvas/40 px-5 py-3">
                <h2 className="text-sm font-semibold text-ink">{group.label}</h2>
                <span className="text-xs font-medium text-muted tabular-nums">
                  {group.items.length} change{group.items.length === 1 ? "" : "s"}
                </span>
              </div>
              <ul className="divide-y divide-line">
                {group.items.map((h) => {
                  const showDiff = ["STATUS_CHANGED", "PRIORITY_CHANGED", "RETEST_PASSED", "RETEST_ACCEPTED", "RETEST_FAILED"].includes(h.action) && h.old_value && h.new_value;
                  const showNote = h.note && !["CREATED", "DELETED", "RESTORED", "PROJECT_DELETED", "PROJECT_RESTORED"].includes(h.action);
                  const pillText = h.defect
                    ? `${h.defect.defect_code}${h.defect.summary ? ` · ${h.defect.summary}` : ""}`
                    : h.project
                      ? h.project.name
                      : "";

                  const who = h.actor?.full_name || "System";

                  return (
                    <li key={h.id} className="flex flex-col gap-2.5 px-5 py-3.5 hover:bg-canvas/30 lg:flex-row lg:items-start lg:gap-4">
                      <div className="flex items-start gap-3 lg:w-[270px] lg:shrink-0">
                        <div className="flex w-16 shrink-0 items-center gap-2.5 pt-0.5">
                          <time className="w-11 text-xs font-medium tabular-nums text-muted" dateTime={h.created_at}>
                            {fmtClock(h.created_at)}
                          </time>
                          <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor(h.action)}`} aria-hidden />
                        </div>
                        <div className="flex min-w-0 flex-1 items-start gap-2">
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[10px] font-bold text-brand-700" aria-hidden>
                            {initials(who)}
                          </span>
                          <span className="pt-0.5 text-sm font-semibold leading-snug text-ink">{who}</span>
                        </div>
                      </div>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 pt-0.5 text-sm leading-snug text-ink">
                          <span>{describeAction(h)}</span>
                          {showDiff && (
                            <span className="inline-flex flex-wrap items-center gap-1.5 text-xs">
                              <span className="rounded border border-line bg-canvas/70 px-2 py-0.5 text-muted">{h.old_value}</span>
                              <ArrowRight className="h-3.5 w-3.5 text-muted" />
                              <span className="rounded border border-line bg-white px-2 py-0.5 font-semibold text-ink">{h.new_value}</span>
                            </span>
                          )}
                        </div>

                        {showNote && (
                          <p className="rounded-md border border-line/70 bg-canvas/60 px-3 py-1.5 text-xs leading-relaxed text-ink">
                            <span className="mr-1.5 font-semibold text-muted">{noteLabel(h)}:</span>
                            <span className="whitespace-pre-wrap">{h.note}</span>
                          </p>
                        )}
                        {h.action === "PROJECT_DELETED" && h.note && <p className="text-xs text-muted">{h.note}</p>}
                        {h.action === "COMMENT_DELETED" && h.old_value && <p className="text-xs text-muted">Deleted text: <span className="line-through">{h.old_value.slice(0, 160)}</span></p>}
                        {h.action === "FIELD_UPDATED" && h.old_value && <p className="text-xs text-muted">Previous value: <span className="line-through">{h.old_value.slice(0, 160)}</span></p>}
                      </div>

                      {pillText && (
                        <div className="shrink-0 lg:max-w-[250px] lg:pt-0.5">
                          {h.defect && !h.defect.is_deleted ? (
                            <Link
                              to={`/defects/${h.defect.id}`}
                              title={pillText}
                              className="inline-flex max-w-full items-center truncate rounded-md border border-line bg-canvas/70 px-2.5 py-0.5 text-xs font-medium text-ink transition-colors hover:border-brand-600/40 hover:text-brand-600"
                            >
                              <span className="truncate">{pillText}</span>
                            </Link>
                          ) : (
                            <span
                              title={pillText}
                              className={`inline-flex max-w-full items-center truncate rounded-md border border-line bg-canvas/70 px-2.5 py-0.5 text-xs font-medium text-muted ${h.defect?.is_deleted ? "line-through" : ""}`}
                            >
                              <span className="truncate">{pillText}</span>
                            </span>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}

          <div className="overflow-hidden rounded-xl border border-line bg-white shadow-sm">
            <Pagination page={page} pageSize={pageSize} total={data.total} onPage={setPage} onPageSize={(s) => { setPageSize(s); setPage(1); }} />
          </div>
        </div>
      )}
    </>
  );
}
