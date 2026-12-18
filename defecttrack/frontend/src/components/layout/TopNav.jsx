import { ChevronDown, KeyRound, LogOut, Menu, Moon, Sun } from "lucide-react";
import { useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { useClickOutside } from "../../hooks/useClickOutside";
import ChangePasswordDialog from "./ChangePasswordDialog";
import NotificationMenu from "./NotificationMenu";

const initials = (name = "") => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("");

function UserMenu() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const ref = useRef(null);
  useClickOutside(ref, () => setOpen(false), open);

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2.5 rounded-md py-1 pl-1 pr-2 hover:bg-canvas" aria-expanded={open}>
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-navy-900 text-xs font-semibold text-white">{initials(user.full_name)}</span>
        <span className="hidden text-left leading-tight md:block">
          <span className="block text-sm font-medium">{user.full_name}</span>
          <span className="block text-xs text-muted">{user.role.name}</span>
        </span>
        <ChevronDown className="hidden h-4 w-4 text-muted md:block" />
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-60 overflow-hidden rounded-lg border border-line bg-white py-1 text-ink shadow-lg">
          <div className="border-b border-line px-4 py-3">
            <p className="text-sm font-medium">{user.full_name}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
            <p className="mt-1.5 inline-block rounded bg-canvas px-2 py-0.5 text-xs font-medium">{user.role.name}</p>
          </div>
          <button onClick={() => { setOpen(false); setPwOpen(true); }} className="flex w-full items-center gap-2.5 px-4 py-2 text-sm hover:bg-canvas">
            <KeyRound className="h-4 w-4 text-muted" /> Change password
          </button>
          <button onClick={logout} className="flex w-full items-center gap-2.5 px-4 py-2 text-sm text-danger-600 hover:bg-danger-50">
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      )}
      {pwOpen && <ChangePasswordDialog onClose={() => setPwOpen(false)} />}
    </div>
  );
}

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";
  return (
    <button
      type="button"
      onClick={toggleTheme}
      className="rounded-md p-2 text-muted transition-colors hover:bg-canvas hover:text-ink"
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
    >
      {isDark ? <Sun className="h-5 w-5" strokeWidth={1.75} /> : <Moon className="h-5 w-5" strokeWidth={1.75} />}
    </button>
  );
}

export default function TopNav({ onMenu }) {
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-white px-4 sm:px-6">
      <button onClick={onMenu} className="rounded-md p-2 text-muted hover:bg-canvas lg:hidden" aria-label="Open menu">
        <Menu className="h-5 w-5" />
      </button>

      <div className="ml-auto flex items-center gap-1">
        <ThemeToggle />
        <NotificationMenu />
        <UserMenu />
      </div>
    </header>
  );
}
