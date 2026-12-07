import { ChevronRight, FolderKanban, Pencil, Plus, Power, Search, Trash2, UserPlus, X } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Button from "../components/ui/Button";
import { CheckList, Field, inputClass } from "../components/ui/Form";
import Modal, { ConfirmDialog } from "../components/ui/Modal";
import { EmptyState, ErrorBanner, Spinner } from "../components/ui/States";
import { useAppData } from "../context/AppDataContext";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useAsync } from "../hooks/useAsync";
import { projectService, userService } from "../services/dataService";

const initials = (name = "") => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("");

function TeamGroup({ title, members, roleLabel, badgeClass, avatarClass, emptyText }) {
  return (
    <section>
      <div className="mb-2.5 flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">{title}</h3>
        <span className="rounded-full bg-canvas px-2 py-0.5 text-xs font-semibold tabular-nums text-ink">{members.length}</span>
      </div>
      {members.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line px-4 py-4 text-center text-sm text-muted">{emptyText}</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-white">
          {members.map((u) => (
            <li key={u.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-3">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${avatarClass}`}>
                  {initials(u.full_name)}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink">{u.full_name}</p>
                  {u.email && <p className="truncate text-xs text-muted">{u.email}</p>}
                </div>
              </div>
              <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${badgeClass}`}>{roleLabel}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Clean modal listing testers and developers assigned to a project. */
export function TeamDetailsModal({ project, onClose }) {
  return (
    <Modal
      title="Team Details"
      description={project.name}
      onClose={onClose}
      size="md"
      footer={<Button variant="secondary" onClick={onClose}>Close</Button>}
    >
      <div className="space-y-5">
        <TeamGroup
          title="Testers"
          members={project.testers || []}
          roleLabel="Tester"
          avatarClass="bg-brand-50 text-brand-700 ring-1 ring-brand-100"
          badgeClass="bg-brand-50 text-brand-700"
          emptyText="No testers assigned to this project."
        />
        <TeamGroup
          title="Developers"
          members={project.developers || []}
          roleLabel="Developer"
          avatarClass="bg-navy-900 text-white"
          badgeClass="bg-canvas text-ink"
          emptyText="No developers assigned to this project."
        />
      </div>
    </Modal>
  );
}

function ModuleEditor({ modules, onChange }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const name = draft.trim();
    if (name && !modules.some((m) => m.toLowerCase() === name.toLowerCase())) onChange([...modules, name]);
    setDraft("");
  };
  return (
    <div>
      <div className="flex gap-2">
        <input className="input" value={draft} placeholder="e.g. Login, Billing" onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} aria-label="New module name" />
        <Button type="button" variant="secondary" onClick={add} disabled={!draft.trim()}>Add</Button>
      </div>
      {modules.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {modules.map((m) => (
            <li key={m} className="flex items-center gap-1 rounded-full border border-line bg-canvas py-0.5 pl-2.5 pr-1 text-xs">
              {m}
              <button type="button" onClick={() => onChange(modules.filter((x) => x !== m))} className="rounded-full p-0.5 hover:bg-white" aria-label={`Remove ${m}`}><X className="h-3 w-3" /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ProjectForm({ project, onClose, onSaved }) {
  const toast = useToast();
  const { roles } = useAppData();
  const { hasPermission } = useAuth();
  const canManageTeam = hasPermission("team.manage");
  const developerRole = roles.find((r) => r.code === "DEVELOPER");
  const people = useAsync(() => Promise.all([userService.options("TESTER"), userService.options("DEVELOPER")]), []);
  const [form, setForm] = useState({
    name: project?.name || "", code: project?.code || "", description: project?.description || "",
    status: project?.status || "Active",
    modules: (project?.modules || []).filter((m) => m.is_active).map((m) => m.name),
    tester_ids: (project?.testers || []).map((u) => u.id), developer_ids: (project?.developers || []).map((u) => u.id),
  });
  const [addedDevelopers, setAddedDevelopers] = useState([]);
  const [devSearch, setDevSearch] = useState("");
  const [addingDev, setAddingDev] = useState(false);
  const [newDev, setNewDev] = useState({ full_name: "", email: "", password: "" });
  const [devErrors, setDevErrors] = useState({});
  const [devSaving, setDevSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v?.target ? v.target.value : v }));
  const prefixLocked = project && project.defect_count > 0;

  const createDeveloper = async () => {
    const errs = {};
    if (newDev.full_name.trim().length < 2) errs.full_name = "Enter developer name.";
    if (!/^[^@\s]+@[^@\s]+$/.test(newDev.email.trim())) errs.email = "Enter a valid email.";
    if (newDev.password.length < 8) errs.password = "Use at least 8 characters.";
    if (!developerRole) errs.form = "Developer role not loaded yet.";
    setDevErrors(errs);
    if (Object.keys(errs).length) return;
    setDevSaving(true);
    try {
      const created = await userService.create({
        full_name: newDev.full_name.trim(),
        email: newDev.email.trim().toLowerCase(),
        role_id: developerRole.id,
        password: newDev.password,
      });
      const option = { id: created.id, full_name: created.full_name, email: created.email };
      setAddedDevelopers((prev) => [...prev, option]);
      setForm((f) => ({ ...f, developer_ids: f.developer_ids.includes(created.id) ? f.developer_ids : [...f.developer_ids, created.id] }));
      setNewDev({ full_name: "", email: "", password: "" });
      setDevErrors({});
      setAddingDev(false);
      toast.success(`Developer ${created.full_name} added and selected.`);
    } catch (err) {
      setDevErrors({ ...(err.fieldErrors || {}), form: err.message });
    } finally {
      setDevSaving(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (form.name.trim().length < 2) errs.name = "Enter a project name.";
    if (!/^[A-Za-z0-9]{2,10}$/.test(form.code.trim())) errs.code = "Use 2–10 letters or numbers.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    setError(null);
    try {
      const code = form.code.trim().toUpperCase();
      const body = { ...form, code };
      const saved = project ? await projectService.update(project.id, body) : await projectService.create(body);
      toast.success(project ? `${saved.name} saved.` : `Project ${saved.name} created.`);
      onSaved();
    } catch (err) {
      setErrors(err.fieldErrors || {});
      setError(err.message);
      setSaving(false);
    }
  };

  const [testers, fetchedDevelopers] = people.data || [[], []];
  const developers = [
    ...fetchedDevelopers,
    ...addedDevelopers.filter((d) => !fetchedDevelopers.some((f) => f.id === d.id)),
  ].sort((a, b) => a.full_name.localeCompare(b.full_name));
  const filteredDevelopers = devSearch.trim()
    ? developers.filter((d) => `${d.full_name} ${d.email || ""}`.toLowerCase().includes(devSearch.trim().toLowerCase()))
    : developers;

  return (
    <Modal title={project ? `Edit ${project.name}` : "Add project"} onClose={onClose} size="lg"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button form="project-form" type="submit" loading={saving}>{project ? "Save changes" : "Add project"}</Button></>}>
      <form id="project-form" onSubmit={submit} className="space-y-4" noValidate>
        <ErrorBanner message={error} />
        <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
          <Field label="Project name" required error={errors.name} htmlFor="p-name">
            <input id="p-name" className={inputClass(errors.name)} value={form.name} onChange={set("name")} maxLength={150} />
          </Field>
          <Field label="Defect ID prefix" required error={errors.code} htmlFor="p-code"
            hint={prefixLocked ? "Locked: defects already use it." : `IDs look like ${(form.code || "ABC").toUpperCase()}-DEF-001`}>
            <input id="p-code" className={`${inputClass(errors.code)} uppercase`} value={form.code} onChange={set("code")} maxLength={10} disabled={prefixLocked} />
          </Field>
        </div>
        <Field label="Description" htmlFor="p-desc">
          <textarea id="p-desc" rows={2} className="input" value={form.description} onChange={set("description")} maxLength={2000} />
        </Field>
        <Field label="Suggested modules" hint="Optional. Testers type the module on each defect; these names are offered as suggestions.">
          <ModuleEditor modules={form.modules} onChange={set("modules")} />
        </Field>
        {people.loading ? <Spinner label="Loading team" /> : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`Assigned testers (${form.tester_ids.length})`}>
              <CheckList options={testers} value={form.tester_ids} onChange={set("tester_ids")} empty="No testers yet. Add them on the Team Members page." />
            </Field>
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="label mb-0">Assigned developers ({form.developer_ids.length})</label>
                {canManageTeam && developerRole && (
                  <button
                    type="button"
                    onClick={() => { setAddingDev((v) => !v); setDevErrors({}); }}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium text-brand-600 hover:bg-brand-50"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    {addingDev ? "Close" : "Add Developer"}
                  </button>
                )}
              </div>
              {addingDev && (
                <div className="mb-2.5 space-y-2.5 rounded-lg border border-brand-200 bg-brand-50/40 p-3">
                  <p className="text-xs font-semibold text-ink">New Developer Account</p>
                  {devErrors.form && <p className="text-xs text-danger-600">{devErrors.form}</p>}
                  <Field label="Full name" required error={devErrors.full_name} htmlFor="new-dev-name">
                    <input id="new-dev-name" className={inputClass(devErrors.full_name)} placeholder="e.g. Karthik R"
                      value={newDev.full_name} onChange={(e) => setNewDev((d) => ({ ...d, full_name: e.target.value }))} />
                  </Field>
                  <Field label="Email" required error={devErrors.email} htmlFor="new-dev-email">
                    <input id="new-dev-email" type="email" className={inputClass(devErrors.email)} placeholder="e.g. karthik@company.com"
                      value={newDev.email} onChange={(e) => setNewDev((d) => ({ ...d, email: e.target.value }))} />
                  </Field>
                  <Field label="Password" required error={devErrors.password} htmlFor="new-dev-pw" hint="Min 8 characters.">
                    <input id="new-dev-pw" type="text" autoComplete="new-password" className={inputClass(devErrors.password)} placeholder="Developer@123"
                      value={newDev.password} onChange={(e) => setNewDev((d) => ({ ...d, password: e.target.value }))} />
                  </Field>
                  <div className="flex justify-end gap-2 pt-1">
                    <Button type="button" variant="secondary" size="sm" onClick={() => { setAddingDev(false); setDevErrors({}); }}>Cancel</Button>
                    <Button type="button" size="sm" loading={devSaving} onClick={createDeveloper}>Create &amp; Select</Button>
                  </div>
                </div>
              )}
              {developers.length > 4 && (
                <div className="relative mb-2">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
                  <input
                    className="input py-1 pl-8 text-xs"
                    placeholder="Filter developers..."
                    value={devSearch}
                    onChange={(e) => setDevSearch(e.target.value)}
                    aria-label="Filter developers"
                  />
                </div>
              )}
              <CheckList
                options={filteredDevelopers}
                value={form.developer_ids}
                onChange={set("developer_ids")}
                empty={devSearch ? "No matching developers." : "No developers yet. Click + Add Developer above."}
              />
              <p className="mt-1 text-xs text-muted">Only selected developers can view this project and work on its defects.</p>
            </div>
          </div>
        )}
        <Field label="Status" htmlFor="p-status">
          <select id="p-status" className="input sm:w-48" value={form.status} onChange={set("status")}>
            <option>Active</option><option>Inactive</option>
          </select>
        </Field>
      </form>
    </Modal>
  );
}

export default function ProjectsPage() {
  const { hasPermission } = useAuth();
  const { refresh: refreshAppData } = useAppData();
  const toast = useToast();
  const canManage = hasPermission("projects.manage");
  const canDelete = hasPermission("records.delete");
  const navigate = useNavigate();
  const { data, loading, error, reload } = useAsync(() => projectService.list(), []);
  const [editing, setEditing] = useState(null);
  const [confirm, setConfirm] = useState(null);

  const saved = () => { setEditing(null); reload(); refreshAppData(); };
  const toggleActive = (p) => projectService.update(p.id, {
    name: p.name, code: p.code, description: p.description, status: p.status === "Active" ? "Inactive" : "Active",
    modules: p.modules.filter((m) => m.is_active).map((m) => m.name), tester_ids: p.testers.map((u) => u.id), developer_ids: p.developers.map((u) => u.id),
  });

  return (
    <>
      <h1 className="sr-only">Projects</h1>
      {canManage && (
        <div className="mb-5 flex justify-end">
          <Button icon={Plus} onClick={() => setEditing("new")}>Add project</Button>
        </div>
      )}
      <ErrorBanner message={error} onRetry={reload} />
      {loading ? <Spinner /> : data?.length === 0 ? (
        <div className="card">
          <EmptyState icon={FolderKanban} title="No projects yet"
            action={canManage && <Button icon={Plus} onClick={() => setEditing("new")}>Add project</Button>}>
            {canManage ? "Add a project to start logging defects against it." : "You haven't been added to a project yet. Ask your test lead."}
          </EmptyState>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {data?.map((p) => (
            <article key={p.id} className={`card flex flex-col justify-between p-6 transition-all hover:border-brand-600/40 hover:shadow-sm ${p.status === "Inactive" ? "opacity-70" : ""}`}>
              <div>
                <div className="flex items-start justify-between gap-3">
                  <Link to={`/projects/${p.id}`} className="group flex min-w-0 items-center gap-2.5">
                    <h2 className="truncate text-base font-semibold text-ink group-hover:text-brand-600">{p.name}</h2>
                  </Link>
                  <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${p.status === "Active" ? "bg-success-50 text-success-600" : "bg-canvas text-muted"}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${p.status === "Active" ? "bg-success-600" : "bg-muted"}`} />
                    {p.status}
                  </span>
                </div>
                <div className="mt-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted">Project Description</p>
                  <p className={`mt-1.5 text-sm leading-relaxed ${p.description ? "text-ink/80" : "italic text-muted/70"}`}>
                    {p.description || "No description provided."}
                  </p>
                </div>
              </div>
              <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
                <Button onClick={() => navigate(`/projects/${p.id}`)}>Open Workspace<ChevronRight className="h-4 w-4" /></Button>
                {(canManage || canDelete) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {canManage && <Button variant="secondary" icon={Pencil} onClick={() => setEditing(p)}>Edit</Button>}
                    {canManage && <Button variant="secondary" icon={Power} onClick={() => setConfirm({ type: "toggle", p })}>{p.status === "Active" ? "Deactivate" : "Activate"}</Button>}
                    {canDelete && <Button variant="ghost" icon={Trash2} className="text-danger-600" onClick={() => setConfirm({ type: "delete", p })}>Delete</Button>}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {editing && <ProjectForm project={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={saved} />}
      {confirm?.type === "delete" && (
        <ConfirmDialog title={`Delete ${confirm.p.name}?`} variant="danger" confirmLabel="Delete project"
          message={`${confirm.p.defect_count ? `Its ${confirm.p.defect_count} defect(s) are hidden with it. ` : ""}The project is kept in the database and can be restored from Settings → Deleted records. Who deleted it and when is recorded in Activity History.`}
          onClose={() => setConfirm(null)}
          onConfirm={async () => { await projectService.remove(confirm.p.id); toast.success(`${confirm.p.name} deleted.`); saved(); }} />
      )}
      {confirm?.type === "toggle" && (
        <ConfirmDialog title={`${confirm.p.status === "Active" ? "Deactivate" : "Activate"} ${confirm.p.name}?`}
          confirmLabel={confirm.p.status === "Active" ? "Deactivate" : "Activate"}
          message={confirm.p.status === "Active" ? "No new defects can be logged against it. Existing defects and history stay available." : "Testers can log defects against it again."}
          onClose={() => setConfirm(null)}
          onConfirm={async () => { await toggleActive(confirm.p); toast.success(`${confirm.p.name} updated.`); saved(); }} />
      )}
    </>
  );
}
