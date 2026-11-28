import { X } from "lucide-react";
import { NavLink } from "react-router-dom";
import { NAV_ITEMS } from "../../config/navigation";
import { useAuth } from "../../context/AuthContext";

export function Logo({ light = true, subtitle }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="h-8 w-8 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="7" fill={light ? "#2C5BD6" : "#15233F"} />
        <path d="M9 16.5l4.5 4.5L23 11.5" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div className="leading-tight">
        <span className={`block text-[17px] font-semibold tracking-tight ${light ? "text-white" : "text-ink"}`}>DefectTrack</span>
        {subtitle && <span className={`hidden text-[10px] font-medium tracking-wider sm:block ${light ? "text-navy-300" : "text-muted"}`}>{subtitle}</span>}
      </div>
    </div>
  );
}

/** Fixed dark-navy vertical sidebar on desktop (`lg+`) and slide-over drawer on smaller screens. */
export default function Sidebar({ open, onClose }) {
  const { user, hasPermission } = useAuth();
  const items = NAV_ITEMS.filter(
    (i) => hasPermission(i.permission) && (!i.roles || user?.is_admin || i.roles.includes(user?.role?.code)),
  );

  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-navy-950/50 lg:hidden" onClick={onClose} aria-hidden />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-60 flex-col bg-navy-900 dark:border-r dark:border-line transition-transform lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
        aria-label="Main navigation"
      >
        <div className="flex h-16 items-center justify-between px-5">
          <Logo />
          <button onClick={onClose} className="rounded p-1 text-navy-300 hover:text-white lg:hidden" aria-label="Close menu">
            <X className="h-5 w-5" />
          </button>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-3">
          {items.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={onClose}
              className={({ isActive }) =>
                `relative flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors ${
                  isActive ? "bg-navy-800 font-medium text-white" : "text-navy-200 hover:bg-navy-800/60 hover:text-white"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-brand-600" aria-hidden />}
                  <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
                  {label}
                </>
              )}
            </NavLink>
          ))}
        </nav>
      </aside>
    </>
  );
}
