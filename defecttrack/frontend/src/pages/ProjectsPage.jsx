import { ChevronRight, FolderKanban, Pencil, Plus, Power, Trash2, X } from "lucide-react";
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
  const people = useAsync(() => Promise.all([userService.options("TESTER"), userService.options("DEVELOPER")]), []);
  const existingDev = project?.developers?.[0];
  const [form, setForm] = useState({
    name: project?.name || "", code: project?.code || "", description: project?.description || "",
    status: project?.status || "Active",
    modules: (project?.modules || []).filter((m) => m.is_active).map((m) => m.name),
    tester_ids: (project?.testers || []).map((u) => u.id), developer_ids: (project?.developers || []).map((u) => u.id),
    developer_email: existingDev?.email || "", developer_password: project ? "" : "Developer@123",
  });
  const [emailTouched, setEmailTouched] = useState(Boolean(existingDev?.email));
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v?.target ? v.target.value : v }));
  const onCodeChange = (e) => {
    const val = e.target.value;
    setForm((f) => ({
      ...f,
      code: val,
      developer_email: emailTouched ? f.developer_email : (val.trim() ? `developer@${val.trim().toLowerCase()}` : ""),
    }));
  };
  const prefixLocked = project && project.defect_count > 0;

  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (form.name.trim().length < 2) errs.name = "Enter a project name.";
    if (!/^[A-Za-z0-9]{2,10}$/.test(form.code.trim())) errs.code = "Use 2–10 letters or numbers.";
    if (form.developer_email.trim() && !/^[^@\s]+@[^@\s]+$/.test(form.developer_email.trim())) errs.developer_email = "Enter a valid developer email.";
    if (!project && form.developer_password.trim().length < 8) errs.developer_password = "Use at least 8 characters.";
    if (project && form.developer_password.trim() && form.developer_password.trim().length < 8) errs.developer_password = "Use at least 8 characters.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    setError(null);
    try {
      const code = form.code.trim().toUpperCase();
      const body = {
        ...form,
        code,
        developer_email: form.developer_email.trim().toLowerCase() || `developer@${code.toLowerCase()}`,
        developer_password: form.developer_password.trim() || null,
      };
      const saved = project ? await projectService.update(project.id, body) : await projectService.create(body);
      const devEmail = saved.developers?.[0]?.email || body.developer_email;
      toast.success(project ? `${saved.name} saved.` : `Project ${saved.name} created. Developer login: ${devEmail}`);
      onSaved();
    } catch (err) {
      setErrors(err.fieldErrors || {});
      setError(err.message);
      setSaving(false);
    }
  };

  const [testers, developers] = people.data || [[], []];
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
            <input id="p-code" className={`${inputClass(errors.code)} uppercase`} value={form.code} onChange={onCodeChange} maxLength={10} disabled={prefixLocked} />
          </Field>
        </div>
        <div className="rounded-md border border-line bg-canvas/50 p-3.5">
          <p className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-muted">Project developer credentials (auto-created, editable)</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Developer login email" error={errors.developer_email} htmlFor="p-dev-email"
              hint="Auto-filled from prefix; edit if needed.">
              <input id="p-dev-email" type="email" className={inputClass(errors.developer_email)} value={form.developer_email}
                onChange={(e) => { setEmailTouched(true); set("developer_email")(e); }} placeholder="developer@abc" maxLength={255} />
            </Field>
            <Field label={project ? "Reset developer password" : "Developer password"} required={!project} error={errors.developer_password} htmlFor="p-dev-pw"
              hint={project ? "Leave blank to keep current password." : "Editable default password (min 8 chars)."}>
              <input id="p-dev-pw" type="text" autoComplete="new-password" className={inputClass(errors.developer_password)}
                value={form.developer_password} onChange={set("developer_password")} placeholder={project ? "Leave blank to keep existing" : "Developer@123"} maxLength={128} />
            </Field>
          </div>
        </div>
        <Field label="Description" htmlFor="p-desc">
          <textarea id="p-desc" rows={2} className="input" value={form.description} onChange={set("description")} maxLength={2000} />
        </Field>
        <Field label="Suggested modules" hint="Optional. Testers type the module on each defect; these names are offered as suggestions.">
          <ModuleEditor modules={form.modules} onChange={set("modules")} />
        </Field>
        {people.loading ? <Spinner label="Loading team" /> : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Assigned testers">
              <CheckList options={testers} value={form.tester_ids} onChange={set("tester_ids")} empty="No testers yet. Add them on the Team Members page." />
            </Field>
            <Field label="Assigned developers">
              <CheckList options={developers} value={form.developer_ids} onChange={set("developer_ids")} empty="No developers yet. Add them on the Team Members page." />
            </Field>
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
