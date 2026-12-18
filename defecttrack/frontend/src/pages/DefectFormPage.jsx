import { Lock } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ScreenshotPicker } from "../components/defects/Screenshots";
import { findLastEdit } from "../components/defects/historyText";
import Button from "../components/ui/Button";
import { Field, inputClass } from "../components/ui/Form";
import PageHeader, { BackButton } from "../components/ui/PageHeader";
import { ErrorBanner, Spinner } from "../components/ui/States";
import { useAppData } from "../context/AppDataContext";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useAsync } from "../hooks/useAsync";
import { defectService, projectService, settingsService } from "../services/dataService";
import { fmtDateTime } from "../utils/format";

const REQUIRED = {
  module_name: "Enter the module.", summary: "Enter a short summary.", description: "Describe the defect.",
  priority_id: "Choose a priority.", environment: "Choose an environment.",
  tester_name: "Enter the tester's name.",
};
const EMPTY = {
  module_name: "", summary: "", description: "",
  priority_id: "", severity: "Medium", release: "", testing_phase: "", rca: "", environment: "", application_url: "", developer_name: "", tester_name: ""
};
const RELEASE_OPTIONS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const TESTING_PHASES = ["In-Sprint", "End to End", "UAT", "Production"];
const RCA_OPTIONS = ["Known Issue", "Data Issue", "Code", "Requirement Issue", "Environment Issue"];

