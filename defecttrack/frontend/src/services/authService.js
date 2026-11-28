import { api } from "./api";

export const authService = {
  login: (email, password) => api.post("/api/auth/login", { email, password }),
  me: () => api.get("/api/auth/me"),
  changePassword: (current_password, new_password) =>
    api.post("/api/auth/change-password", { current_password, new_password }),
};
