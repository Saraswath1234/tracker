import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { settingsService } from "../services/dataService";
import { lookupService } from "../services/lookupService";
import { useAuth } from "./AuthContext";

const AppDataContext = createContext(null);
const PROJECT_KEY = "defecttrack.projectId";
const DEFAULT_SEVERITIES = [
  { name: "Critical", color: "#DC2626", sort_order: 1, is_active: true },
  { name: "High", color: "#EA580C", sort_order: 2, is_active: true },
  { name: "Medium", color: "#CA8A04", sort_order: 3, is_active: true },
  { name: "Low", color: "#16A34A", sort_order: 4, is_active: true },
];

/** Reference data from the database (priorities, statuses, roles, severities) plus the selected project. */
export function AppDataProvider({ children }) {
  const { user } = useAuth();
  const [lookups, setLookups] = useState({ priorities: [], statuses: [], roles: [] });
  const [allSeverities, setAllSeverities] = useState(DEFAULT_SEVERITIES);
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectIdState] = useState(() => localStorage.getItem(PROJECT_KEY) || "all");
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [l, p, pub] = await Promise.all([
        lookupService.lookups(),
        lookupService.accessibleProjects(),
        settingsService.publicSettings().catch(() => null),
      ]);
      setLookups(l);
      setProjects(p);
      if (Array.isArray(pub?.severities) && pub.severities.length) {
        setAllSeverities(pub.severities);
      }
      // Drop a stored selection the user can no longer see.
      setProjectIdState((cur) => (cur === "all" || p.some((x) => String(x.id) === cur) ? cur : "all"));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) refresh();
  }, [user, refresh]);

  const setProjectId = useCallback((id) => {
    const v = String(id);
    localStorage.setItem(PROJECT_KEY, v);
    setProjectIdState(v);
  }, []);

  const value = useMemo(() => {
    const byName = (list) => Object.fromEntries(list.map((x) => [x.name, x]));
    const severities = [...allSeverities].filter((s) => s.is_active !== false).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    return {
      ...lookups,
      severities,
      priorityByName: byName(lookups.priorities),
      severityByName: byName(allSeverities),
      statusByName: byName(lookups.statuses),
      projects,
      projectId,
      selectedProject: projects.find((p) => String(p.id) === projectId) || null,
      setProjectId,
      refresh,
      loading,
      error,
    };
  }, [lookups, allSeverities, projects, projectId, setProjectId, refresh, loading, error]);

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export const useAppData = () => useContext(AppDataContext);
