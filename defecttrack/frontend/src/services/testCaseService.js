import { request } from "./api";

export const testCaseService = {
  previewWorkbook: (file) => {
    const form = new FormData();
    form.append("file", file);
    return request("/api/test-cases/preview", { method: "POST", body: form });
  },

  importWorkbook: ({ file, selectedSheets, projectId, reimportMode }) => {
    const form = new FormData();
    form.append("file", file);
    form.append("selected_sheets", JSON.stringify(selectedSheets));
    if (projectId) form.append("project_id", String(projectId));
    form.append("reimport_mode", reimportMode || "new_version");
    return request("/api/test-cases/import", { method: "POST", body: form });
  },

  getMetrics: (projectId) =>
    request(projectId ? `/api/test-cases/metrics?project_id=${projectId}` : "/api/test-cases/metrics"),

  getRtm: (projectId) =>
    request(projectId ? `/api/test-cases/rtm?project_id=${projectId}` : "/api/test-cases/rtm"),

  listSheets: (projectId) =>
    request(projectId ? `/api/test-cases/sheets?project_id=${projectId}` : "/api/test-cases/sheets"),

  deleteProjectTestCases: (projectId) =>
    request(`/api/test-cases/projects/${projectId}`, { method: "DELETE" }),

  getSheetDetail: (sheetId) => request(`/api/test-cases/sheets/${sheetId}`),

  updateMapping: (sheetId, mapping) =>
    request(`/api/test-cases/sheets/${sheetId}/mapping`, { method: "PUT", body: mapping }),

  executeRow: (rowId, payload) =>
    request(`/api/test-cases/rows/${rowId}/execute`, { method: "POST", body: payload }),

  addRow: (sheetId, data) =>
    request(`/api/test-cases/sheets/${sheetId}/rows`, { method: "POST", body: { data } }),

  updateRow: (rowId, data) =>
    request(`/api/test-cases/rows/${rowId}`, { method: "PUT", body: { data } }),

  deleteRow: (rowId) =>
    request(`/api/test-cases/rows/${rowId}`, { method: "DELETE" }),
};
