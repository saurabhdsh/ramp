import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { LogOut, Search, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CommandPalette, openPalette } from "./CommandPalette";
import { useAuth, type Role } from "../stores/auth";
import { Avatar, selectClass } from "../components/ui";
import { MatchingProgressHeaderStrip } from "../components/MatchingProgressBanner";
import { api } from "../lib/api";

const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: "Super Admin",
  ADMIN: "Admin",
  RMG_MANAGER: "RMG Manager",
  RMG_ANALYST: "RMG Analyst",
  VIEWER: "Viewer",
};

type Link = { to: string; label: string; perm?: string };
const SECTIONS: { title: string; links: Link[] }[] = [
  {
    title: "Fulfilment",
    links: [
      { to: "/dashboard", label: "Command center" },
      { to: "/ask", label: "Ask RAMP" },
      { to: "/requirements", label: "Requirements (RGS)" },
      { to: "/profiles", label: "Talent pool" },
      { to: "/pipeline", label: "Pipeline" },
      { to: "/allocation", label: "Allocation planner", perm: "allocation:run" },
    ],
  },
  {
    title: "Intelligence",
    links: [
      { to: "/insights", label: "Skill demand & supply" },
      { to: "/taxonomy", label: "Skill taxonomy" },
    ],
  },
  {
    title: "Data & control",
    links: [
      { to: "/imports", label: "Imports", perm: "import:write" },
      { to: "/settings", label: "Matching settings" },
      { to: "/audit", label: "Audit", perm: "audit:read" },
      { to: "/users", label: "Users", perm: "user:manage" },
    ],
  },
];

type QuarterList = {
  selectedId: string;
  quarters: { id: string; label: string; range: string }[];
};

