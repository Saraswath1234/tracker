import { Plus, Save, Send, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ColorBadge } from "../components/ui/Badge";
import Button from "../components/ui/Button";
import { Tabs } from "../components/ui/Form";
import PageHeader from "../components/ui/PageHeader";
import { ErrorBanner, Spinner } from "../components/ui/States";
import { useAppData } from "../context/AppDataContext";
import { useToast } from "../context/ToastContext";
import { useAuth } from "../context/AuthContext";
import { useAsync } from "../hooks/useAsync";
import { defectService, projectService, settingsService } from "../services/dataService";
import { fmtDateTime } from "../utils/format";

const TABS = [
  { id: "priorities", label: "Priorities and SLA" }, { id: "severities", label: "Severity" }, { id: "statuses", label: "Status" }, { id: "workflow", label: "Workflow rules" },
  { id: "notifications", label: "Notifications and reminders" }, { id: "defects", label: "Defect IDs and form" },
  { id: "roles", label: "Roles and permissions" }, { id: "projects", label: "Modules and prefixes" },
  { id: "deleted", label: "Deleted records", permission: "records.delete" },
];
const ROLE_LABEL = { ADMIN: "Admin", TEST_LEAD: "Test Lead", TESTER: "Tester", DEVELOPER: "Developer" };
const EVENTS = {
  defect_created: "A new defect is logged (test leads and admins)",
  defect_assigned: "A defect is assigned to someone", status_changed: "A defect's status changes", comment_added: "Someone comments on a defect",
  ready_for_retest: "A fix is ready for retest", retest_failed: "A retest fails", sla_breached: "A defect passes its SLA", retest_reminder: "A fix has waited too long for retest",
};

