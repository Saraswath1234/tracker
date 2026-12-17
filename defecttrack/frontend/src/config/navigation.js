import {
  Activity, BarChart3, Briefcase, Bug, ClipboardCheck, FileText, FolderCheck, FolderKanban, GitCompareArrows, LayoutDashboard, Settings, ShieldAlert, Users,
} from "lucide-react";

// `permission` must match the backend permission keys (app/utilities/permissions.py).
export const NAV_GROUPS = [
  {
    key: "overview",
    label: "Overview",
    icon: LayoutDashboard,
    items: [
      { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    ],
  },
  {
    key: "projects",
    label: "Projects",
    icon: FolderKanban,
    items: [
      { to: "/projects", label: "Project Overview", icon: FolderKanban },
      { to: "/rtm", label: "RTM", icon: GitCompareArrows, permission: "defects.retest", roles: ["ADMIN", "TEST_LEAD", "TESTER"] },
    ],
  },
  {
    key: "test-case-management",
    label: "Test Case Management",
    icon: FolderCheck,
    items: [
      { to: "/test-cases", label: "Test Cases", icon: FolderCheck, permission: "defects.retest", roles: ["ADMIN", "TEST_LEAD", "TESTER"] },
      { to: "/pending-retest", label: "Pending Retest", icon: ClipboardCheck, permission: "defects.retest" },
    ],
  },
  {
    key: "defect-management",
    label: "Defect Management",
    icon: Bug,
    items: [
      { to: "/internal-defects", label: "Internal Defects", icon: ShieldAlert },
      { to: "/client-defects", label: "Client Defects", icon: FileText },
    ],
  },
  {
    key: "insights",
    label: "Insights",
    icon: BarChart3,
    items: [
      { to: "/reports", label: "Reports", icon: BarChart3, permission: "reports.view" },
      { to: "/activity", label: "Activity History", icon: Activity, permission: "activity.view" },
    ],
  },
  {
    key: "team",
    label: "Team",
    icon: Users,
    items: [
      { to: "/team", label: "Team Members", icon: Users, permission: "team.view", roles: ["ADMIN"] },
    ],
  },
  {
    key: "workspace",
    label: "Workspace",
    icon: Briefcase,
    items: [
      { to: "/settings", label: "Settings", icon: Settings, permission: "settings.manage" },
    ],
  },
];

export const NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);
