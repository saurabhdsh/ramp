import { create } from "zustand";
import { api, setToken } from "../lib/api";

export type Role = "SUPER_ADMIN" | "ADMIN" | "RMG_MANAGER" | "RMG_ANALYST" | "VIEWER";
export type AuthUser = { id: string; email: string; name: string; role: Role; permissions: string[] };

type AuthState = {
  user: AuthUser | null;
  booted: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  hydrate: () => Promise<void>;
  can: (perm: string) => boolean;
};

export const useAuth = create<AuthState>((set, get) => ({
  user: null,
  booted: false,
  login: async (email, password) => {
    const data = await api<{ accessToken: string; user: AuthUser }>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
    setToken(data.accessToken);
    set({ user: data.user });
  },
  logout: async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    setToken(null);
    set({ user: null });
  },
  hydrate: async () => {
    try {
      const data = await api<{ user: AuthUser }>("/api/auth/me");
      set({ user: data.user, booted: true });
    } catch {
      setToken(null);
      set({ user: null, booted: true });
    }
  },
  can: (perm) => Boolean(get().user?.permissions.includes(perm)),
}));
