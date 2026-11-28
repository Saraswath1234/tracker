"""Single source of truth for permission keys. Roles store these in the roles.permissions column."""

PROJECTS_MANAGE = "projects.manage"
PROJECTS_VIEW_ALL = "projects.view_all"
DEFECTS_CREATE = "defects.create"
DEFECTS_ASSIGN = "defects.assign"
DEFECTS_EDIT_ALL = "defects.edit_all"
DEFECTS_UPDATE_ASSIGNED = "defects.update_assigned"
DEFECTS_COMMENT = "defects.comment"
DEFECTS_RETEST = "defects.retest"
TEAM_VIEW = "team.view"
TEAM_MANAGE = "team.manage"
REPORTS_VIEW = "reports.view"
ACTIVITY_VIEW = "activity.view"
SETTINGS_MANAGE = "settings.manage"
RECORDS_DELETE = "records.delete"

DEFAULT_ROLE_PERMISSIONS: dict[str, list[str]] = {
    "ADMIN": [
        PROJECTS_MANAGE, PROJECTS_VIEW_ALL, DEFECTS_CREATE, DEFECTS_ASSIGN, DEFECTS_EDIT_ALL, DEFECTS_COMMENT,
        DEFECTS_RETEST, TEAM_VIEW, TEAM_MANAGE, REPORTS_VIEW, ACTIVITY_VIEW, SETTINGS_MANAGE, RECORDS_DELETE,
    ],
    "TEST_LEAD": [
        PROJECTS_MANAGE, PROJECTS_VIEW_ALL, DEFECTS_CREATE, DEFECTS_ASSIGN, DEFECTS_EDIT_ALL,
        DEFECTS_COMMENT, DEFECTS_RETEST, TEAM_MANAGE, REPORTS_VIEW, ACTIVITY_VIEW, SETTINGS_MANAGE,
    ],
    "TESTER": [DEFECTS_CREATE, DEFECTS_COMMENT, DEFECTS_RETEST, ACTIVITY_VIEW],
    "DEVELOPER": [DEFECTS_UPDATE_ASSIGNED, DEFECTS_COMMENT, ACTIVITY_VIEW],
}

PERMISSION_CATALOG = [
    (PROJECTS_MANAGE, "Projects", "Create, edit and deactivate projects"),
    (PROJECTS_VIEW_ALL, "Projects", "See every project and all defects"),
    (DEFECTS_CREATE, "Defects", "Log defects and see defects in assigned projects"),
    (DEFECTS_ASSIGN, "Defects", "Assign developers and testers"),
    (DEFECTS_EDIT_ALL, "Defects", "Edit or delete any defect"),
    (DEFECTS_UPDATE_ASSIGNED, "Defects", "Work on defects in assigned projects"),
    (DEFECTS_COMMENT, "Defects", "Comment and add screenshots"),
    (DEFECTS_RETEST, "Defects", "Retest fixes (pass or fail)"),
    (TEAM_VIEW, "Team", "See the team list"),
    (TEAM_MANAGE, "Team", "Add, edit and deactivate team members"),
    (REPORTS_VIEW, "Reports", "View and export reports"),
    (ACTIVITY_VIEW, "Activity", "View activity history"),
    (SETTINGS_MANAGE, "Settings", "Change settings and permissions"),
    (RECORDS_DELETE, "Deletion", "Delete and restore defects, projects and comments"),
]
# Permissions a role can't remove from itself, so someone can always administer DefectTrack.
LOCKED_PERMISSIONS = {
    "ADMIN": {SETTINGS_MANAGE, TEAM_MANAGE, PROJECTS_VIEW_ALL, RECORDS_DELETE},
    "TEST_LEAD": {SETTINGS_MANAGE, TEAM_MANAGE, PROJECTS_VIEW_ALL},
}
ROLE_CODES = {"ADMIN", "TEST_LEAD", "TESTER", "DEVELOPER"}
# Roles treated like a test lead (full visibility, may be listed in any project).
LEAD_ROLES = {"ADMIN", "TEST_LEAD"}
