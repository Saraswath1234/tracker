import { ArrowUpRight, Eye, FileText, FileUp, Plus, Search, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { PriorityBadge, SeverityBadge } from "../components/ui/Badge";
import Button from "../components/ui/Button";
import { Field, ProjectFilter, inputClass } from "../components/ui/Form";
import Modal, { ConfirmDialog } from "../components/ui/Modal";
import PageHeader from "../components/ui/PageHeader";
import { EmptyState, ErrorBanner, Spinner } from "../components/ui/States";
import { TableShell, Th, rowClass, theadClass } from "../components/ui/Table";
import { useAppData } from "../context/AppDataContext";
import { useToast } from "../context/ToastContext";
import { useAsync, useDebounce } from "../hooks/useAsync";
import { blobUrl } from "../services/api";
import { clientDefectService } from "../services/clientDefectService";
import { fmtDate } from "../utils/format";

const CLIENT_STATUSES = ["Open", "In Progress", "Fixed", "Closed", "Deferred"];
const PRIORITIES = ["High", "Medium", "Low"];
const SEVERITIES = ["Critical", "High", "Medium", "Low"];

function ClientStatusBadge({ status }) {
  const styles = {
    Open: "bg-danger-50 text-danger-700",
    "In Progress": "bg-warning-50 text-warning-700",
    Fixed: "bg-brand-50 text-brand-700",
    Closed: "bg-success-50 text-success-700",
    Deferred: "bg-slate-100 text-slate-700",
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${styles[status] || "bg-canvas text-ink"}`}>
      {status}
    </span>
  );
}

function ImportWordModal({ project, projects, onClose, onImported }) {
  const toast = useToast();
  const [pid, setPid] = useState(project ? String(project.id) : (projects[0] ? String(projects[0].id) : ""));
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const run = async (e) => {
    e.preventDefault();
    if (!pid) return setError("Choose a project.");
    if (!file) return setError("Choose a Word (.docx) or Excel (.xlsx) file.");
    setBusy(true);
    setError(null);
    try {
      const res = await clientDefectService.importDocument(file, Number(pid));
      toast.success(`Imported ${res.created} client defect(s) from ${file.name}.`);
      onImported();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Import Client Defects (.docx / .xlsx)"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button form="import-client-form" type="submit" icon={FileUp} loading={busy}>Import</Button>
        </>
      }
    >
      <form id="import-client-form" onSubmit={run} className="space-y-4">
        <p className="text-sm text-muted">
          Upload a Word document (<code className="text-xs">.docx</code>) containing client observations, tables, bullet points, or screenshots — they will be extracted automatically into <strong>Client Defects</strong>.
        </p>
        <ErrorBanner message={error} />
        <Field label="Project" required htmlFor="cd-proj">
          <select id="cd-proj" className="input" value={pid} onChange={(e) => setPid(e.target.value)}>
            <option value="">Choose a project</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
          </select>
        </Field>
        <Field label="Document (.docx or .xlsx)" required htmlFor="cd-file">
          <input
            id="cd-file"
            type="file"
            accept=".docx,.xlsx,.xlsm"
            onChange={(e) => { setFile(e.target.files?.[0] || null); setError(null); }}
            className="block w-full text-sm file:mr-3 file:rounded-md file:border file:border-line file:bg-canvas file:px-3 file:py-1.5 file:text-sm file:font-medium hover:file:bg-line/30"
          />
        </Field>
      </form>
    </Modal>
  );
}

function ClientShotImg({ itemId, fileName }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let url = null;
    let active = true;
    blobUrl(`/api/client-defects/${itemId}/screenshots/${encodeURIComponent(fileName)}`)
      .then((u) => {
        url = u;
        if (active) setSrc(u);
        else URL.revokeObjectURL(u);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [itemId, fileName]);

  if (!src) return <div className="flex h-32 items-center justify-center text-xs text-muted">Loading…</div>;
  return (
    <a href={src} target="_blank" rel="noreferrer" className="block">
      <img src={src} alt={fileName} className="max-h-44 w-full rounded object-contain" />
    </a>
  );
}

function ClientDefectModal({ item, project, projects, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(item);
  const [form, setForm] = useState({
    project_id: item?.project?.id ? String(item.project.id) : (project ? String(project.id) : (projects[0] ? String(projects[0].id) : "")),
    module_name: item?.module_name || "",
    summary: item?.summary || "",
    description: item?.description || "",
    priority: item?.priority || "Medium",
    severity: item?.severity || "Medium",
    status: item?.status || "Open",
    release: item?.release || "",
    reported_by: item?.reported_by || "",
    assigned_developer: item?.assigned_developer || "",
    comments: item?.comments || "",
  });
  const [saving, setSaving] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (!form.summary.trim()) return setError("Summary is required.");
    if (!isEdit && !form.project_id) return setError("Choose a project.");
    setSaving(true);
    setError(null);
    try {
      if (isEdit) {
        const { project_id: _, ...patch } = form;
        await clientDefectService.update(item.id, patch);
        toast.success(`${item.client_code} updated.`);
      } else {
        await clientDefectService.create({ ...form, project_id: Number(form.project_id) });
        toast.success("Client defect added.");
      }
      onSaved();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  const promote = async () => {
    setPromoting(true);
    try {
      const updated = await clientDefectService.promote(item.id);
      toast.success(`Moved to Defect Management as ${updated.promoted_defect_code}.`);
      onSaved();
    } catch (err) {
      toast.error(err.message);
      setPromoting(false);
    }
  };

  return (
    <Modal
      title={isEdit ? `${item.client_code} · Client Defect` : "Add Client Defect"}
      description={item?.source_file ? `Imported from ${item.source_file}` : undefined}
      onClose={onClose}
      size="lg"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div>
            {isEdit && !item.promoted_defect_id && (
              <Button type="button" variant="secondary" icon={ArrowUpRight} loading={promoting} onClick={promote}>
                Push to Defect Management
              </Button>
            )}
            {isEdit && item.promoted_defect_id && (
              <Link
                to={`/defects/${item.promoted_defect_id}`}
                className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:underline"
              >
                Linked Defect: {item.promoted_defect_code || `#${item.promoted_defect_id}`}
                <ArrowUpRight className="h-4 w-4" />
              </Link>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button form="client-defect-form" type="submit" loading={saving}>{isEdit ? "Save changes" : "Add"}</Button>
          </div>
        </div>
      }
    >
      <form id="client-defect-form" onSubmit={submit} className="space-y-4">
        <ErrorBanner message={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          {!isEdit && (
            <Field label="Project" required htmlFor="cdm-proj">
              <select id="cdm-proj" className="input" value={form.project_id} onChange={set("project_id")}>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="Module / Section" htmlFor="cdm-mod">
            <input id="cdm-mod" className="input" value={form.module_name} onChange={set("module_name")} placeholder="e.g. Home Page" />
          </Field>
          <Field label="Release" htmlFor="cdm-rel">
            <input id="cdm-rel" className="input" value={form.release} onChange={set("release")} placeholder="e.g. Jan, Feb" />
          </Field>
        </div>
        <Field label="Summary" required htmlFor="cdm-sum">
          <input id="cdm-sum" className={inputClass()} value={form.summary} onChange={set("summary")} maxLength={255} />
        </Field>
        <Field label="Description" htmlFor="cdm-desc">
          <textarea id="cdm-desc" rows={3} className="input" value={form.description} onChange={set("description")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Priority" htmlFor="cdm-prio">
            <select id="cdm-prio" className="input" value={form.priority} onChange={set("priority")}>
              {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
            </select>
          </Field>
          <Field label="Severity" htmlFor="cdm-sev">
            <select id="cdm-sev" className="input" value={form.severity} onChange={set("severity")}>
              {SEVERITIES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Status" htmlFor="cdm-stat">
            <select id="cdm-stat" className="input" value={form.status} onChange={set("status")}>
              {CLIENT_STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Reported By (Client)" htmlFor="cdm-rep">
            <input id="cdm-rep" className="input" value={form.reported_by} onChange={set("reported_by")} />
          </Field>
          <Field label="Developer" htmlFor="cdm-dev">
            <input id="cdm-dev" className="input" value={form.assigned_developer} onChange={set("assigned_developer")} />
          </Field>
        </div>
        <Field label="Comments / Notes" htmlFor="cdm-com">
          <textarea id="cdm-com" rows={2} className="input" value={form.comments} onChange={set("comments")} />
        </Field>
        {isEdit && item.screenshots?.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Extracted Screenshots ({item.screenshots.length})</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {item.screenshots.map((fname) => (
                <div key={fname} className="overflow-hidden rounded-lg border border-line bg-canvas p-1.5 hover:border-brand-600">
                  <ClientShotImg itemId={item.id} fileName={fname} />
                </div>
              ))}
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
}

export default function ClientDefectsPage() {
  const { projects, projectId, selectedProject } = useAppData();
  const toast = useToast();
  const pid = projectId === "all" ? "" : projectId;
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const debounced = useDebounce(search);

  const params = { project_id: pid, search: debounced, status, priority };
  const { data, loading, error, reload } = useAsync(
    () => clientDefectService.list(params),
    [JSON.stringify(params)]
  );

  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const items = data || [];

  const updateInlineStatus = async (item, nextStatus) => {
    try {
      await clientDefectService.update(item.id, { status: nextStatus });
      toast.success(`${item.client_code} marked ${nextStatus}.`);
      reload({ quiet: true });
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <>
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2.5">
            <span>Client Defects</span>
            {!loading && (
              <span className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-brand-700">
                Total: {items.length}
              </span>
            )}
          </span>
        }
        description="Import client feedback & observations directly from Word (.docx) or Excel documents."
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <ProjectFilter />
            <Button variant="secondary" icon={FileUp} onClick={() => setImporting(true)}>
              Import Word (.docx)
            </Button>
            <Button icon={Plus} onClick={() => setEditing("new")}>Add Client Defect</Button>
          </div>
        }
      />

      <div className="card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            className="input pl-9"
            placeholder="Search client ID, module, summary, or file name…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select className="input sm:w-44" value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Priority">
          <option value="">All priorities</option>
          {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
        </select>
        <select className="input sm:w-44" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">All statuses</option>
          {CLIENT_STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>

      <ErrorBanner message={error} onRetry={reload} />

      <div className="card overflow-hidden">
        {loading && !data ? (
          <Spinner label="Loading client defects" />
        ) : items.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No client defects yet"
            action={<Button icon={FileUp} onClick={() => setImporting(true)}>Import Word (.docx)</Button>}
          >
            Upload a client Word document (.docx) to automatically extract all observations, tables, and screenshots here.
          </EmptyState>
        ) : (
          <TableShell>
            <thead className={theadClass}>
              <tr>
                <Th>Client ID</Th>
                {!pid && <Th>Project</Th>}
                <Th>Module</Th>
                <Th className="min-w-[300px]">Summary</Th>
                <Th>Priority</Th>
                <Th>Severity</Th>
                <Th>Status</Th>
                <Th>Release</Th>
                <Th>Source File</Th>
                <Th>Created</Th>
                <Th className="text-center">Actions</Th>
              </tr>
            </thead>
            <tbody>
              {items.map((d) => (
                <tr key={d.id} className={rowClass}>
                  <td className="whitespace-nowrap px-4 py-3.5 font-semibold text-ink">{d.client_code}</td>
                  {!pid && <td className="whitespace-nowrap px-4 py-3.5 text-ink">{d.project?.name}</td>}
                  <td className="whitespace-nowrap px-4 py-3.5 font-medium text-ink">{d.module_name || <span className="text-muted">—</span>}</td>
                  <td className="max-w-[380px] px-4 py-3.5 text-ink">
                    <span className="line-clamp-2" title={d.summary}>{d.summary}</span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5"><PriorityBadge name={d.priority} /></td>
                  <td className="whitespace-nowrap px-4 py-3.5"><SeverityBadge name={d.severity} /></td>
                  <td className="whitespace-nowrap px-4 py-3.5">
                    <select
                      className="input w-32 py-1 text-xs"
                      value={d.status}
                      onChange={(e) => updateInlineStatus(d, e.target.value)}
                      aria-label={`Status for ${d.client_code}`}
                    >
                      {CLIENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-xs text-muted">{d.release || "—"}</td>
                  <td className="max-w-[160px] truncate px-4 py-3.5 text-xs text-muted" title={d.source_file || ""}>
                    {d.source_file || "Manual"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-muted">{fmtDate(d.created_at)}</td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-center">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setEditing(d)}
                        className="rounded p-1.5 text-muted hover:bg-canvas hover:text-brand-600"
                        title="View / Edit"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleting(d)}
                        className="rounded p-1.5 text-muted hover:bg-danger-50 hover:text-danger-600"
                        title="Delete"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </div>

      {importing && (
        <ImportWordModal
          project={selectedProject}
          projects={projects}
          onClose={() => setImporting(false)}
          onImported={() => { setImporting(false); reload(); }}
        />
      )}
      {editing && (
        <ClientDefectModal
          item={editing === "new" ? null : editing}
          project={selectedProject}
          projects={projects}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reload(); }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete ${deleting.client_code}?`}
          variant="danger"
          confirmLabel="Delete"
          message={`Remove client defect "${deleting.summary}"?`}
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await clientDefectService.remove(deleting.id);
            toast.success(`${deleting.client_code} deleted.`);
            reload();
          }}
        />
      )}
    </>
  );
}
