import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  FolderKanban,
  Film,
  Sparkles,
  Download,
  Settings,
  LogOut,
  Scissors,
} from 'lucide-react';
import { useAuthStore } from '../stores/authStore';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/projects', label: 'My Projects', icon: FolderKanban },
  { to: '/media', label: 'Media Library', icon: Film },
  { to: '/shorts', label: 'AI Shorts Studio', icon: Sparkles },
  { to: '/exports', label: 'Recent Exports', icon: Download },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function AppLayout() {
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="flex h-screen overflow-hidden bg-studio-bg text-studio-text">
      <aside className="w-60 shrink-0 border-r border-studio-border bg-studio-panel flex flex-col">
        <div className="h-14 px-4 flex items-center gap-2.5 border-b border-studio-border">
          <div className="w-8 h-8 rounded-lg bg-studio-accent/20 border border-studio-accent/40 flex items-center justify-center text-studio-accent">
            <Scissors className="w-4 h-4" />
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold tracking-wide">CUTCRAFT AI</div>
            <div className="text-[10px] text-studio-muted">AI-Native NLE Studio</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors ${
                  isActive
                    ? 'bg-studio-accent/15 text-white border border-studio-accent/30'
                    : 'text-studio-muted hover:text-studio-text hover:bg-studio-hover border border-transparent'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="p-3 border-t border-studio-border">
          <div className="flex items-center justify-between gap-2 px-2 py-1.5">
            <div className="min-w-0">
              <div className="text-xs font-medium truncate">{user?.name || 'Creator'}</div>
              <div className="text-[11px] text-studio-muted truncate">{user?.email}</div>
            </div>
            <button
              onClick={handleLogout}
              title="Sign out"
              className="p-1.5 rounded-md text-studio-muted hover:text-studio-danger hover:bg-studio-hover transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      <main className="flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  );
}
