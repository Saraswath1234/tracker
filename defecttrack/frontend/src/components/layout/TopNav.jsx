import { ChevronDown, KeyRound, LogOut, Menu, Moon, Sun } from "lucide-react";
import { useRef, useState } from "react";
import { NavLink } from "react-router-dom";
import { NAV_ITEMS } from "../../config/navigation";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { useClickOutside } from "../../hooks/useClickOutside";
import ChangePasswordDialog from "./ChangePasswordDialog";
import NotificationMenu from "./NotificationMenu";
import { Logo } from "./Sidebar";

const initials = (name = "") => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("");

function UserMenu() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const ref = useRef(null);
  useClickOutside(ref, () => setOpen(false), open);

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2.5 rounded-md py-1 pl-1 pr-2 text-white hover:bg-navy-800" aria-expanded={open}>
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white">{initials(user.full_name)}</span>
        <span className="hidden text-left leading-tight md:block">
          <span className="block text-sm font-medium text-white">{user.full_name}</span>
          <span className="block text-xs text-navy-200">{user.role.name}</span>
        </span>
        <ChevronDown className="hidden h-4 w-4 text-navy-200 md:block" />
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
      className="rounded-md p-2 text-navy-200 transition-colors hover:bg-navy-800 hover:text-white"
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
    >
      {isDark ? <Sun className="h-5 w-5" strokeWidth={1.75} /> : <Moon className="h-5 w-5" strokeWidth={1.75} />}
    </button>
  );
}

export default function TopNav({ onMenu }) {
  const { user, hasPermission } = useAuth();
  const visibleItems = NAV_ITEMS.filter(
    (i) => hasPermission(i.permission) && (!i.roles || user?.is_admin || i.roles.includes(user?.role?.code)),
  );

  return (
    <header className="sticky top-0 z-30 bg-navy-900 text-white shadow-sm">
      <div className="flex h-11 items-center gap-3 px-4 sm:px-6">
        <button onClick={onMenu} className="rounded-md p-1.5 text-navy-200 hover:bg-navy-800 hover:text-white lg:hidden" aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>
        <div className="flex items-center scale-90 origin-left">
          <Logo light />
        </div>

        <div className="ml-auto flex items-center gap-1">
          <ThemeToggle />
          <NotificationMenu dark />
          <UserMenu />
        </div>
      </div>

      <nav className="hidden overflow-x-auto border-t border-navy-800 bg-navy-900 px-4 sm:px-6 lg:flex lg:items-center lg:gap-0.5" aria-label="Main navigation">
        {visibleItems.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 py-3 text-[13.5px] font-medium transition-colors ${
                isActive
                  ? "bg-navy-800/95 font-semibold text-white"
                  : "text-white/85 hover:bg-navy-800/60 hover:text-white"
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Icon className={`h-[18px] w-[18px] shrink-0 ${isActive ? "text-brand-400" : "text-white/80"}`} strokeWidth={1.85} />
                <span>{label}</span>
                {isActive && <span className="absolute inset-x-0 bottom-0 h-[3px] bg-brand-500" aria-hidden />}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </header>
  );
}
