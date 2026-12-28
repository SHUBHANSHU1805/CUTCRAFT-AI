import { useEffect, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuthStore } from './stores/authStore';
import { AppLayout } from './components/AppLayout';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { EditorPage } from './pages/EditorPage';
import { ModulePlaceholderPage } from './pages/ModulePlaceholderPage';
import { MediaLibraryPage } from './pages/MediaLibraryPage';
import { ExportsPage } from './pages/ExportsPage';

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, initialized } = useAuthStore();
  if (!initialized) {
    return (
      <div className="min-h-screen bg-studio-bg flex items-center justify-center text-sm text-studio-muted">
        Initializing CUTCRAFT AI...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

export function App() {
  const hydrate = useAuthStore((s) => s.hydrate);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />

        <Route
          path="/editor/:projectId"
          element={
            <RequireAuth>
              <EditorPage />
            </RequireAuth>
          }
        />

        <Route
          element={
            <RequireAuth>
              <AppLayout />
            </RequireAuth>
          }
        >
          <Route path="/dashboard" element={<DashboardPage title="Dashboard" />} />
          <Route path="/projects" element={<DashboardPage title="My Projects" />} />
          <Route path="/media" element={<MediaLibraryPage />} />
          <Route path="/shorts" element={<ModulePlaceholderPage section="shorts" />} />
          <Route path="/exports" element={<ExportsPage />} />
          <Route path="/settings" element={<ModulePlaceholderPage section="settings" />} />
        </Route>

        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
