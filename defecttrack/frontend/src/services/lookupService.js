import { api } from "./api";

export const lookupService = {
  lookups: () => api.get("/api/lookups"),
  accessibleProjects: () => api.get("/api/projects/accessible"),
};

export const notificationService = {
  list: (limit = 20) => api.get(`/api/notifications?limit=${limit}`),
  markRead: (id) => api.post(`/api/notifications/${id}/read`),
  markAllRead: () => api.post("/api/notifications/read-all"),
};
