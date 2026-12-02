import type { MessageResponse } from "@truewords/api-client-ts/types";
import { fetchAPI } from "@/lib/api";
import type { AdminMe } from "./types";

export const authAPI = {
  login: (email: string, password: string) =>
    fetchAPI<MessageResponse>("/admin/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  logout: () =>
    fetchAPI<MessageResponse>("/admin/auth/logout", {
      method: "POST",
    }),
  me: () => fetchAPI<AdminMe>("/admin/auth/me"),
};
