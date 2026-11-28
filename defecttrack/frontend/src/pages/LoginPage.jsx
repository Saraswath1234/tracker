import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Logo } from "../components/layout/Sidebar";
import { ThemeToggle } from "../components/layout/TopNav";
import Button from "../components/ui/Button";
import { ErrorBanner } from "../components/ui/States";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";

export default function LoginPage() {
  const { user, login } = useAuth();
  const { theme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={location.state?.from || "/dashboard"} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(email.trim(), password);
      navigate(location.state?.from || "/dashboard", { replace: true });
    } catch (err) {
      setError(err.fieldErrors?.email ? "Enter a valid email address." : err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-full lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <section className="hidden flex-col justify-between bg-navy-900 p-10 text-white lg:flex">
        <Logo />
        <div className="max-w-sm">
          <p className="text-2xl font-semibold leading-snug">Log it, fix it, retest it, close it.</p>
          <p className="mt-3 text-sm leading-relaxed text-navy-200">
            Every defect follows one workflow from Open to Closed, with a full history of who changed what and when.
          </p>
        </div>
        <ol className="flex flex-wrap gap-x-2 gap-y-1 text-xs text-navy-300" aria-label="Defect workflow">
          {["Open", "In Progress", "Ready for Retest", "Closed"].map((s, i, a) => (
            <li key={s} className="flex items-center gap-2">
              <span className="rounded border border-navy-700 px-2 py-1">{s}</span>
              {i < a.length - 1 && <span aria-hidden>›</span>}
            </li>
          ))}
        </ol>
      </section>

      <section className="relative flex items-center justify-center p-6">
        <div className="absolute right-4 top-4">
          <ThemeToggle />
        </div>
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden"><Logo light={theme === "dark"} /></div>
          <h1 className="text-xl font-semibold">Sign in</h1>
          <p className="mt-1 text-sm text-muted">Use the account your test lead created for you.</p>
          <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
            <ErrorBanner message={error} />
            <div>
              <label className="label" htmlFor="email">Email</label>
              <input id="email" type="email" autoComplete="username" className="input" value={email}
                onChange={(e) => setEmail(e.target.value)} required autoFocus />
            </div>
            <div>
              <label className="label" htmlFor="password">Password</label>
              <input id="password" type="password" autoComplete="current-password" className="input" value={password}
                onChange={(e) => setPassword(e.target.value)} required />
            </div>
            <Button type="submit" loading={busy} disabled={!email || !password} className="w-full">Sign in</Button>
          </form>
        </div>
      </section>
    </div>
  );
}
