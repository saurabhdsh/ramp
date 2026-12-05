import { create } from "zustand";
import { api, getToken, setToken } from "../lib/api";

export type Role = "SUPER_ADMIN" | "ADMIN" | "RMG_MANAGER" | "RMG_ANALYST" | "VIEWER";
export type AuthUser = { id: string; email: string; name: string; role: Role; permissions: string[] };

const USER_KEY = "ramp_user";

function readCachedUser(): AuthUser | null {
  try {
    const raw = sessionStorage.getItem(USER_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

function writeCachedUser(user: AuthUser | null) {
  if (user) sessionStorage.setItem(USER_KEY, JSON.stringify(user));
  else sessionStorage.removeItem(USER_KEY);
}

const cachedUser = readCachedUser();
const hasSession = Boolean(getToken() && cachedUser);

type AuthState = {
  user: AuthUser | null;
  booted: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  hydrate: () => Promise<void>;
  can: (perm: string) => boolean;
};

export const useAuth = create<AuthState>((set, get) => ({
  user: hasSession ? cachedUser : null,
  /** True immediately when a cached session exists so refresh does not blank the app. */
  booted: hasSession,
  login: async (email, password) => {
    const data = await api<{ accessToken: string; user: AuthUser }>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
    setToken(data.accessToken);
    writeCachedUser(data.user);
    set({ user: data.user, booted: true });
  },
  logout: async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    setToken(null);
    writeCachedUser(null);
    set({ user: null, booted: true });
  },
  hydrate: async () => {
    const cached = readCachedUser();
    const token = getToken();
    // Paint the shell immediately from cache; revalidate in the background.
    if (token && cached) set({ user: cached, booted: true });

    try {
      const data = await api<{ user: AuthUser }>("/api/auth/me");
      writeCachedUser(data.user);
      set({ user: data.user, booted: true });
    } catch {
      setToken(null);
      writeCachedUser(null);
      set({ user: null, booted: true });
    }
  },
  can: (perm) => Boolean(get().user?.permissions.includes(perm)),
}));
