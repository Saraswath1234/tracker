import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { Spinner } from "./components/ui/States";
import { AppDataProvider } from "./context/AppDataContext";
import { useAuth } from "./context/AuthContext";
import AppLayout from "./layouts/AppLayout";
import LoginPage from "./pages/LoginPage";
import ActivityPage from "./pages/ActivityPage";
import DashboardPage from "./pages/DashboardPage";
import DefectDetailsPage from "./pages/DefectDetailsPage";
import DefectFormPage from "./pages/DefectFormPage";
import DefectsPage from "./pages/DefectsPage";
import PendingRetestPage from "./pages/PendingRetestPage";
import ProjectDetailPage from "./pages/ProjectDetailPage";
import ProjectsPage from "./pages/ProjectsPage";
import RecycleBinPage from "./pages/RecycleBinPage";
import ReportsPage from "./pages/ReportsPage";
import RtmPage from "./pages/RtmPage";
import SettingsPage from "./pages/SettingsPage";
import TeamPage from "./pages/TeamPage";
import TestCaseEditPage from "./pages/TestCaseEditPage";
import TestCasesPage from "./pages/TestCasesPage";
import { ForbiddenPage, NotFoundPage } from "./pages/SystemPages";

function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Spinner label="Restoring your session" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return (
    <AppDataProvider>
      <AppLayout />
    </AppDataProvider>
  );
}

function RequirePermission({ permission, roles }) {
  const { user, hasPermission } = useAuth();
  const allowed = hasPermission(permission) && (!roles || user?.is_admin || roles.includes(user?.role?.code));
  return allowed ? <Outlet /> : <ForbiddenPage />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/projects/:id" element={<ProjectDetailPage />} />
        <Route path="/defects" element={<DefectsPage />} />
        <Route path="/internal-defects" element={<Navigate to="/defects" replace />} />
        <Route path="/client-defects" element={<Navigate to="/defects" replace />} />
        <Route element={<RequirePermission permission="defects.create" />}>
          <Route path="/projects/:projectId/defects/new" element={<DefectFormPage />} />
        </Route>
        {/* Defects are created from inside a project now. */}
        <Route path="/defects/new" element={<Navigate to="/projects" replace />} />
        <Route path="/defects/:id" element={<DefectDetailsPage />} />
        <Route path="/defects/:id/edit" element={<DefectFormPage />} />
        <Route element={<RequirePermission permission="defects.retest" />}>
          <Route path="/pending-retest" element={<PendingRetestPage />} />
        </Route>
        <Route element={<RequirePermission permission="reports.view" />}>
          <Route path="/reports" element={<ReportsPage />} />
        </Route>
        <Route element={<RequirePermission permission="team.view" roles={["ADMIN"]} />}>
          <Route path="/team" element={<TeamPage />} />
        </Route>
        <Route element={<RequirePermission permission="activity.view" />}>
          <Route path="/activity" element={<ActivityPage />} />
        </Route>
        <Route element={<RequirePermission permission="settings.manage" />}>
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
        <Route path="/recycle-bin" element={<RecycleBinPage />} />
        <Route element={<RequirePermission permission="defects.retest" roles={["ADMIN", "TEST_LEAD", "TESTER"]} />}>
          <Route path="/test-cases" element={<TestCasesPage />} />
          <Route path="/test-cases/rows/:rowId/edit" element={<TestCaseEditPage />} />
          <Route path="/test-cases/*" element={<Navigate to="/test-cases" replace />} />
          <Route path="/rtm" element={<RtmPage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