function Panel({ title, description, children, footer }) {
  return (
    <section className="card">
      <div className="border-b border-line px-5 py-4"><h2 className="text-sm font-semibold">{title}</h2>{description && <p className="mt-0.5 text-sm text-muted">{description}</p>}</div>
      <div className="p-5">{children}</div>
      {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
    </section>
  );
}

function useSaver(after) {
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const run = async (key, fn, msg) => {
    setBusy(key);
    try { const r = await fn(); toast.success(msg); await after?.(); return r; }
    catch (e) { toast.error(e.message); }
    finally { setBusy(null); }
  };
  return [busy, run];
}

function ColorInput({ value, onChange, label }) {
  return (
    <div className="flex items-center gap-2">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="h-9 w-10 cursor-pointer rounded border border-line bg-white p-0.5" aria-label={`${label} colour`} />
      <input className="input w-24 py-1.5 font-mono text-xs uppercase" value={value} onChange={(e) => onChange(e.target.value)} maxLength={7} aria-label={`${label} hex`} />
    </div>
  );
}

function PrioritiesTab({ data, reload }) {
  const { refresh } = useAppData();
  const [rows, setRows] = useState(data.priorities);
  const [busy, save] = useSaver(async () => { await reload({ quiet: true }); refresh(); });
  useEffect(() => setRows(data.priorities), [data.priorities]);
  const edit = (i, k, v) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <Panel title="Priorities and SLA" description="Colours are used for every priority badge, chart and report. SLA days drive aging alerts and reminders.">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-sm">
          <thead className="text-xs text-muted"><tr><th className="pb-2 text-left font-medium">Name</th><th className="pb-2 text-left font-medium">Preview</th><th className="pb-2 text-left font-medium">Colour</th><th className="pb-2 text-left font-medium">SLA days</th><th className="pb-2 text-left font-medium">Order</th><th className="pb-2 text-left font-medium">Active</th><th /></tr></thead>
          <tbody>
            {rows.map((p, i) => (
              <tr key={p.id || `new${i}`} className="border-t border-line">
                <td className="py-2 pr-3"><input className="input py-1.5" value={p.name} onChange={(e) => edit(i, "name", e.target.value)} aria-label="Priority name" /></td>
                <td className="py-2 pr-3"><ColorBadge name={p.name || "Priority"} color={p.color} /></td>
                <td className="py-2 pr-3"><ColorInput value={p.color} onChange={(v) => edit(i, "color", v)} label={p.name} /></td>
                <td className="py-2 pr-3"><input type="number" min={1} max={365} className="input w-20 py-1.5" value={p.sla_days} onChange={(e) => edit(i, "sla_days", Number(e.target.value))} aria-label="SLA days" /></td>
                <td className="py-2 pr-3"><input type="number" min={0} className="input w-20 py-1.5" value={p.sort_order} onChange={(e) => edit(i, "sort_order", Number(e.target.value))} aria-label="Order" /></td>
                <td className="py-2 pr-3"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={p.is_active} onChange={(e) => edit(i, "is_active", e.target.checked)} aria-label="Active" /></td>
                <td className="py-2 text-right"><Button variant="secondary" icon={Save} loading={busy === i} onClick={() => save(i, () => settingsService.savePriority(p), `${p.name} saved.`)}>Save</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Button variant="ghost" icon={Plus} className="mt-3" onClick={() => setRows((r) => [...r, { name: "", color: "#6B7A8C", sla_days: 5, sort_order: r.length + 1, is_active: true }])}>Add priority</Button>
    </Panel>
  );
}

function SeveritiesTab({ data, reload }) {
  const { refresh } = useAppData();
  const [rows, setRows] = useState(data.severities || []);
  const [busy, save] = useSaver(async () => { await reload({ quiet: true }); refresh(); });
  useEffect(() => setRows(data.severities || []), [data.severities]);
  const edit = (i, k, v) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <Panel title="Severity" description="Colours and options appear on the defect form, filters, and defect table badges.">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] text-sm">
          <thead className="text-xs text-muted"><tr><th className="pb-2 text-left font-medium">Name</th><th className="pb-2 text-left font-medium">Preview</th><th className="pb-2 text-left font-medium">Colour</th><th className="pb-2 text-left font-medium">Order</th><th className="pb-2 text-left font-medium">Active</th><th /></tr></thead>
          <tbody>
            {rows.map((sv, i) => (
              <tr key={i} className="border-t border-line">
                <td className="py-2 pr-3"><input className="input py-1.5" value={sv.name} onChange={(e) => edit(i, "name", e.target.value)} aria-label="Severity name" /></td>
                <td className="py-2 pr-3"><ColorBadge name={sv.name || "Severity"} color={sv.color} /></td>
                <td className="py-2 pr-3"><ColorInput value={sv.color} onChange={(v) => edit(i, "color", v)} label={sv.name} /></td>
                <td className="py-2 pr-3"><input type="number" min={0} className="input w-20 py-1.5" value={sv.sort_order} onChange={(e) => edit(i, "sort_order", Number(e.target.value))} aria-label="Order" /></td>
                <td className="py-2 pr-3"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={sv.is_active} onChange={(e) => edit(i, "is_active", e.target.checked)} aria-label="Active" /></td>
                <td className="py-2 text-right"><Button variant="secondary" icon={Save} loading={busy === i} onClick={() => save(i, () => settingsService.saveSeverities(rows), `${sv.name || "Severity"} saved.`)}>Save</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Button variant="ghost" icon={Plus} className="mt-3" onClick={() => setRows((r) => [...r, { name: "", color: "#6B7A8C", sort_order: r.length + 1, is_active: true }])}>Add severity</Button>
    </Panel>
  );
}

function StatusesTab({ data, reload }) {
  const { refresh } = useAppData();
  const [rows, setRows] = useState(data.statuses);
  const [busy, save] = useSaver(async () => { await reload({ quiet: true }); refresh(); });
  useEffect(() => setRows(data.statuses), [data.statuses]);
  const edit = (i, k, v) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <Panel title="Defect status" description="Active status options appear across the dashboard, filters, and badges. Inactive status options are not in use in the current workflow.">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[780px] text-sm">
          <thead className="text-xs text-muted"><tr><th className="pb-2 text-left font-medium">Name</th><th className="pb-2 text-left font-medium">Preview</th><th className="pb-2 text-left font-medium">Code</th><th className="pb-2 text-left font-medium">Colour</th><th className="pb-2 text-left font-medium">Order</th><th className="pb-2 text-left font-medium">Counts as closed</th><th className="pb-2 text-left font-medium">Active</th><th /></tr></thead>
          <tbody>
            {rows.map((s, i) => (
              <tr key={s.id || `new${i}`} className={`border-t border-line ${s.is_active ? "" : "opacity-60"}`}>
                <td className="py-2 pr-3"><input className="input py-1.5" value={s.name} onChange={(e) => edit(i, "name", e.target.value)} aria-label="Status name" /></td>
                <td className="py-2 pr-3"><ColorBadge name={s.name || "Status"} color={s.color} /></td>
                <td className="py-2 pr-3">{s.id ? <span className="font-mono text-xs text-muted">{s.code}{s.is_system ? " · built-in" : !s.is_active ? " · not in use" : ""}</span> : <input className="input w-36 py-1.5 font-mono text-xs uppercase" value={s.code} onChange={(e) => edit(i, "code", e.target.value)} placeholder="ON_HOLD" aria-label="Status code" />}</td>
                <td className="py-2 pr-3"><ColorInput value={s.color} onChange={(v) => edit(i, "color", v)} label={s.name} /></td>
                <td className="py-2 pr-3"><input type="number" min={0} className="input w-20 py-1.5" value={s.sort_order} onChange={(e) => edit(i, "sort_order", Number(e.target.value))} aria-label="Order" /></td>
                <td className="py-2 pr-3"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={s.is_closed} disabled={s.is_system} onChange={(e) => edit(i, "is_closed", e.target.checked)} aria-label="Counts as closed" /></td>
                <td className="py-2 pr-3"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={s.is_active} disabled={s.is_system} onChange={(e) => edit(i, "is_active", e.target.checked)} aria-label="Active" /></td>
                <td className="py-2 text-right"><Button variant="secondary" icon={Save} loading={busy === i} onClick={() => save(i, () => settingsService.saveStatus(s), `${s.name} saved.`)}>Save</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Button variant="ghost" icon={Plus} className="mt-3" onClick={() => setRows((r) => [...r, { name: "", code: "", color: "#6B7A8C", sort_order: r.length + 1, is_closed: false, is_active: true }])}>Add status</Button>
    </Panel>
  );
}

function WorkflowTab({ data, reload }) {
  const [rows, setRows] = useState(data.transitions);
  const [busy, save] = useSaver(() => reload({ quiet: true }));
  const statuses = data.statuses.filter((s) => s.is_active);
  const edit = (i, k, v) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const toggleRole = (i, role) => edit(i, "allowed_roles", rows[i].allowed_roles.includes(role) ? rows[i].allowed_roles.filter((x) => x !== role) : [...rows[i].allowed_roles, role]);
  const name = (id) => data.statuses.find((s) => s.id === id)?.code;
  const missingRetest = !["CLOSED", "OPEN"].every((to) => rows.some((r) => name(r.from_status_id) === "READY_FOR_RETEST" && name(r.to_status_id) === to));
  return (
    <Panel title="Workflow rules" description="Each rule allows one status change and says who may make it. Anything not listed is blocked by the server. Developers can act on defects in their assigned projects."
      footer={<Button icon={Save} loading={busy === "wf"} onClick={() => save("wf", () => settingsService.saveWorkflow(rows.map(({ id, ...r }) => r)), "Workflow saved.")}>Save workflow</Button>}>
      {missingRetest && <div className="mb-4"><ErrorBanner message="Pass/Fail retest needs rules from Ready for Retest to both Closed and Open." /></div>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="text-xs text-muted"><tr><th className="pb-2 text-left font-medium">From</th><th className="pb-2 text-left font-medium">To</th><th className="pb-2 text-left font-medium">Who can do it</th><th className="pb-2 text-left font-medium">Comment required</th><th /></tr></thead>
          <tbody>
            {rows.map((t, i) => (
              <tr key={i} className="border-t border-line">
                {["from_status_id", "to_status_id"].map((k) => (
                  <td key={k} className="py-2 pr-3">
                    <select className="input py-1.5" value={t[k]} onChange={(e) => edit(i, k, Number(e.target.value))} aria-label={k === "from_status_id" ? "From status" : "To status"}>
                      {statuses.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </td>
                ))}
                <td className="py-2 pr-3">
                  <div className="flex flex-wrap gap-3">
                    {Object.entries(ROLE_LABEL).map(([code, label]) => (
                      <label key={code} className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={t.allowed_roles.includes(code)} onChange={() => toggleRole(i, code)} />{label}</label>
                    ))}
                  </div>
                </td>
                <td className="py-2 pr-3"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={t.requires_comment} onChange={(e) => edit(i, "requires_comment", e.target.checked)} aria-label="Comment required" /></td>
                <td className="py-2 text-right"><button onClick={() => setRows((r) => r.filter((_, j) => j !== i))} className="rounded p-1.5 text-muted hover:bg-danger-50 hover:text-danger-600" aria-label="Remove rule"><Trash2 className="h-4 w-4" /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Button variant="ghost" icon={Plus} className="mt-3" onClick={() => setRows((r) => [...r, { from_status_id: statuses[0].id, to_status_id: statuses[1].id, allowed_roles: ["TEST_LEAD"], requires_comment: false }])}>Add rule</Button>
    </Panel>
  );
}

function NotificationsTab({ data, reload }) {
  const [n, setN] = useState(data.app.notifications);
  const [r, setR] = useState(data.app.reminders);
  const [busy, save] = useSaver(() => reload({ quiet: true }));
  const toast = useToast();
  const state = data.app.reminders_state;
  return (
    <div className="space-y-6">
      <Panel title="Notifications" description="Choose which events notify the people involved (developer, tester and the person who logged the defect)."
        footer={<Button icon={Save} loading={busy === "n"} onClick={() => save("n", () => settingsService.saveApp("notifications", n), "Notification settings saved.")}>Save</Button>}>
        <div className="space-y-2.5">
          {Object.entries(EVENTS).map(([k, label]) => (
            <label key={k} className="flex items-center gap-2.5 text-sm"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={n.events[k] !== false} onChange={(e) => setN({ ...n, events: { ...n.events, [k]: e.target.checked } })} />{label}</label>
          ))}
        </div>
        <label className="mt-5 flex items-center gap-2.5 border-t border-line pt-4 text-sm font-medium">
          <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={n.email_enabled} onChange={(e) => setN({ ...n, email_enabled: e.target.checked })} />Also send these notifications by email
        </label>
        <p className="ml-6 mt-1 text-xs text-muted">{data.smtp_configured ? "Email server is configured." : "No email server configured yet. Set SMTP_HOST and related values in backend/.env, then restart the backend."}</p>
      </Panel>
      <Panel title="Reminders" description="The server checks every 15 minutes and sends reminders at most once per period for each defect."
        footer={<>
          <Button variant="secondary" icon={Send} loading={busy === "run"} onClick={async () => { const res = await save("run", () => settingsService.runReminders(), "Reminder check finished."); if (res) toast.info(`Sent ${res.sent.sla} SLA and ${res.sent.retest} retest reminder(s).`); }}>Run reminders now</Button>
          <Button icon={Save} loading={busy === "r"} onClick={() => save("r", () => settingsService.saveApp("reminders", r), "Reminder settings saved.")}>Save</Button>
        </>}>
        <label className="mb-4 flex items-center gap-2.5 text-sm font-medium"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={r.enabled} onChange={(e) => setR({ ...r, enabled: e.target.checked })} />Send reminders automatically</label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm"><span className="label">Reminder frequency (hours)</span><input type="number" min={1} max={168} className="input" value={r.frequency_hours} onChange={(e) => setR({ ...r, frequency_hours: Number(e.target.value) })} /><span className="mt-1 block text-xs text-muted">24 = once a day per defect</span></label>
          <label className="text-sm"><span className="label">Remind testers after (days in Ready for Retest)</span><input type="number" min={1} max={60} className="input" value={r.pending_retest_days} onChange={(e) => setR({ ...r, pending_retest_days: Number(e.target.value) })} /></label>
        </div>
        <p className="mt-4 text-xs text-muted">SLA reminders go to the assigned developer (or test leads if unassigned) once a defect is open longer than its priority's SLA days. {state?.last_run && `Last run: ${new Date(state.last_run).toLocaleString()}.`}</p>
      </Panel>
    </div>
  );
}

function DefectsTab({ data, reload }) {
  const [fmt, setFmt] = useState(data.app.defect_id_format);
  const [assign, setAssign] = useState(data.app.assignment_rules);
  const [envs, setEnvs] = useState(data.app.environments);
  const [att, setAtt] = useState(data.app.attachments);
  const [draft, setDraft] = useState("");
  const [busy, save] = useSaver(() => reload({ quiet: true }));
  const preview = ["CAG", fmt.infix, "1".padStart(fmt.padding, "0")].filter(Boolean).join(fmt.separator);
  return (
    <div className="space-y-6">
      <Panel title="Defect ID format" description="The prefix comes from each project. Changes apply to new defects only; existing IDs never change."
        footer={<Button icon={Save} loading={busy === "f"} onClick={() => save("f", () => settingsService.saveApp("defect_id_format", fmt), "ID format saved.")}>Save</Button>}>
        <div className="grid gap-4 sm:grid-cols-4">
          <label className="text-sm"><span className="label">Separator</span><input className="input" maxLength={1} value={fmt.separator} onChange={(e) => setFmt({ ...fmt, separator: e.target.value })} /></label>
          <label className="text-sm"><span className="label">Middle part</span><input className="input uppercase" maxLength={6} value={fmt.infix} onChange={(e) => setFmt({ ...fmt, infix: e.target.value.toUpperCase() })} /></label>
          <label className="text-sm"><span className="label">Number digits</span><input type="number" min={1} max={8} className="input" value={fmt.padding} onChange={(e) => setFmt({ ...fmt, padding: Number(e.target.value) })} /></label>
          <div className="text-sm"><span className="label">Preview</span><p className="rounded-md bg-canvas px-3 py-2 font-semibold">{preview}</p></div>
        </div>
      </Panel>
      <Panel title="Assignment" footer={<Button icon={Save} loading={busy === "a"} onClick={() => save("a", () => settingsService.saveApp("assignment_rules", assign), "Assignment rule saved.")}>Save</Button>}>
        <label className="flex items-start gap-2.5 text-sm"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-600" checked={assign.testers_can_assign_developer} onChange={(e) => setAssign({ testers_can_assign_developer: e.target.checked })} />
          <span><span className="font-medium">Testers can choose the developer when logging a defect</span><span className="block text-muted">Turn off to make developer assignment a test-lead-only step.</span></span></label>
      </Panel>
      <Panel title="Environments" description="Options in the Environment field of the defect form."
        footer={<Button icon={Save} loading={busy === "e"} onClick={() => save("e", () => settingsService.saveApp("environments", envs), "Environments saved.")}>Save</Button>}>
        <div className="flex gap-2"><input className="input" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="e.g. Pre-prod" aria-label="New environment"
          onKeyDown={(e) => { if (e.key === "Enter" && draft.trim()) { setEnvs([...new Set([...envs, draft.trim()])]); setDraft(""); } }} />
          <Button variant="secondary" disabled={!draft.trim()} onClick={() => { setEnvs([...new Set([...envs, draft.trim()])]); setDraft(""); }}>Add</Button></div>
        <ul className="mt-3 flex flex-wrap gap-1.5">{envs.map((e) => <li key={e} className="flex items-center gap-1 rounded-full border border-line bg-canvas py-0.5 pl-2.5 pr-1 text-xs">{e}<button onClick={() => setEnvs(envs.filter((x) => x !== e))} className="rounded-full p-0.5 hover:bg-white" aria-label={`Remove ${e}`}><X className="h-3 w-3" /></button></li>)}</ul>
      </Panel>
      <Panel title="Screenshots" footer={<Button icon={Save} loading={busy === "s"} onClick={() => save("s", () => settingsService.saveApp("attachments", att), "Screenshot limit saved.")}>Save</Button>}>
        <label className="text-sm"><span className="label">Maximum size per image (MB)</span><input type="number" min={1} max={50} className="input w-32" value={att.max_size_mb} onChange={(e) => setAtt({ ...att, max_size_mb: Number(e.target.value) })} /></label>
      </Panel>
      <Panel title="Optional AI features" description="Off by default. Defect management never depends on AI or an API key.">
        <p className="text-sm text-muted">Duplicate detection, similar-defect suggestions, summarisation and classification are reserved for a future release. Status: <span className="font-medium text-ink">{data.app.ai_features?.enabled ? "Enabled" : "Disabled"}</span>.</p>
      </Panel>
    </div>
  );
}

function RolesTab({ data, reload }) {
  const [roles, setRoles] = useState(data.roles);
  const [busy, save] = useSaver(() => reload({ quiet: true }));
  const groups = [...new Set(data.permission_catalog.map((p) => p.group))];
  const toggle = (ri, key) => setRoles((rs) => rs.map((r, i) => (i !== ri ? r : { ...r, permissions: r.permissions.includes(key) ? r.permissions.filter((x) => x !== key) : [...r.permissions, key] })));
  return (
    <Panel title="Roles and permissions" description="Changes apply on each person's next page load. Admins and test leads always keep settings, team management and full visibility; admins also keep deletion.">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-xs text-muted"><tr><th className="pb-2 text-left font-medium">Permission</th>{roles.map((r) => <th key={r.id} className="pb-2 text-center font-medium">{r.name}</th>)}</tr></thead>
          <tbody>
            {groups.map((g) => [
              <tr key={g}><td colSpan={roles.length + 1} className="pb-1 pt-4 text-xs font-semibold text-muted">{g}</td></tr>,
              ...data.permission_catalog.filter((p) => p.group === g).map((p) => (
                <tr key={p.key} className="border-t border-line">
                  <td className="py-2 pr-3">{p.label}</td>
                  {roles.map((r, ri) => (
                    <td key={r.id} className="py-2 text-center"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={r.permissions.includes(p.key)} onChange={() => toggle(ri, p.key)} aria-label={`${r.name}: ${p.label}`} /></td>
                  ))}
                </tr>
              )),
            ])}
          </tbody>
        </table>
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-line pt-4">
        {roles.map((r) => <Button key={r.id} variant="secondary" icon={Save} loading={busy === r.id} onClick={() => save(r.id, () => settingsService.saveRolePermissions(r.id, r.permissions), `${r.name} permissions saved.`)}>Save {r.name}</Button>)}
      </div>
    </Panel>
  );
}

function ProjectsTab() {
  const { data, loading } = useAsync(() => projectService.list(), []);
  if (loading) return <Spinner />;
  return (
    <Panel title="Modules and defect prefixes" description="Each project's prefix and suggested modules. Testers type the module on each defect; these names are offered as suggestions.">
      <ul className="divide-y divide-line">
        {data.map((p) => (
          <li key={p.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div><p className="text-sm font-medium">{p.name}</p>
              <p className="mt-1 text-xs text-muted">{p.modules.filter((m) => m.is_active).map((m) => m.name).join(", ") || "No modules"}</p></div>
            <Link to="/projects" className="text-sm font-medium text-brand-600 hover:text-brand-700">Manage</Link>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted">Team members and roles are managed on the <Link to="/team" className="text-brand-600">Team Members</Link> page.</p>
    </Panel>
  );
}

function DeletedTab() {
  const { refresh } = useAppData();
  const defects = useAsync(() => defectService.deleted(), []);
  const projects = useAsync(() => projectService.deleted(), []);
  const [busy, save] = useSaver(async () => { await Promise.all([defects.reload({ quiet: true }), projects.reload({ quiet: true })]); refresh(); });
  const who = (r) => <span className="text-xs text-muted">Deleted by {r.deleted_by?.full_name || "unknown"}{r.deleted_at && ` · ${fmtDateTime(r.deleted_at)}`}</span>;
  return (
    <div className="space-y-6">
      <Panel title="Deleted projects" description="Restoring a project also brings back its defects.">
        {projects.loading ? <Spinner /> : projects.data?.length === 0 ? <p className="text-sm text-muted">No deleted projects.</p> : (
          <ul className="divide-y divide-line">
            {projects.data.map((p) => (
              <li key={p.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div><p className="text-sm font-medium">{p.name}</p>{who(p)}</div>
                <Button variant="secondary" loading={busy === `p${p.id}`} onClick={() => save(`p${p.id}`, () => projectService.restore(p.id), `${p.name} restored.`)}>Restore</Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel title="Deleted defects" description="Deleted defects keep their full history. Restoring puts them back in lists, the dashboard and reports.">
        {defects.loading ? <Spinner /> : defects.data?.length === 0 ? <p className="text-sm text-muted">No deleted defects.</p> : (
          <ul className="divide-y divide-line">
            {defects.data.map((d) => (
              <li key={d.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0"><p className="truncate text-sm"><span className="mr-2 font-semibold">{d.defect_code}</span>{d.summary}</p>{who(d)}</div>
                <Button variant="secondary" loading={busy === `d${d.id}`} onClick={() => save(`d${d.id}`, () => defectService.restore(d.id), `${d.defect_code} restored.`)}>Restore</Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

export default function SettingsPage() {
  const { hasPermission } = useAuth();
  const [tab, setTab] = useState("priorities");
  const { data, loading, error, reload } = useAsync(() => settingsService.all(), []);
  const Comp = { priorities: PrioritiesTab, severities: SeveritiesTab, statuses: StatusesTab, workflow: WorkflowTab, notifications: NotificationsTab, defects: DefectsTab, roles: RolesTab, projects: ProjectsTab, deleted: DeletedTab }[tab];
  const tabs = TABS.filter((t) => hasPermission(t.permission));
  return (
    <>
      <PageHeader title="Settings" description="Business rules for DefectTrack. Everything here is stored in the database, not in code." />
      <Tabs tabs={tabs} active={tab} onChange={setTab} />
      <ErrorBanner message={error} onRetry={reload} />
      {loading && !data ? <Spinner /> : data && <Comp key={tab} data={data} reload={reload} />}
    </>
  );
}
