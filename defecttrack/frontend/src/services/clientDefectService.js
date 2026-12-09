import { api, request } from "./api";
import { qs } from "../utils/format";

export const clientDefectService = {
  list: (params) => api.get(`/api/client-defects${qs(params)}`),
  create: (body) => api.post("/api/client-defects", body),
  update: (id, body) => api.patch(`/api/client-defects/${id}`, body),
  remove: (id) => api.del(`/api/client-defects/${id}`),
  promote: (id) => api.post(`/api/client-defects/${id}/promote`),
  importDocument: (file, projectId) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("project_id", String(projectId));
    return request("/api/client-defects/import", { method: "POST", body: fd });
  },
};
