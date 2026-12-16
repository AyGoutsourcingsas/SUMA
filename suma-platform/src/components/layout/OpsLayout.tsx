// ============================================================
// SUMA — Layout de la Consola SUMA (superadmin) con menú lateral
// Secciones: Empresas, Dashboard, Cobros/Tarifas, PQRS, Mis Tareas,
// Calendario, Solicitudes, Seguridad. Solo superadmin.
// ============================================================
import { Outlet, Link, useLocation, useNavigate, Navigate } from 'react-router-dom';
import { useState } from 'react';
import {
  Building, LayoutDashboard, Tag, LifeBuoy, ListChecks, CalendarDays,
  Inbox, ShieldCheck, LogOut, Menu, Sun, Moon, Users,
} from 'lucide-react';
import { Logo } from '@/components/ui';
import { useAppStore, useRoleLabel } from '@/store/AppStore';
import { signOut } from '@/services/auth';
import { NotificationsBell } from '@/components/ops/NotificationsBell';

interface NavItem { href: string; label: string; icon: React.ReactNode; exact?: boolean }

// Orden alfabético A-Z para uniformidad en toda la consola.
const NAV: NavItem[] = [
  { href: '/ops/calendario', label: 'Calendario', icon: <CalendarDays className="w-5 h-5" /> },
  { href: '/ops/dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-5 h-5" /> },
  { href: '/ops', label: 'Empresas y usuarios', icon: <Building className="w-5 h-5" />, exact: true },
  { href: '/ops/tareas', label: 'Mis tareas', icon: <ListChecks className="w-5 h-5" /> },
  { href: '/ops/pqrs', label: 'PQRS / Soporte', icon: <LifeBuoy className="w-5 h-5" /> },
  { href: '/ops/seguridad', label: 'Seguridad', icon: <ShieldCheck className="w-5 h-5" /> },
  { href: '/ops/solicitudes', label: 'Solicitudes de alta', icon: <Inbox className="w-5 h-5" /> },
  { href: '/ops/rrhh', label: 'Solicitudes RRHH', icon: <Users className="w-5 h-5" /> },
  { href: '/ops/tarifas', label: 'Tarifas y precios', icon: <Tag className="w-5 h-5" /> },
];

export default function OpsLayout() {
  const { state, dispatch } = useAppStore();
  const location = useLocation();
  const navigate = useNavigate();
  const roleLabel = useRoleLabel();
  const [open, setOpen] = useState(true);

  // Defensa en profundidad: si por cualquier vía llega aquí alguien que NO es
  // superadmin, no renderizamos la consola.
  const isSuper = state.user?.role === 'superadmin' || state.user?.role === 'super_admin';
  if (!isSuper) return <Navigate to="/portal" replace />;

  const isActive = (item: NavItem) =>
    item.exact ? location.pathname === item.href : location.pathname.startsWith(item.href);

  const handleSignOut = async () => { await signOut(); dispatch({ type: 'RESET' }); navigate('/login'); };
  const toggleTheme = () => dispatch({ type: 'SET_THEME', payload: state.theme === 'dark' ? 'light' : 'dark' });

  return (
    <div className="flex h-screen bg-gray-50 dark:bg-ink overflow-hidden">
      {/* Sidebar */}
      <aside className={`${open ? 'w-64' : 'w-16'} flex-shrink-0 bg-white dark:bg-ink-800 border-r border-gray-200 dark:border-ink-border flex flex-col transition-all duration-200`}>
        <div className="h-16 flex items-center px-4 border-b border-gray-200 dark:border-ink-border">
          {open ? <Logo size="sm" /> : (
            <div className="w-8 h-8 bg-suma-600 rounded-lg flex items-center justify-center mx-auto">
              <span className="text-white font-bold text-sm">S</span>
            </div>
          )}
        </div>
        <nav className="flex-1 overflow-y-auto py-4 px-2 space-y-1">
          {open && <p className="text-[11px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider px-3 pb-1">Consola SUMA</p>}
          {NAV.map((item) => (
            <Link key={item.href} to={item.href} title={!open ? item.label : undefined}
              className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                isActive(item)
                  ? 'bg-suma-50 dark:bg-suma-950 text-suma-700 dark:text-suma-300'
                  : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white'
              }`}>
              <span className="flex-shrink-0">{item.icon}</span>
              {open && <span className="truncate">{item.label}</span>}
            </Link>
          ))}
        </nav>
        <div className="border-t border-gray-200 dark:border-ink-border p-3">
          <button onClick={handleSignOut}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-950 transition-colors">
            <LogOut className="w-4 h-4 flex-shrink-0" />
            {open && <span>Cerrar sesión</span>}
          </button>
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="h-16 bg-white dark:bg-ink-800 border-b border-gray-200 dark:border-ink-border flex items-center px-4 gap-4 flex-shrink-0">
          <button onClick={() => setOpen(!open)} className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors">
            <Menu className="w-5 h-5" />
          </button>
          <div className="flex-1" />
          <button onClick={toggleTheme} className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors">
            {state.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <NotificationsBell />
          {state.user && (
            <div className="flex items-center gap-2 pl-3 border-l border-gray-200 dark:border-ink-border">
              <div className="w-8 h-8 rounded-full bg-suma-600 flex items-center justify-center">
                <span className="text-white text-sm font-semibold">{state.user.name?.charAt(0).toUpperCase()}</span>
              </div>
              <div className="hidden md:block">
                <p className="text-sm font-semibold text-gray-900 dark:text-white leading-tight">{state.user.name}</p>
                <p className="text-xs text-gray-500 dark:text-gray-400">{roleLabel}</p>
              </div>
            </div>
          )}
        </header>
        <main className="flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
