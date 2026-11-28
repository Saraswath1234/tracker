import { KeyRound, Pencil, Plus, Power, Users } from "lucide-react";
import { useState } from "react";
import Button from "../components/ui/Button";
import { Field, inputClass } from "../components/ui/Form";
import Modal, { ConfirmDialog } from "../components/ui/Modal";
import PageHeader from "../components/ui/PageHeader";
import { EmptyState, ErrorBanner, Spinner } from "../components/ui/States";
import { TableShell, Th, rowClass, theadClass } from "../components/ui/Table";
import { useAppData } from "../context/AppDataContext";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useAsync } from "../hooks/useAsync";
import { userService } from "../services/dataService";
import { initials } from "../utils/format";

function UserForm({ member, onClose, onSaved }) {
  const { roles } = useAppData();
  const { user: me } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState({ full_name: member?.full_name || "", email: member?.email || "", role_id: member?.role.id ? String(member.role.id) : "", password: "" });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (form.full_name.trim().length < 2) errs.full_name = "Enter their full name.";
    if (!/^[^@\s]+@[^@\s]+$/.test(form.email.trim())) errs.email = "Enter a valid email address.";
    if (!form.role_id) errs.role_id = "Choose a role.";
    if (!member && form.password.length < 8) errs.password = "Use at least 8 characters.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true); setError(null);
    try {
      const body = { full_name: form.full_name.trim(), email: form.email.trim(), role_id: Number(form.role_id) };
      const saved = member ? await userService.update(member.id, body) : await userService.create({ ...body, password: form.password });
      toast.success(member ? `${saved.full_name} updated.` : `${saved.full_name} added. Share their password with them securely.`);
      onSaved();
    } catch (err) { setErrors(err.fieldErrors || {}); setError(err.message); setSaving(false); }
  };
  const roleChange = member && form.role_id !== String(member.role.id);
  return (
    <Modal title={member ? `Edit ${member.full_name}` : "Add team member"} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button form="user-form" type="submit" loading={saving}>{member ? "Save changes" : "Add member"}</Button></>}>
      <form id="user-form" onSubmit={submit} className="space-y-4" noValidate>
        <ErrorBanner message={error} />
        <Field label="Full name" required error={errors.full_name} htmlFor="u-name"><input id="u-name" className={inputClass(errors.full_name)} value={form.full_name} onChange={set("full_name")} /></Field>
        <Field label="Email" required error={errors.email} htmlFor="u-email" hint="They sign in with this."><input id="u-email" type="email" className={inputClass(errors.email)} value={form.email} onChange={set("email")} /></Field>
        <Field label="Role" required error={errors.role_id} htmlFor="u-role" hint={roleChange ? "Project assignments that don't fit the new role are removed." : undefined}>
          <select id="u-role" className={inputClass(errors.role_id)} value={form.role_id} onChange={set("role_id")} disabled={member?.id === me.id}>
            <option value="">Choose a role</option>
            {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </Field>
        {form.role_id && <p className="-mt-2 text-xs text-muted">{roles.find((r) => String(r.id) === form.role_id)?.description}</p>}
        {!member && <Field label="Temporary password" required error={errors.password} htmlFor="u-pw" hint="They can change it from the user menu after signing in.">
          <input id="u-pw" type="text" autoComplete="new-password" className={inputClass(errors.password)} value={form.password} onChange={set("password")} />
        </Field>}
      </form>
    </Modal>
  );
}

function ResetPassword({ member, onClose }) {
  const toast = useToast();
  const [pw, setPw] = useState("");
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const go = async () => {
    if (pw.length < 8) return setError("Use at least 8 characters.");
    setSaving(true);
    try { await userService.resetPassword(member.id, pw); toast.success(`Password reset for ${member.full_name}.`); onClose(); }
    catch (e) { setError(e.message); setSaving(false); }
  };
  return (
    <Modal title={`Reset password for ${member.full_name}`} onClose={onClose} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={saving} onClick={go}>Reset password</Button></>}>
      <Field label="New password" error={error} htmlFor="rp" hint="Share it with them securely."><input id="rp" className="input" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
    </Modal>
  );
}

export default function TeamPage() {
  const { hasPermission, user: me } = useAuth();
  const toast = useToast();
  const canManage = hasPermission("team.manage");
  const { data, loading, error, reload } = useAsync(() => userService.list(), []);
  const [editing, setEditing] = useState(null);
  const [resetting, setResetting] = useState(null);
  const [toggling, setToggling] = useState(null);
  const rows = data || [];

  return (
    <>
      <PageHeader title="Team Members" description="People who can sign in, their roles, and the projects they work on."
        actions={canManage && <Button icon={Plus} onClick={() => setEditing("new")}>Add team member</Button>} />
      <ErrorBanner message={error} onRetry={reload} />
      <div className="card overflow-hidden">
        {loading ? <Spinner /> : rows.length === 0 ? <EmptyState icon={Users} title="Nobody here yet" /> : (
          <TableShell>
            <thead className={theadClass}><tr><Th>Name</Th><Th>Projects</Th><Th>Role</Th><Th>Status</Th>{canManage && <Th className="text-right">Actions</Th>}</tr></thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id} className={`${rowClass} ${u.is_active ? "" : "opacity-60"}`}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-900 text-xs font-semibold text-white">{initials(u.full_name)}</span>
                      <div><p className="font-medium">{u.full_name}{u.id === me.id && <span className="ml-1.5 text-xs text-muted">(you)</span>}</p><p className="text-xs text-muted">{u.email}</p></div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted">{["TEST_LEAD", "ADMIN"].includes(u.role.code) ? "All projects" : u.projects.map((p) => p.name).join(", ") || "None yet"}</td>
                  <td className="whitespace-nowrap px-4 py-3">{u.role.name}</td>
                  <td className="px-4 py-3"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${u.is_active ? "bg-success-50 text-success-600" : "bg-canvas text-muted"}`}>{u.is_active ? "Active" : "Deactivated"}</span></td>
                  {canManage && (
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <button onClick={() => setEditing(u)} className="rounded p-1.5 text-muted hover:bg-canvas hover:text-ink" title="Edit" aria-label={`Edit ${u.full_name}`}><Pencil className="h-4 w-4" /></button>
                        <button onClick={() => setResetting(u)} className="rounded p-1.5 text-muted hover:bg-canvas hover:text-ink" title="Reset password" aria-label={`Reset password for ${u.full_name}`}><KeyRound className="h-4 w-4" /></button>
                        {u.id !== me.id && <button onClick={() => setToggling(u)} className="rounded p-1.5 text-muted hover:bg-canvas hover:text-ink" title={u.is_active ? "Deactivate" : "Reactivate"} aria-label={`${u.is_active ? "Deactivate" : "Reactivate"} ${u.full_name}`}><Power className="h-4 w-4" /></button>}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </div>
      {editing && <UserForm member={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {resetting && <ResetPassword member={resetting} onClose={() => setResetting(null)} />}
      {toggling && (
        <ConfirmDialog title={`${toggling.is_active ? "Deactivate" : "Reactivate"} ${toggling.full_name}?`} variant={toggling.is_active ? "danger" : "primary"}
          confirmLabel={toggling.is_active ? "Deactivate" : "Reactivate"}
          message={toggling.is_active ? "They won't be able to sign in. Their defects, comments and history stay as they are." : "They'll be able to sign in again."}
          onClose={() => setToggling(null)}
          onConfirm={async () => { await userService.update(toggling.id, { is_active: !toggling.is_active }); toast.success(`${toggling.full_name} updated.`); reload(); }} />
      )}
    </>
  );
}
