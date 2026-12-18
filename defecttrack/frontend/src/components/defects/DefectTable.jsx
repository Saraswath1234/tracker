import { useState } from "react";
import { Link } from "react-router-dom";
import { useToast } from "../../context/ToastContext";
import { defectService } from "../../services/dataService";
import { PriorityBadge, SeverityBadge, StatusBadge } from "../ui/Badge";
import { SortHeader, TableShell, Th, rowClass, theadClass } from "../ui/Table";
import { fmtDate } from "../../utils/format";

export const RCA_OPTIONS = ["Known Issue", "Data Issue", "Code", "Requirement Issue", "Environment Issue"];

/** The defect list table, shared by Defect Management and the project page. */
export default function DefectTable({
  items, sort, order, onSort, loading, showProject = true,
  selectedIds, onToggle, onToggleAll, onUpdated,
}) {
  const toast = useToast();
  const [savingRcaId, setSavingRcaId] = useState(null);
  const handleRcaChange = async (d, value) => {
    setSavingRcaId(d.id);
    try {
      await defectService.update(d.id, { rca: value || null });
      toast.success(value ? `${d.defect_code} RCA set to ${value}.` : `${d.defect_code} RCA cleared.`);
      onUpdated?.();
      window.dispatchEvent(new Event("defecttrack:changed"));
    } catch (err) {
      toast.error(err.message || "Failed to update RCA.");
    } finally {
      setSavingRcaId(null);
    }
  };
  const sp = { sort, order, onSort };
  const selectable = Array.isArray(selectedIds) && onToggle && onToggleAll;
  const allSelected = selectable && items.length > 0 && items.every((d) => selectedIds.includes(d.id));

  // When on default order or Module sort, group same-module defects together (preserving first-seen order)
  // so all defects of a module share one common Module cell.
  const displayItems = (() => {
    if (sort && sort !== "updated_at" && sort !== "module") return items;
    const groups = new Map();
    for (const d of items) {
      const key = (d.module_name || "").trim().toLowerCase() || `__empty_${d.id}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(d);
    }
    return Array.from(groups.values()).flat();
  })();

  // Merge consecutive rows that share the same non-empty Module only on default/Module view;
  // when sorting by Defect ID (or other columns), keep every defect row separate.
  const groupByModule = !sort || sort === "updated_at" || sort === "module";
  const moduleSpans = displayItems.map((d, idx) => {
    if (!groupByModule) return 1;
    const mod = (d.module_name || "").trim().toLowerCase();
    if (!mod) return 1;
    if (idx > 0 && (displayItems[idx - 1].module_name || "").trim().toLowerCase() === mod) return 0;
    let count = 1;
    while (idx + count < displayItems.length && (displayItems[idx + count].module_name || "").trim().toLowerCase() === mod) {
      count += 1;
    }
    return count;
  });

  return (
    <TableShell>
      <thead className={theadClass}>
        <tr>
          {selectable && (
            <Th className="w-10">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={onToggleAll}
                aria-label="Select all defects"
                className="h-4 w-4 rounded border-line accent-brand-600"
              />
            </Th>
          )}
          <SortHeader label="Defect ID" field="defect_code" {...sp} className="min-w-[130px] px-5" />
          {showProject && <SortHeader label="Project" field="project" {...sp} className="min-w-[150px] px-5" />}
          <SortHeader label="Module" field="module" {...sp} className="min-w-[220px] px-5 text-center" />
          <SortHeader label="Summary" field="summary" {...sp} className="min-w-[380px] px-5" />
          <SortHeader label="Priority" field="priority" {...sp} className="min-w-[110px] px-4" />
          <SortHeader label="Severity" field="severity" {...sp} className="min-w-[110px] px-4" />
          <SortHeader label="Status" field="status" {...sp} className="min-w-[140px] px-4" />
          <Th className="min-w-[130px] px-4">Testing Phase</Th>
          <Th className="min-w-[170px] px-4">RCA (Root Cause)</Th>
          <SortHeader label="Developer" field="developer" {...sp} className="min-w-[160px] px-5" />
          <SortHeader label="Tester" field="tester" {...sp} className="min-w-[200px] px-5" />
          <SortHeader label="Created" field="created_at" {...sp} className="min-w-[125px] px-4" />
          <SortHeader label="Updated" field="updated_at" {...sp} className="min-w-[125px] px-4" />
          <Th className="px-5">Details</Th>
        </tr>
      </thead>
      <tbody className={loading ? "opacity-60" : ""}>
        {displayItems.map((d, idx) => (
          <tr key={d.id} className={`${rowClass} ${d.is_new ? "bg-brand-50/35" : ""}`}>
            {selectable && (
              <td className="border-b border-line px-4 py-3">
                <input
                  type="checkbox"
                  checked={selectedIds.includes(d.id)}
                  onChange={() => onToggle(d.id)}
                  aria-label={`Select ${d.defect_code}`}
                  className="h-4 w-4 rounded border-line accent-brand-600"
                />
              </td>
            )}
            <td className="whitespace-nowrap border-b border-line px-5 py-3.5 font-semibold text-ink">
              <span className="inline-flex items-center gap-1.5">
                {d.is_new && <span className="h-2 w-2 shrink-0 rounded-full bg-brand-600" title="Not opened yet" aria-hidden="true" />}
                <span>{d.defect_code}</span>
                {d.source === "CLIENT" && (
                  <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700">
                    Client
                  </span>
                )}
                {d.is_new && (
                  <span title="Not opened yet" className="inline-flex items-center rounded-full bg-brand-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                    New
                  </span>
                )}
              </span>
            </td>
            {showProject && <td className="whitespace-nowrap border-b border-line px-5 py-3.5 text-ink">{d.project.name}</td>}
            {moduleSpans[idx] > 0 && (
              <td
                rowSpan={moduleSpans[idx]}
                className={`whitespace-nowrap border-b border-line px-5 py-3.5 align-middle font-medium text-ink ${
                  moduleSpans[idx] > 1 ? "bg-canvas/70" : ""
                }`}
              >
                <div className="flex items-center justify-center gap-2">
                  <span>{d.module_name || "—"}</span>
                  {moduleSpans[idx] > 1 && (
                    <span className="shrink-0 rounded-full bg-brand-500/15 px-2 py-0.5 text-[11px] font-semibold text-brand-600">
                      {moduleSpans[idx]}
                    </span>
                  )}
                </div>
              </td>
            )}
            <td className="min-w-[380px] max-w-[480px] border-b border-line px-5 py-3.5 text-ink">
              <span className="block truncate" title={d.summary}>{d.summary}</span>
            </td>
            <td className="whitespace-nowrap border-b border-line px-4 py-3.5"><PriorityBadge name={d.priority.name} /></td>
            <td className="whitespace-nowrap border-b border-line px-4 py-3.5">{d.severity ? <SeverityBadge name={d.severity} /> : <span className="text-muted">—</span>}</td>
            <td className="whitespace-nowrap border-b border-line px-4 py-3.5"><StatusBadge name={d.status.name} /></td>
            <td className="whitespace-nowrap border-b border-line px-4 py-3.5 text-xs font-medium text-ink">
              {d.testing_phase ? (
                <span className="inline-flex items-center rounded-full border border-line bg-canvas px-2.5 py-0.5 text-xs font-medium text-ink">
                  {d.testing_phase}
                </span>
              ) : (
                <span className="text-muted">—</span>
              )}
            </td>
            <td className="whitespace-nowrap border-b border-line px-4 py-3.5 text-xs">
              <select
                aria-label={`RCA for ${d.defect_code}`}
                className="w-full min-w-[150px] rounded-md border border-line bg-white px-2.5 py-1.5 text-xs font-medium text-ink focus:border-brand-500 focus:outline-none"
                value={d.rca || ""}
                disabled={savingRcaId === d.id}
                onChange={(e) => handleRcaChange(d, e.target.value)}
              >
                <option value="">Select RCA…</option>
                {RCA_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            </td>
            <td className="whitespace-nowrap border-b border-line px-5 py-3.5 text-ink/90">{d.developer_name || <span className="text-muted">Not set</span>}</td>
            <td className="whitespace-nowrap border-b border-line px-5 py-3.5 text-ink/90">{d.tester_name || <span className="text-muted">—</span>}</td>
            <td className="whitespace-nowrap border-b border-line px-4 py-3.5 text-muted">{fmtDate(d.created_at)}</td>
            <td className="whitespace-nowrap border-b border-line px-4 py-3.5 text-muted">{fmtDate(d.updated_at)}</td>
            <td className="whitespace-nowrap border-b border-line px-5 py-3.5">
              <Link
                to={`/defects/${d.id}`}
                className="text-sm font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700"
              >
                View
              </Link>
            </td>
          </tr>
        ))}
      </tbody>
    </TableShell>
  );
}

export const DELETE_DEFECT_MESSAGE =
  "The defect is hidden from lists, the dashboard and reports. Who deleted it and when is recorded in Activity History, and an admin can restore it from Settings → Deleted records.";
