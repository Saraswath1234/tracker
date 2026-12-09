import {
  Activity, BarChart3, Bug, ClipboardCheck, FileText, FolderCheck, FolderKanban, GitCompareArrows, LayoutDashboard, Settings, Users,
} from "lucide-react";

// `permission` must match the backend permission keys (app/utilities/permissions.py).
export const NAV_ITEMS = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/projects", label: "Projects", icon: FolderKanban },
  { to: "/defects", label: "Defect Management", icon: Bug },
  { to: "/client-defects", label: "Client Defects", icon: FileText },
  { to: "/pending-retest", label: "Pending Retest", icon: ClipboardCheck, permission: "defects.retest" },
  { to: "/test-cases", label: "Test Cases", icon: FolderCheck, permission: "defects.retest", roles: ["ADMIN", "TEST_LEAD", "TESTER"] },
  { to: "/rtm", label: "RTM", icon: GitCompareArrows, permission: "defects.retest", roles: ["ADMIN", "TEST_LEAD", "TESTER"] },
  { to: "/reports", label: "Reports", icon: BarChart3, permission: "reports.view" },
  { to: "/team", label: "Team Members", icon: Users, permission: "team.view", roles: ["ADMIN"] },
  { to: "/activity", label: "Activity History", icon: Activity, permission: "activity.view" },
  { to: "/settings", label: "Settings", icon: Settings, permission: "settings.manage" },
];
