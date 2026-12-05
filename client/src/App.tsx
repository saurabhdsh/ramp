import { useEffect } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./stores/auth";
import { LoginPage } from "./pages/LoginPage";
import { AppShell } from "./layouts/AppShell";
import { DashboardPage } from "./pages/dashboard";
import { AskPage } from "./pages/ask";
import { RequirementDetailPage, RequirementsPage } from "./pages/requirements";
import { PipelinePage, ProfileDetailPage, ProfilesPage } from "./pages/profiles";
import { AllocationPage, ImportsPage, InsightsPage } from "./pages/operations";
import { AuditPage, SettingsPage, TaxonomyPage, UsersPage } from "./pages/admin";

function Gate({ children, perm }: { children: React.ReactNode; perm?: string }) {
  const { user, booted, can } = useAuth();
  // Cached sessions boot instantly; only first-ever visits without a cache see this briefly.
  if (!booted) {
    return (
      <div className="grid min-h-screen place-items-center bg-[var(--bg)] text-sm text-[var(--ink-muted)]">
        <div className="text-center">
          <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--ink-faint)]">RAMP</div>
          <div className="mt-2">Signing you in…</div>
        </div>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (perm && !can(perm)) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

export default function App() {
  const hydrate = useAuth((s) => s.hydrate);
  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <Gate>
            <AppShell />
          </Gate>
        }
      >
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/ask" element={<AskPage />} />
        <Route path="/requirements" element={<RequirementsPage />} />
        <Route path="/requirements/:id" element={<RequirementDetailPage />} />
        <Route path="/profiles" element={<ProfilesPage />} />
        <Route path="/profiles/:id" element={<ProfileDetailPage />} />
        <Route path="/pipeline" element={<PipelinePage />} />
        <Route path="/allocation" element={<Gate perm="allocation:run"><AllocationPage /></Gate>} />
        <Route path="/insights" element={<InsightsPage />} />
        <Route path="/taxonomy" element={<TaxonomyPage />} />
        <Route path="/imports" element={<Gate perm="import:write"><ImportsPage /></Gate>} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/audit" element={<Gate perm="audit:read"><AuditPage /></Gate>} />
        <Route path="/users" element={<Gate perm="user:manage"><UsersPage /></Gate>} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
