import { Link } from "react-router-dom";
import { PriorityBadge, SeverityBadge, StatusBadge } from "../ui/Badge";
import { SortHeader, TableShell, Th, rowClass, theadClass } from "../ui/Table";
import { fmtDate } from "../../utils/format";

/** The defect list table, shared by Defect Management and the project page. */
export default function DefectTable({
  items, sort, order, onSort, loading, showProject = true,
  selectedIds, onToggle, onToggleAll,
}) {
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

  // Merge consecutive rows that share the same non-empty Module into a common spanned cell.
  const moduleSpans = displayItems.map((d, idx) => {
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
          <SortHeader label="Defect ID" field="defect_code" {...sp} />
          {showProject && <SortHeader label="Project" field="project" {...sp} />}
          <SortHeader label="Module" field="module" {...sp} className="min-w-[155px]" />
          <SortHeader label="Summary" field="summary" {...sp} className="min-w-[230px]" />
          <SortHeader label="Priority" field="priority" {...sp} />
          <SortHeader label="Severity" field="severity" {...sp} />
          <SortHeader label="Status" field="status" {...sp} />
          <SortHeader label="Developer" field="developer" {...sp} />
          <SortHeader label="Tester" field="tester" {...sp} />
          <SortHeader label="Created" field="created_at" {...sp} />
          <SortHeader label="Updated" field="updated_at" {...sp} />
          <Th className="sticky right-0 z-30 border-l border-line bg-canvas text-center">Details</Th>
        </tr>
      </thead>
      <tbody className={loading ? "opacity-60" : ""}>
        {displayItems.map((d, idx) => (
          <tr
            key={d.id}
            className={`${rowClass} ${idx > 0 && moduleSpans[idx] > 0 ? "border-t-2 border-t-line" : ""}`}
          >
            {selectable && (
              <td className="px-4 py-3">
                <input
                  type="checkbox"
                  checked={selectedIds.includes(d.id)}
                  onChange={() => onToggle(d.id)}
                  aria-label={`Select ${d.defect_code}`}
                  className="h-4 w-4 rounded border-line accent-brand-600"
                />
              </td>
            )}
            <td className="whitespace-nowrap px-4 py-3 font-semibold text-ink">
              {d.defect_code}
              {d.is_new && (
                <span className="ml-1.5 inline-flex items-center rounded-full bg-brand-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                  New
                </span>
              )}
            </td>
            {showProject && <td className="px-4 py-3 text-ink">{d.project.name}</td>}
            {moduleSpans[idx] > 0 && (
              <td
                rowSpan={moduleSpans[idx]}
                className={`min-w-[155px] max-w-[210px] px-4 py-3 align-middle ${
                  moduleSpans[idx] > 1
                    ? "border-x border-line border-l-2 border-l-brand-500 bg-brand-500/[0.04] font-medium text-ink"
                    : "text-ink/80"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="leading-snug">{d.module_name || "—"}</span>
                  {moduleSpans[idx] > 1 && (
                    <span className="shrink-0 rounded-full bg-brand-500/15 px-2 py-0.5 text-[11px] font-semibold text-brand-600">
                      {moduleSpans[idx]}
                    </span>
                  )}
                </div>
              </td>
            )}
            <td className="min-w-[230px] max-w-[340px] px-4 py-3 text-ink">
              <span className="line-clamp-2 leading-snug">{d.summary}</span>
            </td>
            <td className="px-4 py-3"><PriorityBadge name={d.priority.name} /></td>
            <td className="px-4 py-3">{d.severity ? <SeverityBadge name={d.severity} /> : <span className="text-muted">—</span>}</td>
            <td className="px-4 py-3"><StatusBadge name={d.status.name} /></td>
            <td className="whitespace-nowrap px-4 py-3 text-ink/90">{d.developer_name || <span className="text-muted">Not set</span>}</td>
            <td className="whitespace-nowrap px-4 py-3 text-ink/90">{d.tester_name || <span className="text-muted">—</span>}</td>
            <td className="whitespace-nowrap px-4 py-3 text-muted">{fmtDate(d.created_at)}</td>
            <td className="whitespace-nowrap px-4 py-3 text-muted">{fmtDate(d.updated_at)}</td>
            <td className="sticky right-0 z-10 whitespace-nowrap border-l border-line bg-surface px-4 py-3 text-center">
              <Link
                to={`/defects/${d.id}`}
                className="inline-flex items-center rounded-md border border-brand-500/30 bg-brand-500/10 px-2.5 py-1 text-xs font-semibold text-brand-600 transition-colors hover:bg-brand-600 hover:text-white"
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
