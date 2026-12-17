import { ChevronDown, ChevronRight, X } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { NAV_GROUPS } from "../../config/navigation";
import { useAuth } from "../../context/AuthContext";

export function Logo({ light = true }) {
  return (
    <div className="flex items-center gap-3">
      <div className="inline-flex shrink-0 items-center rounded-lg bg-white px-2 py-1 shadow-sm">
        <img src="/logo.jpg" alt="TestMatrix" className="h-7 w-auto object-contain" />
      </div>
      <span className={`text-[17px] font-semibold tracking-tight ${light ? "text-white" : "text-ink"}`}>
        TestMatrix
      </span>
    </div>
  );
}

/** Fixed dark-navy vertical sidebar on desktop (`lg+`) and slide-over drawer on smaller screens. */
export default function Sidebar({ open, onClose }) {
  const { user, hasPermission } = useAuth();
  const { pathname } = useLocation();

  const groups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (i) => hasPermission(i.permission) && (!i.roles || user?.is_admin || i.roles.includes(user?.role?.code)),
    ),
  })).filter((group) => group.items.length > 0);

  const [openGroups, setOpenGroups] = useState(() =>
    Object.fromEntries(NAV_GROUPS.map((g) => [g.key, true])),
  );

  useEffect(() => {
    const activeGroup = groups.find((g) => g.items.some((i) => pathname.startsWith(i.to)));
    if (activeGroup) {
      setOpenGroups((prev) => (prev[activeGroup.key] ? prev : { ...prev, [activeGroup.key]: true }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const toggleGroup = (key) => setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));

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
        <nav className="flex-1 space-y-1.5 overflow-y-auto px-3 py-3">
          {groups.map((group) => {
            const GroupIcon = group.icon;
            const isOpen = Boolean(openGroups[group.key]);
            const hasActive = group.items.some((i) => pathname.startsWith(i.to));
            return (
              <div key={group.key} className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.key)}
                  aria-expanded={isOpen}
                  className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs font-semibold uppercase tracking-wider transition-colors ${
                    hasActive ? "text-white" : "text-navy-300 hover:bg-navy-800/50 hover:text-white"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <GroupIcon className="h-4 w-4 shrink-0 opacity-80" strokeWidth={1.75} />
                    <span>{group.label}</span>
                  </span>
                  {isOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-75" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-75" />
                  )}
                </button>
                {isOpen && (
                  <div className="ml-3 space-y-0.5 border-l border-navy-800 pl-2">
                    {group.items.map(({ to, label, icon: Icon }) => (
                      <NavLink
                        key={to}
                        to={to}
                        onClick={onClose}
                        className={({ isActive }) =>
                          `relative flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors ${
                            isActive ? "bg-navy-800 font-medium text-white" : "text-navy-200 hover:bg-navy-800/60 hover:text-white"
                          }`
                        }
                      >
                        {({ isActive }) => (
                          <>
                            {isActive && <span className="absolute inset-y-1 left-0 w-[3px] rounded-r bg-brand-600" aria-hidden />}
                            <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                            <span className="truncate">{label}</span>
                          </>
                        )}
                      </NavLink>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </aside>
    </>
  );
}
