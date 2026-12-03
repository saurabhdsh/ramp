import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { LogOut, Search, Sparkles } from "lucide-react";
import { useState } from "react";
import { CommandPalette, openPalette } from "./CommandPalette";
import { useAuth, type Role } from "../stores/auth";
import { Avatar } from "../components/ui";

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

export function AppShell() {
  const { user, logout, can } = useAuth();
  const nav = useNavigate();
  const [q, setQ] = useState("");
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
                <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--ink-faint)]">{s.title}</div>
                <div className="flex flex-col gap-0.5">
                  {s.links
                    .filter((l) => !l.perm || can(l.perm))
                    .map((l) => (
                      <NavLink
                        key={l.to}
                        to={l.to}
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
          <header className="sticky top-0 z-30 flex items-center gap-4 border-b border-[var(--line)] bg-white/80 px-8 py-3 backdrop-blur-xl">
            <div className="text-[13px] font-medium text-[var(--ink-muted)]">Resource management operations</div>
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
          <main className="flex-1 px-8 py-8">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
