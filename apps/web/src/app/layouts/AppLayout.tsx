import {
  Bell,
  CalendarClock,
  ChevronDown,
  FolderKanban,
  Globe,
  Instagram,
  LayoutGrid,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { InstagramConnectionStatus } from '@aivelo/shared';
import { useState, type FormEvent } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AiveloLogo } from '@/components/ui/AiveloLogo';
import { useSession } from '@/features/auth/hooks/useSession';
import { getInstagramConnection } from '@/services/instagram';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutGrid },
  { to: '/projects', label: 'My Projects', icon: FolderKanban },
  { to: '/scheduled', label: 'Scheduled', icon: CalendarClock },
  { to: '/instagram', label: 'Published', icon: Globe },
  { to: '/create', label: 'Create Video', icon: Sparkles },
] as const;

function getInitials(name?: string | null, email?: string | null): string {
  const source = name?.trim() || email?.trim() || 'C';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0]}${parts[1]![0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function AppLayout() {
  const { user, signOut, isSigningOut } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const isIdeaScreen =
    location.pathname === '/create' ||
    /^\/projects\/[^/]+\/(notes|storyboard|generation|preview)$/.test(location.pathname);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [headerSearch, setHeaderSearch] = useState('');

  const igQuery = useQuery({
    queryKey: ['instagram-connection'],
    queryFn: getInstagramConnection,
    retry: false,
  });
  const igConn = igQuery.data;
  const igStatus = igConn?.status ?? InstagramConnectionStatus.DISCONNECTED;
  const igConnected = igStatus === InstagramConnectionStatus.CONNECTED;
  const igNeedsAttention =
    igStatus === InstagramConnectionStatus.EXPIRED ||
    igStatus === InstagramConnectionStatus.INELIGIBLE;
  const igStatusLabel = igConnected
    ? 'Connected'
    : igStatus === InstagramConnectionStatus.EXPIRED
      ? 'Reconnect required'
      : igStatus === InstagramConnectionStatus.INELIGIBLE
        ? 'Account ineligible'
        : 'Not connected · Connect';

  const handleHeaderSearch = (event: FormEvent) => {
    event.preventDefault();
    const query = headerSearch.trim();
    if (query) {
      navigate(`/?q=${encodeURIComponent(query)}`);
    } else {
      navigate('/');
    }
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col justify-between bg-white px-3.5 py-4">
      <div className="space-y-6">
        {/* Brand header */}
        <div className="flex items-center justify-between px-1.5">
          <Link to="/" className="flex items-center gap-2.5" onClick={() => setSidebarOpen(false)}>
            <AiveloLogo variant="light" size={32} className="shrink-0" />
            <span className="text-lg font-bold tracking-tight text-aivelo-ink">Aivelo</span>
            <span className="rounded-md bg-aivelo-bg px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-aivelo-muted">
              Studio V1
            </span>
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
            className="rounded-lg p-1 text-aivelo-muted hover:bg-aivelo-bg lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation links */}
        <nav className="space-y-1" aria-label="Primary navigation">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
                  isActive
                    ? 'bg-aivelo-lavender font-semibold text-aivelo-primary'
                    : 'font-medium text-aivelo-ink/75 hover:bg-aivelo-bg hover:text-aivelo-ink'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        {/* Compact Instagram connection chip */}
        <Link
          to="/settings"
          onClick={() => setSidebarOpen(false)}
          className="block rounded-xl border border-aivelo-hairline bg-[#FCFCFD] p-3 transition-colors hover:border-aivelo-active-border hover:bg-aivelo-bg/50"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-aivelo-ink">
            <Instagram className="h-3.5 w-3.5 text-aivelo-primary" aria-hidden="true" />
            <span className="truncate">
              {igConnected && igConn?.igUsername ? `@${igConn.igUsername}` : 'Instagram'}
            </span>
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-aivelo-muted">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                igConnected
                  ? 'bg-emerald-500'
                  : igNeedsAttention
                    ? 'bg-amber-500'
                    : 'bg-aivelo-muted/60'
              }`}
              aria-hidden="true"
            />
            <span>{igStatusLabel}</span>
          </div>
        </Link>
      </div>

      {/* Bottom settings & user profile */}
      <div className="space-y-2 border-t border-aivelo-hairline pt-3">
        <NavLink
          to="/settings"
          onClick={() => setSidebarOpen(false)}
          className={({ isActive }) =>
            `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
              isActive
                ? 'bg-aivelo-lavender font-semibold text-aivelo-primary'
                : 'font-medium text-aivelo-ink/75 hover:bg-aivelo-bg hover:text-aivelo-ink'
            }`
          }
        >
          <Settings className="h-4 w-4" aria-hidden="true" />
          <span>Settings</span>
        </NavLink>

        <div className="relative">
          <button
            type="button"
            onClick={() => setProfileMenuOpen((open) => !open)}
            className="flex w-full items-center justify-between gap-2 rounded-xl bg-aivelo-lavender/75 px-2.5 py-2 text-left transition-colors hover:bg-aivelo-lavender"
            aria-expanded={profileMenuOpen}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-aivelo-primary text-xs font-semibold text-white">
                {getInitials(user?.name, user?.email)}
              </div>
              <div className="min-w-0 leading-tight">
                <div className="truncate text-xs font-semibold text-aivelo-ink">
                  {user?.name || 'Creator'}
                </div>
                <div className="truncate text-[11px] text-aivelo-muted">
                  {user?.email || 'Creator'}
                </div>
              </div>
            </div>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-aivelo-muted" aria-hidden="true" />
          </button>

          {profileMenuOpen ? (
            <div className="absolute bottom-full left-0 right-0 z-20 mb-2 rounded-xl border border-aivelo-hairline bg-white p-1.5 shadow-lg">
              <div className="border-b border-aivelo-hairline px-2.5 py-1.5 text-[11px] text-aivelo-muted">
                Signed in as <span className="font-medium text-aivelo-ink">{user?.email}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen(false);
                  void signOut();
                }}
                disabled={isSigningOut}
                className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 disabled:opacity-60"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isSigningOut ? 'Signing out…' : 'Sign out'}</span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-aivelo-bg text-aivelo-ink">
      {/* Desktop sidebar */}
      <aside className="hidden w-[228px] shrink-0 border-r border-aivelo-hairline bg-white lg:sticky lg:top-0 lg:block lg:h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile drawer */}
      {sidebarOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-aivelo-ink/30 backdrop-blur-[1px]"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-50 w-[240px] max-w-[80vw] border-r border-aivelo-hairline bg-white shadow-xl">
            {renderSidebarContent()}
          </aside>
        </div>
      ) : null}

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-aivelo-hairline bg-white/95 backdrop-blur-sm">
          <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open navigation menu"
                className="rounded-lg border border-aivelo-hairline p-2 text-aivelo-ink hover:bg-aivelo-bg lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                {isIdeaScreen ? (
                  <div className="flex items-center gap-2 truncate text-xs text-aivelo-muted">
                    <span>Studio</span>
                    <span aria-hidden="true">/</span>
                    <span className="font-semibold text-aivelo-ink">Create Video</span>
                    <span className="hidden sm:inline" aria-hidden="true">
                      •
                    </span>
                    <span className="hidden truncate sm:inline">
                      Transform prompts &amp; scripts into ready-to-publish reels
                    </span>
                  </div>
                ) : (
                  <>
                    <div className="truncate text-sm font-semibold text-aivelo-ink sm:text-[15px]">
                      Your Creative Studio
                    </div>
                    <div className="hidden truncate text-xs text-aivelo-muted sm:block">
                      Turn your ideas into engaging educational videos.
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <form onSubmit={handleHeaderSearch} className="relative hidden md:block">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-aivelo-muted"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={headerSearch}
                  onChange={(e) => setHeaderSearch(e.target.value)}
                  placeholder="Quick search clips, topics..."
                  className="w-56 rounded-[10px] border border-aivelo-hairline bg-aivelo-bg/60 py-1.5 pl-8 pr-3 text-xs text-aivelo-ink placeholder:text-aivelo-muted transition-colors focus:border-aivelo-accent focus:bg-white focus:outline-none focus:ring-2 focus:ring-aivelo-accent/15 lg:w-64"
                />
              </form>

              <button
                type="button"
                aria-label="Notifications"
                title="No new notifications"
                className="relative flex h-9 w-9 items-center justify-center rounded-[10px] border border-aivelo-hairline bg-white text-aivelo-ink/70 transition-colors hover:bg-aivelo-bg hover:text-aivelo-ink"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
              </button>

              <Link
                to="/create"
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-aivelo-accent px-3.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-aivelo-accent-hover sm:text-[13px]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Create video</span>
              </Link>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