/** Create (from a project page: /projects/:projectId/defects/new) or edit (/defects/:id/edit). */
export default function DefectFormPage() {
  const { id, projectId } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const { priorities, severities } = useAppData();
  const settings = useAsync(() => settingsService.publicSettings(), []);
  const existing = useAsync(() => (editing ? defectService.get(id) : Promise.resolve(null)), [id]);
  const pid = editing ? existing.data?.project.id : projectId;
  const project = useAsync(() => (pid ? projectService.get(pid) : Promise.resolve(null)), [pid]);

  const [form, setForm] = useState(() => ({ ...EMPTY, tester_name: user.role.code === "TESTER" ? user.full_name : "" }));
  const [files, setFiles] = useState([]);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const d = existing.data;
    if (!d) return;
    setForm({
      module_name: d.module_name || "", summary: d.summary, description: d.description || "", priority_id: String(d.priority.id), severity: d.severity || "Medium", release: d.release || "", testing_phase: d.testing_phase || "", rca: d.rca || "",
      environment: d.environment || "", application_url: d.application_url || "", developer_name: d.developer_name || "", tester_name: d.tester_name || "",
    });
  }, [existing.data]);

  const perms = existing.data?.permissions;
  const canSetDeveloper = editing ? perms?.can_assign_developer : user.permissions.includes("defects.assign") || settings.data?.assignment_rules?.testers_can_assign_developer;
  const canSetTester = editing ? perms?.can_assign_tester : true;
  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setErrors((er) => ({ ...er, [k]: undefined }));
    setError(null);
  };

  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    Object.entries(REQUIRED).forEach(([k, msg]) => { if (!String(form[k]).trim()) errs[k] = msg; });
    if (form.application_url && !/^https?:\/\//i.test(form.application_url.trim())) errs.application_url = "Start the URL with http:// or https://";
    setErrors(errs);
    if (Object.keys(errs).length) {
      setError("Fill in the highlighted fields.");
      document.getElementById(`f-${Object.keys(errs)[0]}`)?.focus();
      return;
    }
    setSaving(true);
    setError(null);
    const body = { ...form, priority_id: Number(form.priority_id) };
    if (!canSetDeveloper) delete body.developer_name;
    if (!canSetTester) delete body.tester_name;
    try {
      const saved = editing ? await defectService.update(id, body) : await defectService.create({ ...body, project_id: Number(projectId) });
      if (files.length) {
        try { await defectService.upload(saved.id, files); }
        catch (upErr) { toast.error(`${saved.defect_code} was saved, but the screenshots didn't upload: ${upErr.message}`); }
      }
      toast.success(editing ? `${saved.defect_code} updated.` : `Defect ${saved.defect_code} created in ${saved.project.name}.`);
      navigate(editing ? `/defects/${saved.id}` : `/projects/${saved.project.id}`, editing ? { replace: true } : undefined);
    } catch (err) {
      setErrors(err.fieldErrors || {});
      setError(err.message);
      setSaving(false);
    }
  };

  if ((editing && (existing.loading || !existing.data)) || project.loading || (pid && !project.data && !project.error)) return <Spinner />;
  if (editing && existing.error) return <ErrorBanner message={existing.error} />;
  if (project.error) return <ErrorBanner message={project.error} />;
  if (editing && perms && !perms.can_edit) return <ErrorBanner message="You can't edit this defect. Closed defects are read-only for your role." />;
  if (!project.data) return <Spinner />;
  if (!editing && project.data.status !== "Active") return <ErrorBanner message={`${project.data.name} is inactive, so new defects can't be added to it.`} />;

  const p = project.data;
  const area = (k, label, rows = 4, placeholder) => (
    <Field label={label} required={k in REQUIRED} error={errors[k]} htmlFor={`f-${k}`}>
      <textarea id={`f-${k}`} rows={rows} className={inputClass(errors[k])} value={form[k]} onChange={set(k)} placeholder={placeholder} />
    </Field>
  );
  const back = editing ? `/defects/${id}` : `/projects/${projectId}`;
  const lastEdit = editing ? findLastEdit(existing.data?.history) : null;
  const editDescription = editing
    ? `Logged by ${existing.data.created_by.full_name} on ${fmtDateTime(existing.data.created_at)}${lastEdit?.actor?.full_name ? ` · Last edited by ${lastEdit.actor.full_name}` : ""}`
    : "The defect ID, creation date and your name are added automatically when you save.";

  return (
    <>
      <BackButton fallback={back} />
      <PageHeader title={editing ? `Edit ${existing.data.defect_code}` : `Add new defect to ${p.name}`}
        description={editDescription} />
      <form onSubmit={submit} noValidate className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          {error && <ErrorBanner message={error} />}
          <section className="card space-y-4 p-5">
            <h2 className="text-sm font-semibold">Defect</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Project" hint={editing ? "A defect stays in the project it was logged in." : undefined}>
                <div className="flex items-center gap-2 rounded-md border border-line bg-canvas px-3 py-2 text-sm" aria-label="Project">
                  <Lock className="h-3.5 w-3.5 text-muted" /><span className="truncate font-medium text-ink">{p.name}</span>
                </div>
              </Field>
              <Field label="Module" required error={errors.module_name} htmlFor="f-module_name">
                <input id="f-module_name" className={inputClass(errors.module_name)} value={form.module_name} onChange={set("module_name")} maxLength={120}
                  placeholder="e.g. Login" autoComplete="off" />
              </Field>
            </div>
            <Field label="Summary" required error={errors.summary} htmlFor="f-summary" hint={`${form.summary.length}/255`}>
              <input id="f-summary" className={inputClass(errors.summary)} value={form.summary} onChange={set("summary")} maxLength={255} placeholder="e.g. Login button does nothing on Safari" />
            </Field>
            {area("description", "Description", 4)}
          </section>

          <section className="card space-y-4 p-5">
            <h2 className="text-sm font-semibold">Testing information</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Environment" required error={errors.environment} htmlFor="f-environment">
                <select id="f-environment" className={inputClass(errors.environment)} value={form.environment} onChange={set("environment")}>
                  <option value="">Choose an environment</option>
                  {[...new Set([...(settings.data?.environments || []), form.environment].filter(Boolean))].map((e) => <option key={e}>{e}</option>)}
                </select>
              </Field>
              <Field label="Application URL" error={errors.application_url} htmlFor="f-application_url">
                <input id="f-application_url" type="url" className={inputClass(errors.application_url)} value={form.application_url} onChange={set("application_url")} placeholder="https://" />
              </Field>
            </div>
            <Field label={editing ? "Add screenshots" : "Screenshots"} hint={editing ? "Existing screenshots are managed on the defect page." : undefined}>
              <ScreenshotPicker files={files} onChange={setFiles} maxMb={settings.data?.attachments?.max_size_mb || 10} onError={toast.error} />
            </Field>
          </section>
        </div>

        <aside className="space-y-6">
          <section className="card space-y-4 p-5">
            <h2 className="text-sm font-semibold">Priority and people</h2>
            <Field label="Priority" required error={errors.priority_id}>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Priority">
                {priorities.map((pr) => (
                  <label key={pr.id} className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-md border px-2 py-2 text-sm ${String(pr.id) === form.priority_id ? "border-ink font-medium" : "border-line hover:bg-canvas"}`}>
                    <input id={pr === priorities[0] ? "f-priority_id" : undefined} type="radio" name="priority" className="sr-only" value={pr.id} checked={String(pr.id) === form.priority_id} onChange={set("priority_id")} />
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: pr.color }} />{pr.name}
                  </label>
                ))}
              </div>
            </Field>
            <Field label="Severity">
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Severity">
                {severities.map((sv) => (
                  <label key={sv.name} className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-md border px-2 py-2 text-sm ${form.severity === sv.name ? "border-ink font-medium" : "border-line hover:bg-canvas"}`}>
                    <input type="radio" name="severity" className="sr-only" value={sv.name} checked={form.severity === sv.name} onChange={set("severity")} />
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: sv.color }} />{sv.name}
                  </label>
                ))}
              </div>
            </Field>
            <Field label="Testing Phase" htmlFor="f-testing_phase">
              <select id="f-testing_phase" className="input" value={form.testing_phase} onChange={set("testing_phase")}>
                <option value="">Select phase</option>
                {TESTING_PHASES.map((ph) => <option key={ph} value={ph}>{ph}</option>)}
              </select>
            </Field>
            <Field label="RCA (Root Cause Analysis)" htmlFor="f-rca">
              <select id="f-rca" className="input" value={form.rca} onChange={set("rca")}>
                <option value="">Select RCA</option>
                {RCA_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
              </select>
            </Field>
            <Field label="Release" htmlFor="f-release" hint="Optional. Target release or month (e.g. Jan, Feb, v1.2).">
              <input id="f-release" list="release-options" className="input" value={form.release} onChange={set("release")} maxLength={64} placeholder="e.g. Jan" />
              <datalist id="release-options">
                {RELEASE_OPTIONS.map((r) => <option key={r} value={r} />)}
              </datalist>
            </Field>
            <Field label="Tester name" required error={errors.tester_name} htmlFor="f-tester_name">
              <input id="f-tester_name" className={inputClass(errors.tester_name)} value={form.tester_name} onChange={set("tester_name")} maxLength={120}
                autoComplete="off" disabled={!canSetTester} />
            </Field>
            <Field label="Developer" error={errors.developer_name} htmlFor="f-developer_name"
              hint="Optional. Automatically filled with the name of the developer who responds.">
              <input id="f-developer_name" className={inputClass(errors.developer_name)} value={form.developer_name} onChange={set("developer_name")} maxLength={120}
                placeholder="Set automatically on response" autoComplete="off" disabled={!canSetDeveloper} />
            </Field>
          </section>
          <div className="flex gap-2">
            <Button type="submit" loading={saving} className="flex-1">{editing ? "Save changes" : "Save defect"}</Button>
            <Button type="button" variant="secondary" onClick={() => navigate(back)}>Cancel</Button>
          </div>
        </aside>
      </form>
    </>
  );
}
