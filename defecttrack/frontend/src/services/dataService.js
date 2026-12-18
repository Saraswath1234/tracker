import { api, request } from "./api";
import { qs } from "../utils/format";

export const projectService = {
  list: () => api.get("/api/projects"),
  get: (id) => api.get(`/api/projects/${id}`),
  people: (id) => api.get(`/api/projects/${id}/people`),
  create: (body) => api.post("/api/projects", body),
  update: (id, body) => api.put(`/api/projects/${id}`, body),
  remove: (id) => api.del(`/api/projects/${id}`),
  deleted: () => api.get("/api/projects/deleted"),
  restore: (id) => api.post(`/api/projects/${id}/restore`),
};

export const defectService = {
  list: (params) => api.get(`/api/defects${qs(params)}`),
  get: (id) => api.get(`/api/defects/${id}`),
  byCode: (code) => api.get(`/api/defects/by-code/${encodeURIComponent(code)}`),
  create: (body) => api.post("/api/defects", body),
  update: (id, body) => api.patch(`/api/defects/${id}`, body),
  remove: (id) => api.del(`/api/defects/${id}`),
  deleted: () => api.get("/api/defects/deleted"),
  restore: (id) => api.post(`/api/defects/${id}/restore`),
  testerNames: () => api.get("/api/defects/tester-names"),
  removeComment: (cid) => api.del(`/api/comments/${cid}`),
  transition: (id, to_status_id, comment) => api.post(`/api/defects/${id}/transition`, { to_status_id, comment }),
  retest: (id, result, comments) => api.post(`/api/defects/${id}/retest`, { result, comments }),
  retestWithFiles: (id, result, comments, files = []) => {
    const fd = new FormData();
    fd.append("result", result);
    fd.append("comments", comments);
    files.forEach((f) => fd.append("files", f, f.name));
    return request(`/api/defects/${id}/retest/upload`, { method: "POST", body: fd });
  },
  comment: (id, body, extra = {}) => api.post(`/api/defects/${id}/comments`, { body, ...extra }),
  commentWithFiles: (id, { body = "", parent_id = null, mention_ids = [], files = [] }) => {
    const fd = new FormData();
    fd.append("body", body);
    if (parent_id != null) fd.append("parent_id", String(parent_id));
    if (mention_ids?.length) fd.append("mention_ids", JSON.stringify(mention_ids));
    files.forEach((f) => fd.append("files", f, f.name));
    return request(`/api/defects/${id}/comments/upload`, { method: "POST", body: fd });
  },
  upload: (id, files) => {
    const fd = new FormData();
    files.forEach((f) => fd.append("files", f, f.name));
    return request(`/api/defects/${id}/attachments`, { method: "POST", body: fd });
  },
  removeAttachment: (aid) => api.del(`/api/attachments/${aid}`),
  pendingRetest: (projectId) => api.get(`/api/defects/pending-retest${qs({ project_id: projectId })}`),
  importFile: (file, projectId) => {
    const fd = new FormData();
    fd.append("file", file);
    return request(`/api/defects/import${qs({ project_id: projectId })}`, { method: "POST", body: fd });
  },
};

export const analyticsService = {
  dashboard: (projectId) => api.get(`/api/dashboard${qs({ project_id: projectId })}`),
  report: (params) => api.get(`/api/reports${qs(params)}`),
  activity: (params) => api.get(`/api/activity${qs(params)}`),
};

export const userService = {
  list: () => api.get("/api/users"),
  options: (role) => api.get(`/api/users/options${qs({ role })}`),
  create: (body) => api.post("/api/users", body),
  update: (id, body) => api.patch(`/api/users/${id}`, body),
  resetPassword: (id, new_password) => api.post(`/api/users/${id}/reset-password`, { new_password }),
};

export const settingsService = {
  all: () => api.get("/api/settings"),
  publicSettings: () => api.get("/api/settings/public"),
  savePriority: (p) => (p.id ? api.put(`/api/settings/priorities/${p.id}`, p) : api.post("/api/settings/priorities", p)),
  saveSeverities: (severities) => api.put("/api/settings/severities", { severities }),
  saveStatus: (s) => (s.id ? api.put(`/api/settings/statuses/${s.id}`, s) : api.post("/api/settings/statuses", s)),
  saveWorkflow: (transitions) => api.put("/api/settings/workflow", { transitions }),
  saveRolePermissions: (id, permissions) => api.put(`/api/settings/roles/${id}/permissions`, { permissions }),
  saveApp: (key, value) => api.put(`/api/settings/app/${key}`, value),
  runReminders: () => api.post("/api/settings/reminders/run"),
};