function QuarterSwitch() {
  const qc = useQueryClient();
  const quarters = useQuery({ queryKey: ["quarters"], queryFn: () => api<QuarterList>("/api/quarters") });
  const [id, setId] = useState(() => sessionStorage.getItem("ramp_quarter") ?? "");
  useEffect(() => {
    const data = quarters.data;
    if (!data) return;
    const stored = sessionStorage.getItem("ramp_quarter");
    const known = data.quarters.some((quarter) => quarter.id === stored);
    const next = known && stored ? stored : data.selectedId;
    if (stored !== next) sessionStorage.setItem("ramp_quarter", next);
    setId(next);
  }, [quarters.data]);
  if (!quarters.data?.quarters.length) return null;
  return (
    <label className="flex items-center gap-2 text-[12px] text-[var(--ink-muted)]">
      Quarter
      <select
        className={selectClass + " w-28"}
        value={id}
        onChange={(e) => {
          sessionStorage.setItem("ramp_quarter", e.target.value);
          setId(e.target.value);
          qc.invalidateQueries();
        }}
      >
        {quarters.data.quarters.map((quarter) => (
          <option key={quarter.id} value={quarter.id}>
            {quarter.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function prefetchRoute(qc: ReturnType<typeof useQueryClient>, to: string) {
  if (to === "/dashboard") {
    void qc.prefetchQuery({ queryKey: ["dashboard"], queryFn: () => api("/api/dashboard") });
  } else if (to === "/requirements") {
    void qc.prefetchQuery({
      queryKey: ["requirements", "ACTIVE", "", "", "", 1, null],
      queryFn: () => api("/api/requirements?status=ACTIVE&page=1"),
    });
  } else if (to === "/profiles") {
    void qc.prefetchQuery({
      queryKey: ["profiles", ""],
      queryFn: () => api("/api/profiles?page=1"),
    });
  } else if (to === "/insights") {
    void qc.prefetchQuery({ queryKey: ["insights"], queryFn: () => api("/api/skills/insights") });
  } else if (to === "/imports") {
    void qc.prefetchQuery({ queryKey: ["imports"], queryFn: () => api("/api/imports") });
    void qc.prefetchQuery({ queryKey: ["quarters"], queryFn: () => api("/api/quarters") });
  } else if (to === "/ask") {
    void qc.prefetchQuery({ queryKey: ["ask-history"], queryFn: () => api("/api/ask/history") });
    void qc.prefetchQuery({ queryKey: ["ask-mode"], queryFn: () => api("/api/ask/mode") });
  } else if (to === "/pipeline") {
    void qc.prefetchQuery({ queryKey: ["pipeline", "board"], queryFn: () => api("/api/pipeline/board") });
    void qc.prefetchQuery({ queryKey: ["pipeline", "people"], queryFn: () => api("/api/pipeline") });
  }
}

export function AppShell() {
  const { user, logout, can } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [q, setQ] = useState("");

  useEffect(() => {
    if (!user) return;
    // Warm the most-used screens so nav does not sit on an empty main pane.
    prefetchRoute(qc, "/dashboard");
    prefetchRoute(qc, "/requirements");
    prefetchRoute(qc, "/profiles");
  }, [user, qc]);

  if (!user) return null;
  const username = user.email.replace("@ramp.local", "");

  return (
    <div className="app-bg min-h-screen">
      <CommandPalette />
      <div className="grid min-h-screen lg:grid-cols-[232px_1fr]">
        <aside className="hidden border-r border-[var(--line)] bg-[var(--bg-muted)] lg:flex lg:flex-col" style={{ height: "100vh", position: "sticky", top: 0 }}>
          <div className="shrink-0 px-6 py-6">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--ink-faint)]">RAMP</div>
            <div className="mt-0.5 text-[17px] font-semibold text-[var(--ink)]" style={{ letterSpacing: "-0.022em" }}>
              Resource Matching
            </div>
          </div>
          <nav className="flex flex-col gap-4 overflow-y-auto px-2 pb-4" style={{ flex: "1 1 0", minHeight: 0 }}>
            {SECTIONS.map((s) => (
              <div key={s.title}>
                <div className="px-3 pb-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--ink)]">{s.title}</div>
                <div className="flex flex-col gap-0.5">
                  {s.links
                    .filter((l) => !l.perm || can(l.perm))
                    .map((l) => (
                      <NavLink
                        key={l.to}
                        to={l.to}
                        onMouseEnter={() => prefetchRoute(qc, l.to)}
                        onFocus={() => prefetchRoute(qc, l.to)}
                        className={({ isActive }) =>
                          `rounded-lg px-3 py-2 text-[13px] font-medium transition-colors ${
                            isActive ? "bg-white text-[var(--ink)] shadow-[var(--shadow-sm)]" : "text-[var(--ink-muted)] hover:bg-white/60 hover:text-[var(--ink)]"
                          }`
                        }
                      >
                        {l.label}
                      </NavLink>
                    ))}
                </div>
              </div>
            ))}
          </nav>
          <div className="shrink-0 border-t border-[var(--line)] px-4 py-4">
            <div className="flex items-center gap-3">
              <Avatar name={user.name} size={36} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-semibold">{user.name}</div>
                <div className="truncate text-[11px] text-[var(--ink-muted)]">
                  {ROLE_LABELS[user.role]} · @{username}
                </div>
              </div>
              <button
                type="button"
                title="Sign out"
                onClick={async () => {
                  await logout();
                  nav("/login");
                }}
                className="shrink-0 rounded-md p-1.5 text-[var(--ink-muted)] transition-colors hover:bg-white hover:text-[var(--ink)]"
              >
                <LogOut size={14} />
              </button>
            </div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-col">
          <div className="sticky top-0 z-30">
            <header className="flex items-center gap-4 border-b border-[var(--line)] bg-white/80 px-8 py-3 backdrop-blur-xl">
              <div className="text-[13px] font-medium text-[var(--ink-muted)]">Resource management operations</div>
              <QuarterSwitch />
              <div className="flex-1" />
              <form
                className="hidden w-[420px] items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--bg-muted)] px-3 py-1.5 md:flex"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (q.trim()) nav(`/ask?q=${encodeURIComponent(q.trim())}`);
                  setQ("");
                }}
              >
                <Sparkles size={14} className="text-[var(--accent)]" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Ask: exact profiles for RGS 4519209…"
                  className="w-full bg-transparent text-[13px] outline-none placeholder:text-[var(--ink-faint)]"
                />
              </form>
              <button onClick={openPalette} className="flex items-center gap-2 rounded-lg border border-[var(--line)] px-2.5 py-1.5 text-[12px] text-[var(--ink-muted)] hover:bg-[var(--bg-muted)]">
                <Search size={13} /> Search <kbd className="font-mono text-[10px]">⌘K</kbd>
              </button>
            </header>
            <MatchingProgressHeaderStrip />
          </div>
          <main className="flex-1 px-8 py-8">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
