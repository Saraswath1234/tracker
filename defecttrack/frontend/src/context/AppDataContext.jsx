import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { lookupService } from "../services/lookupService";
import { useAuth } from "./AuthContext";

const AppDataContext = createContext(null);
const PROJECT_KEY = "defecttrack.projectId";

/** Reference data from the database (priorities, statuses, roles) plus the selected project. */
export function AppDataProvider({ children }) {
  const { user } = useAuth();
  const [lookups, setLookups] = useState({ priorities: [], statuses: [], roles: [] });
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectIdState] = useState(() => localStorage.getItem(PROJECT_KEY) || "all");
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [l, p] = await Promise.all([lookupService.lookups(), lookupService.accessibleProjects()]);
      setLookups(l);
      setProjects(p);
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
    return {
      ...lookups,
      priorityByName: byName(lookups.priorities),
      statusByName: byName(lookups.statuses),
      projects,
      projectId,
      selectedProject: projects.find((p) => String(p.id) === projectId) || null,
      setProjectId,
      refresh,
      loading,
      error,
    };
  }, [lookups, projects, projectId, setProjectId, refresh, loading, error]);

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export const useAppData = () => useContext(AppDataContext);
