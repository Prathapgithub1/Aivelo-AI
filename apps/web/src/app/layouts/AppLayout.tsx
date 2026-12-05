import { Film, LayoutDashboard, PlusCircle, CalendarClock } from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/create', label: 'Create Video', icon: PlusCircle },
  { to: '/projects', label: 'Projects', icon: Film },
  { to: '/scheduled', label: 'Scheduled (Phase 2)', icon: CalendarClock },
] as const;

export function AppLayout() {
  return (
    <div className="min-h-screen bg-[#F7F6F2] text-[#202033]">
      <header className="border-b border-[#202033]/10 bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#7167F5] text-sm font-bold text-white">
              A
            </div>
            <span className="text-lg font-semibold tracking-tight">Aivelo</span>
          </div>
          <nav className="flex items-center gap-1">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                className={({ isActive }) =>
                  `flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[#EEECFF] text-[#7167F5]'
                      : 'text-[#202033]/75 hover:bg-[#F7F6F2] hover:text-[#202033]'
                  }`
                }
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-8">
        <Outlet />
      </main>
    </div>
  );
}
