import { useState } from "react";
import { authService } from "../../services/authService";
import Button from "../ui/Button";
import { ErrorBanner } from "../ui/States";

export default function ChangePasswordDialog({ onClose }) {
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    if (form.next.length < 8) return setError("New password must be at least 8 characters.");
    if (form.next !== form.confirm) return setError("New passwords don't match.");
    setSaving(true);
    try {
      await authService.changePassword(form.current, form.next);
      setDone(true);
    } catch (err) {
      setError(err.fieldErrors?.new_password || err.message);
    } finally {
      setSaving(false);
    }
  };

  const field = (key, label, auto) => (
    <div>
      <label className="label" htmlFor={`pw-${key}`}>{label}</label>
      <input id={`pw-${key}`} type="password" autoComplete={auto} className="input" value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })} required />
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="pw-title">
      <div className="w-full max-w-sm rounded-lg bg-white p-6 shadow-xl">
        <h2 id="pw-title" className="text-lg font-semibold">Change password</h2>
        {done ? (
          <>
            <p className="mt-3 text-sm text-muted">Password changed. Use the new one next time you sign in.</p>
            <div className="mt-6 flex justify-end"><Button onClick={onClose}>Done</Button></div>
          </>
        ) : (
          <form onSubmit={submit} className="mt-4 space-y-4">
            <ErrorBanner message={error} />
            {field("current", "Current password", "current-password")}
            {field("next", "New password", "new-password")}
            {field("confirm", "Confirm new password", "new-password")}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
              <Button type="submit" loading={saving}>Change password</Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
