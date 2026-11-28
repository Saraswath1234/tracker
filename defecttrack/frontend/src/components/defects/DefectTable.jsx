import { Link } from "react-router-dom";
import { PriorityBadge, StatusBadge } from "../ui/Badge";
import { SortHeader, TableShell, Th, rowClass, theadClass } from "../ui/Table";
import { fmtDate } from "../../utils/format";

/** The defect list table, shared by Defect Management and the project page. */
export default function DefectTable({ items, sort, order, onSort, loading, showProject = true }) {
  const sp = { sort, order, onSort };
  return (
    <TableShell>
      <thead className={theadClass}>
        <tr>
          <SortHeader label="Defect ID" field="defect_code" {...sp} />
          {showProject && <SortHeader label="Project" field="project" {...sp} />}
          <SortHeader label="Module" field="module" {...sp} />
          <SortHeader label="Summary" field="summary" {...sp} className="min-w-[180px]" />
          <SortHeader label="Priority" field="priority" {...sp} />
          <SortHeader label="Status" field="status" {...sp} />
          <SortHeader label="Developer" field="developer" {...sp} />
          <SortHeader label="Tester" field="tester" {...sp} />
          <SortHeader label="Created" field="created_at" {...sp} />
          <SortHeader label="Updated" field="updated_at" {...sp} />
          <Th>Details</Th>
        </tr>
      </thead>
      <tbody className={loading ? "opacity-60" : ""}>
        {items.map((d) => (
          <tr key={d.id} className={rowClass}>
            <td className="whitespace-nowrap px-4 py-3 font-medium text-ink">{d.defect_code}</td>
            {showProject && <td className="px-4 py-3">{d.project.name}</td>}
            <td className="px-4 py-3 text-muted">{d.module_name || "—"}</td>
            <td className="px-4 py-3"><span className="line-clamp-2">{d.summary}</span></td>
            <td className="px-4 py-3"><PriorityBadge name={d.priority.name} /></td>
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
