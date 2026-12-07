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
          <SortHeader label="Module" field="module" {...sp} />
          <SortHeader label="Summary" field="summary" {...sp} className="min-w-[180px]" />
          <SortHeader label="Priority" field="priority" {...sp} />
          <SortHeader label="Severity" field="severity" {...sp} />
          <SortHeader label="Status" field="status" {...sp} />
          <SortHeader label="Developer" field="developer" {...sp} />
          <SortHeader label="Tester" field="tester" {...sp} />
          <SortHeader label="Created" field="created_at" {...sp} />
          <SortHeader label="Updated" field="updated_at" {...sp} />
          <Th>Details</Th>
        </tr>
      </thead>
      <tbody className={loading ? "opacity-60" : ""}>
        {displayItems.map((d, idx) => (
          <tr key={d.id} className={rowClass}>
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
            <td className="whitespace-nowrap px-4 py-3 font-medium text-ink">
              {d.defect_code}
              {d.is_new && (
                <span className="ml-1.5 inline-flex items-center rounded-full bg-brand-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                  New
                </span>
              )}
            </td>
            {showProject && <td className="px-4 py-3">{d.project.name}</td>}
            {moduleSpans[idx] > 0 && (
              <td
                rowSpan={moduleSpans[idx]}
                className={`px-4 py-3 align-middle ${
                  moduleSpans[idx] > 1
                    ? "border-x border-line bg-surface-alt/40 font-medium text-ink"
                    : "text-muted"
                }`}
              >
                {d.module_name || "—"}
              </td>
            )}
            <td className="px-4 py-3"><span className="line-clamp-2">{d.summary}</span></td>
            <td className="px-4 py-3"><PriorityBadge name={d.priority.name} /></td>
            <td className="px-4 py-3">{d.severity ? <SeverityBadge name={d.severity} /> : <span className="text-muted">—</span>}</td>
            <td className="px-4 py-3"><StatusBadge name={d.status.name} /></td>
            <td className="whitespace-nowrap px-4 py-3">{d.developer_name || <span className="text-muted">Not set</span>}</td>
            <td className="whitespace-nowrap px-4 py-3">{d.tester_name || <span className="text-muted">—</span>}</td>
            <td className="whitespace-nowrap px-4 py-3 text-muted">{fmtDate(d.created_at)}</td>
            <td className="whitespace-nowrap px-4 py-3 text-muted">{fmtDate(d.updated_at)}</td>
            <td className="whitespace-nowrap px-4 py-3">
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
