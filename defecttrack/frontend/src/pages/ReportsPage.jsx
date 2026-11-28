import { FileUp } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PriorityBadge } from "../components/ui/Badge";
import Button from "../components/ui/Button";
import PageHeader from "../components/ui/PageHeader";
import { ErrorBanner, Spinner } from "../components/ui/States";
import { Th, rowClass, theadClass } from "../components/ui/Table";
import { useAppData } from "../context/AppDataContext";
import { useToast } from "../context/ToastContext";
import { useAsync } from "../hooks/useAsync";
import { downloadFile } from "../services/api";
import { analyticsService } from "../services/dataService";
import { fmtDate, qs } from "../utils/format";

function Table({ title, columns, rows, empty = "No data for these filters." }) {
  return (
    <section className="card overflow-hidden">
      <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">{title}</h2>
      {rows.length === 0 ? <p className="px-4 py-6 text-sm text-muted">{empty}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className={theadClass}><tr>{columns.map((c) => <Th key={c.label} className={c.num ? "text-right" : ""}>{c.label}</Th>)}</tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className={rowClass}>
                  {columns.map((c) => <td key={c.label} className={`px-4 py-2.5 ${c.num ? "text-right tabular-nums" : ""}`}>{c.render ? c.render(r) : r[c.key]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const n = (key, label) => ({ key, label, num: true });

export default function ReportsPage() {
  const { projects, projectId, priorities } = useAppData();
  const toast = useToast();
  const [filters, setFilters] = useState({ project_id: projectId === "all" ? "" : projectId, date_from: "", date_to: "" });
  const [exporting, setExporting] = useState(false);
  const { data, loading, error, reload } = useAsync(() => analyticsService.report(filters), [JSON.stringify(filters)]);
  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));

  const exportXlsx = async () => {
    setExporting(true);
    try { await downloadFile(`/api/reports/export${qs(filters)}`, "defect-report.xlsx"); toast.success("Report downloaded."); }
    catch (e) { toast.error(e.message); }
    setExporting(false);
  };

  return (
    <>
      <PageHeader title="Reports" description="Live counts from the database. Export includes every table below plus the full defect list."
        actions={<Button icon={FileUp} loading={exporting} onClick={exportXlsx}>Export to Excel</Button>} />
      <div className="card mb-6 grid gap-3 p-4 sm:grid-cols-3">
        <label className="text-sm"><span className="label">Project</span>
          <select className="input" value={filters.project_id} onChange={set("project_id")}>
            <option value="">All projects</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="text-sm"><span className="label">From date</span><input type="date" className="input" value={filters.date_from} onChange={set("date_from")} max={filters.date_to || undefined} /></label>
        <label className="text-sm"><span className="label">To date</span><input type="date" className="input" value={filters.date_to} onChange={set("date_to")} min={filters.date_from || undefined} /></label>
      </div>
      <ErrorBanner message={error} onRetry={reload} />
      {loading && !data ? <Spinner label="Building report" /> : data && (
        <div className={`space-y-6 ${loading ? "opacity-60" : ""}`}>
          <div className="grid gap-6 lg:grid-cols-2">
            <Table title="Project-wise" rows={data.by_project} columns={[{ key: "name", label: "Project" }, n("total", "Total"), n("open", "Open"), n("closed", "Closed")]} />
            <Table title="Developer-wise" rows={data.by_developer} columns={[{ key: "name", label: "Developer" }, n("total", "Total"), n("open", "Open"), n("ready_for_retest", "Ready for retest"), n("closed", "Closed"), n("times_reopened", "Times reopened")]} />
            <Table title="Tester-wise" rows={data.by_tester} columns={[{ key: "name", label: "Tester" }, n("logged", "Logged"), n("assigned", "Assigned"), n("retests_passed", "Retests passed"), n("retests_failed", "Retests failed")]} />
            <section className="card p-5">
              <h2 className="mb-4 text-sm font-semibold">Open defects by age</h2>
              <div className="h-64">
                <ResponsiveContainer>
                  <BarChart data={data.aging} barGap={4} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="rgb(var(--color-line))" />
                    <XAxis dataKey="bucket" tick={{ fontSize: 11, fill: "rgb(var(--color-muted))" }} tickLine={false} axisLine={false} interval={0} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "rgb(var(--color-muted))" }} tickLine={false} axisLine={false} />
                    <Tooltip
                      cursor={{ fill: "rgb(var(--color-canvas))" }}
                      contentStyle={{ borderRadius: 8, border: "1px solid rgb(var(--color-line))", backgroundColor: "rgb(var(--color-surface))", color: "rgb(var(--color-ink))", fontSize: 12 }}
                    />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                    {priorities.map((p) => <Bar isAnimationActive={false} key={p.name} dataKey={p.name} fill={p.color} maxBarSize={24} radius={[4, 4, 0, 0]} />)}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          <Table title="Oldest open defects" rows={data.oldest_open} empty="No open defects." columns={[
            { label: "Defect ID", render: (r) => <Link to={`/defects/${r.id}`} className="font-medium text-brand-600 hover:underline">{r.defect_code}</Link> },
            { label: "Summary", render: (r) => <span className="line-clamp-1">{r.summary}</span> },
            { label: "Priority", render: (r) => <PriorityBadge name={r.priority.name} /> },
            { label: "Status", render: (r) => r.status.name },
            { label: "Created", render: (r) => fmtDate(r.created_at) },
            { label: "Age (days)", num: true, render: (r) => <span className={r.sla_breached ? "font-semibold text-danger-600" : ""}>{r.age_days}</span> },
          ]} />
          <Table title="Pending retest" rows={data.pending_retest} empty="Nothing waiting for retest." columns={[
            { label: "Defect ID", render: (r) => <Link to={`/defects/${r.id}`} className="font-medium text-brand-600 hover:underline">{r.defect_code}</Link> },
            { label: "Summary", render: (r) => <span className="line-clamp-1">{r.summary}</span> },
            { label: "Priority", render: (r) => <PriorityBadge name={r.priority.name} /> },
            { label: "Developer", render: (r) => r.developer_name || "—" },
            { label: "Fixed", render: (r) => fmtDate(r.fixed_at) },
            n("previous_failures", "Previous failures"),
          ]} />
        </div>
      )}
    </>
  );
}
