import { Bug, Pencil, Plus, Search, Users } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import DefectTable, { DELETE_DEFECT_MESSAGE } from "../components/defects/DefectTable";
import Button from "../components/ui/Button";
import { ConfirmDialog } from "../components/ui/Modal";
import { BackButton } from "../components/ui/PageHeader";
import { EmptyState, ErrorBanner, Spinner } from "../components/ui/States";
import { Pagination } from "../components/ui/Table";
import { useAppData } from "../context/AppDataContext";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useAsync, useDebounce } from "../hooks/useAsync";
import { defectService, projectService } from "../services/dataService";
import { ProjectForm, TeamDetailsModal } from "./ProjectsPage";

export default function ProjectDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const { statuses, refresh: refreshAppData } = useAppData();
  const project = useAsync(() => projectService.get(id), [id]);
  const [q, setQ] = useState({ search: "", status_id: "", sort: "updated_at", order: "desc", page: 1, page_size: 20 });
  const search = useDebounce(q.search);
  const params = { ...q, search, project_id: id };
  const defects = useAsync(() => defectService.list(params), [JSON.stringify(params)]);
  const [editing, setEditing] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const [deleting, setDeleting] = useState(null);

  if (project.loading && !project.data) return <Spinner label="Loading project" />;
  if (project.error) return <><BackButton fallback="/projects" /><ErrorBanner message={project.error} /></>;

  const p = project.data;
  const active = p.status === "Active";
  const canCreate = hasPermission("defects.create") && active;
  const addDefect = () => navigate(`/projects/${p.id}/defects/new`);
  const set = (k) => (e) => setQ((x) => ({ ...x, [k]: e.target.value, page: 1 }));
  const onSort = (field) => setQ((x) => ({ ...x, sort: field, order: x.sort === field && x.order === "asc" ? "desc" : "asc" }));

  return (
    <>
      <BackButton fallback="/projects" />
      <header className="card mb-6 flex flex-col gap-4 p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${active ? "bg-success-50 text-success-600" : "bg-canvas text-muted"}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-success-600" : "bg-muted"}`} />
              {p.status}
            </span>
          </div>
          <h1 className="mt-2.5 text-xl font-semibold text-ink">{p.name}</h1>
          <div className="mt-4 max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">Project Description</p>
            <p className={`mt-1.5 text-sm leading-relaxed ${p.description ? "text-ink/80" : "italic text-muted/70"}`}>
              {p.description || "No description provided."}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button variant="secondary" icon={Users} onClick={() => setTeamOpen(true)}>View team details</Button>
          {hasPermission("projects.manage") && <Button variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>Edit project</Button>}
          {canCreate && <Button icon={Plus} onClick={addDefect}>Add New Defect</Button>}
        </div>
      </header>

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center">
          <h2 className="text-sm font-semibold sm:mr-auto">Defects in {p.name}</h2>
          <div className="relative sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input className="input py-1.5 pl-9" placeholder="Search ID or summary" value={q.search} onChange={set("search")} aria-label="Search this project's defects" />
          </div>
          <select className="input py-1.5 sm:w-48" value={q.status_id} onChange={set("status_id")} aria-label="Status">
            <option value="">All status</option>
            {statuses.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <ErrorBanner message={defects.error} onRetry={defects.reload} />
        {defects.loading && !defects.data ? <Spinner label="Loading defects" /> : defects.data?.items.length === 0 ? (
          <EmptyState icon={Bug} title={q.search || q.status_id ? "No defects match" : `No defects in ${p.name} yet`}
            action={!q.search && !q.status_id && canCreate && <Button icon={Plus} onClick={addDefect}>Add New Defect</Button>}>
            {q.search || q.status_id ? "Try a different search or status." : "Click Add New Defect to log the first defect in this project."}
          </EmptyState>
        ) : (
          <>
            <DefectTable items={defects.data.items} sort={q.sort} order={q.order} onSort={onSort} loading={defects.loading} showProject={false}
              canEdit={hasPermission("defects.create") || hasPermission("defects.edit_all")} canDelete={hasPermission("records.delete")} onDelete={setDeleting} />
            <Pagination page={q.page} pageSize={q.page_size} total={defects.data.total}
              onPage={(n) => setQ((x) => ({ ...x, page: n }))} onPageSize={(n) => setQ((x) => ({ ...x, page_size: n, page: 1 }))} />
          </>
        )}
      </section>

      {teamOpen && <TeamDetailsModal project={p} onClose={() => setTeamOpen(false)} />}
      {editing && <ProjectForm project={p} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); project.reload(); refreshAppData(); }} />}
      {deleting && (
        <ConfirmDialog title={`Delete ${deleting.defect_code}?`} variant="danger" confirmLabel="Delete defect" message={DELETE_DEFECT_MESSAGE}
          onClose={() => setDeleting(null)}
          onConfirm={async () => { await defectService.remove(deleting.id); toast.success(`${deleting.defect_code} deleted.`); defects.reload(); project.reload(); }} />
      )}
    </>
  );
}
