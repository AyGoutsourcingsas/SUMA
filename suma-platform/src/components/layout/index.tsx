// ============================================================
// SUMA Platform — Layout público
// ============================================================
import { Outlet, Link, useLocation } from 'react-router-dom';
import { useState, useEffect, useRef } from 'react';
import { Menu, X, Moon, Sun } from 'lucide-react';
import { Logo, Button } from '@/components/ui';
import { useAppStore } from '@/store/AppStore';
import { BRAND } from '@/config/brand';

const NAV_LINKS = [
  { label: 'Inicio', href: '/' },
  { label: 'Servicios', href: '/servicios' },
  { label: 'Precios', href: '/precios' },
  { label: 'Nosotros', href: '/nosotros' },
  { label: 'Contacto', href: '/contacto' },
];

function PublicHeader() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { state, dispatch } = useAppStore();
  const location = useLocation();

  const toggleTheme = () => {
    dispatch({ type: 'SET_THEME', payload: state.theme === 'dark' ? 'light' : 'dark' });
  };

  return (
    <header className="sticky top-0 z-40 bg-white/90 dark:bg-ink-800/90 backdrop-blur-md border-b border-gray-200 dark:border-ink-border">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <Link to="/">
            <Logo size="md" />
          </Link>

          {/* Nav desktop */}
          <nav className="hidden md:flex items-center gap-6">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                to={link.href}
                className={`text-sm font-medium transition-colors ${
                  location.pathname === link.href
                    ? 'text-suma-600 dark:text-suma-400'
                    : 'text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white'
                }`}
              >
                {link.label}
              </Link>
            ))}
          </nav>

          {/* Actions */}
          <div className="flex items-center gap-3">
            <button
              onClick={toggleTheme}
              className="p-2 rounded-lg text-gray-500 hover:text-gray-900 hover:bg-gray-100 dark:hover:text-white dark:hover:bg-gray-800 transition-colors"
            >
              {state.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <Link to="/login">
              <Button variant="ghost" size="sm">Ingresar</Button>
            </Link>
            <Link to="/precios" className="hidden md:block">
              <Button size="sm">Contratar</Button>
            </Link>

            {/* Mobile toggle */}
            <button
              className="md:hidden p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"
              onClick={() => setMobileOpen(!mobileOpen)}
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile menu */}
        {mobileOpen && (
          <div className="md:hidden border-t border-gray-200 dark:border-gray-800 py-4 space-y-1">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                to={link.href}
                onClick={() => setMobileOpen(false)}
                className="block px-3 py-2 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
              >
                {link.label}
              </Link>
            ))}
            <div className="pt-2 border-t border-gray-100 dark:border-gray-800">
              <Link to="/precios">
                <Button className="w-full" size="sm">Contratar módulos</Button>
              </Link>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}

function PublicFooter() {
  return (
    <footer className="bg-gray-900 dark:bg-gray-950 text-gray-400 mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
          <div>
            <div className="flex items-center gap-2 mb-3">
              <div className="w-8 h-8 bg-suma-600 rounded-lg flex items-center justify-center">
                <span className="text-white font-bold text-sm">S</span>
              </div>
              <span className="text-white font-bold text-lg">SUMA</span>
            </div>
            <p className="text-sm">{BRAND.tagline}</p>
          </div>
          <div>
            <h4 className="text-white font-semibold mb-3 text-sm">Plataforma</h4>
            <ul className="space-y-2 text-sm">
              {['RRHH', 'Productividad', 'Inventarios', 'Costos', 'Ventas'].map((m) => (
                <li key={m}>
                  <Link to="/servicios" className="hover:text-white transition-colors">{m}</Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="text-white font-semibold mb-3 text-sm">Empresa</h4>
            <ul className="space-y-2 text-sm">
              {[
                { label: 'Nosotros', href: '/nosotros' },
                { label: 'Precios', href: '/precios' },
                { label: 'Contacto', href: '/contacto' },
              ].map((l) => (
                <li key={l.href}>
                  <Link to={l.href} className="hover:text-white transition-colors">{l.label}</Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="text-white font-semibold mb-3 text-sm">Contacto</h4>
            <ul className="space-y-2 text-sm">
              <li>{BRAND.email}</li>
              <li>{BRAND.phone}</li>
              <li>Colombia</li>
            </ul>
          </div>
        </div>
        <div className="mt-8 pt-8 border-t border-gray-800 text-center text-xs">
          © {new Date().getFullYear()} SUMA Plataforma. Todos los derechos reservados.
          Hecho con ❤️ en Colombia.
        </div>
      </div>
    </footer>
  );
}

export function PublicLayout() {
  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-ink">
      <PublicHeader />
      <main className="flex-1">
        <Outlet />
      </main>
      <PublicFooter />
    </div>
  );
}

// ─────────────────────────────────────────
// Portal Layout (autenticado)
// ─────────────────────────────────────────
import {
  LayoutDashboard, Users, CheckSquare, ListChecks, Wallet,
  Calculator, TrendingUp, Settings, ShieldCheck, Building,
  LogOut, Bell, Building2, CreditCard, Inbox, ChevronDown, User as UserIcon,
} from 'lucide-react';
import { useAppStore as _useAppStore, useIsSuperAdmin, useCanManageCompany, useRoleLabel } from '@/store/AppStore';
import { signOut, listCompanies } from '@/services/auth';
import { useNavigate } from 'react-router-dom';
import type { Company } from '@/types/domain';

// ── Definición de la navegación del portal ──────────────────
// Los "módulos" se muestran según contratación (o todos, si es superadmin).
// Las "herramientas" (seguridad, empresas/usuarios) dependen del rol.
interface NavModule {
  key: string;          // id de módulo (para gating por contratación)
  href: string;
  label: string;
  icon: React.ReactNode;
}

// Módulos operativos de SUMA — orden alfabético A-Z para uniformidad.
const PORTAL_MODULES: NavModule[] = [
  { key: 'costos-inventario', href: '/portal/modulos/costos-inventario',  label: 'Costos e Inventario', icon: <Calculator className="w-5 h-5" /> },
  { key: 'nomina',            href: '/portal/modulos/nomina',             label: 'Nómina',              icon: <Wallet className="w-5 h-5" /> },
  { key: 'productividad',     href: '/portal/modulos/productividad',      label: 'Productividad',       icon: <CheckSquare className="w-5 h-5" /> },
  { key: 'rrhh',              href: '/portal/modulos/rrhh',               label: 'RRHH',                icon: <Users className="w-5 h-5" /> },
  { key: 'tareas',            href: '/portal/modulos/tareas',             label: 'Tareas',              icon: <ListChecks className="w-5 h-5" /> },
  { key: 'ventas',            href: '/portal/modulos/ventas',             label: 'Ventas',              icon: <TrendingUp className="w-5 h-5" /> },
];

// Qué módulos contratados "encienden" cada entrada del menú.
// (costos-inventario se enciende si tiene costos O inventarios)
const MODULE_GATE: Record<string, string[]> = {
  tareas: ['tareas', 'productividad'],
  productividad: ['productividad'],
  nomina: ['nomina', 'rrhh'],
  rrhh: ['rrhh'],
  'costos-inventario': ['costos', 'inventarios'],
  ventas: ['ventas'],
};

export function PortalLayout() {
  const { state, dispatch } = _useAppStore();
  const navigate = useNavigate();
  const location = useLocation();
  const isSuperAdmin = useIsSuperAdmin();
  const canManageCompany = useCanManageCompany();
  const roleLabel = useRoleLabel();
  const [sidebarOpen, setSidebarOpen] = useState(true);

  // Módulos contratados activos (o en prueba) de la empresa.
  const activeKeys = new Set<string>(
    state.modules.filter((m) => m.status === 'activo' || m.status === 'en_prueba').map((m) => String(m.module_id)),
  );

  // Superadmin: ve TODOS los módulos (revisión/QA). Resto: solo los que
  // enciende algún módulo contratado (según MODULE_GATE).
  const navModules = isSuperAdmin
    ? PORTAL_MODULES
    : PORTAL_MODULES.filter((m) => (MODULE_GATE[m.key] ?? [m.key]).some((k) => activeKeys.has(k)));

  const handleSignOut = async () => {
    await signOut();
    dispatch({ type: 'RESET' });
    navigate('/login');
  };

  const toggleTheme = () => {
    dispatch({ type: 'SET_THEME', payload: state.theme === 'dark' ? 'light' : 'dark' });
  };

  return (
    <div className="flex h-screen bg-gray-50 dark:bg-ink overflow-hidden">
      {/* Sidebar */}
      <aside
        className={`${sidebarOpen ? 'w-64' : 'w-16'} flex-shrink-0 bg-white dark:bg-ink-800 border-r border-gray-200 dark:border-ink-border flex flex-col transition-all duration-200`}
      >
        {/* Logo */}
        <div className="h-16 flex items-center px-4 border-b border-gray-200 dark:border-ink-border">
          {sidebarOpen ? (
            <Logo size="sm" />
          ) : (
            <div className="w-8 h-8 bg-suma-600 rounded-lg flex items-center justify-center mx-auto">
              <span className="text-white font-bold text-sm">S</span>
            </div>
          )}
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto py-4 px-2 space-y-1">
          <NavItem
            href="/portal"
            icon={<LayoutDashboard className="w-5 h-5" />}
            label="Inicio"
            collapsed={!sidebarOpen}
            active={location.pathname === '/portal'}
          />

          {/* ── Módulos operativos ── */}
          {navModules.length > 0 && (
            <>
              {sidebarOpen && (
                <p className="text-[11px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider px-3 pt-5 pb-1">
                  {isSuperAdmin ? 'Módulos · Revisión SUMA' : 'Módulos'}
                </p>
              )}
              {navModules.map((mod) => (
                <NavItem
                  key={mod.key}
                  href={mod.href}
                  icon={mod.icon}
                  label={mod.label}
                  collapsed={!sidebarOpen}
                  active={location.pathname.startsWith(mod.href)}
                />
              ))}
            </>
          )}

          {/* ── Administración (superadmin) ── */}
          {isSuperAdmin && (
            <>
              {sidebarOpen && (
                <p className="text-[11px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider px-3 pt-5 pb-1">
                  Administración
                </p>
              )}
              <NavItem
                href="/ops"
                icon={<Building className="w-5 h-5" />}
                label="Empresas y usuarios"
                collapsed={!sidebarOpen}
                active={location.pathname === '/ops'}
              />
              <NavItem
                href="/ops/solicitudes"
                icon={<Inbox className="w-5 h-5" />}
                label="Solicitudes"
                collapsed={!sidebarOpen}
                active={location.pathname.startsWith('/ops/solicitudes')}
              />
              <NavItem
                href="/portal/modulos/cobros"
                icon={<CreditCard className="w-5 h-5" />}
                label="Cobros"
                collapsed={!sidebarOpen}
                active={location.pathname.startsWith('/portal/modulos/cobros')}
              />
            </>
          )}

          {/* ── Empresa / cuenta ── */}
          {sidebarOpen && (
            <p className="text-[11px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider px-3 pt-5 pb-1">
              Empresa
            </p>
          )}
          <NavItem
            href="/portal/configuracion"
            icon={<Settings className="w-5 h-5" />}
            label="Configuración"
            collapsed={!sidebarOpen}
            active={location.pathname === '/portal/configuracion'}
          />
          {canManageCompany && (
            <NavItem
              href="/portal/seguridad"
              icon={<ShieldCheck className="w-5 h-5" />}
              label="Seguridad"
              collapsed={!sidebarOpen}
              active={location.pathname === '/portal/seguridad'}
            />
          )}
        </nav>

        {/* Footer sidebar */}
        <div className="border-t border-gray-200 dark:border-ink-border p-3 space-y-1">
          {sidebarOpen && state.company && (
            <div className="flex items-center gap-2 px-2 py-1.5 mb-1">
              <Building2 className="w-4 h-4 text-gray-400 flex-shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-gray-700 dark:text-gray-300 truncate">
                  {state.company.commercial_name ?? state.company.name}
                </p>
                <p className="text-xs text-gray-400">{state.company.plan}</p>
              </div>
            </div>
          )}
          <button
            onClick={handleSignOut}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-950 transition-colors"
          >
            <LogOut className="w-4 h-4 flex-shrink-0" />
            {sidebarOpen && <span>Cerrar sesión</span>}
          </button>
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Top bar */}
        <header className="h-16 bg-white dark:bg-ink-800 border-b border-gray-200 dark:border-ink-border flex items-center px-4 gap-4 flex-shrink-0">
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          >
            <Menu className="w-5 h-5" />
          </button>

          {/* Selector de empresa activa (solo superadmin) */}
          {isSuperAdmin && <CompanySwitcher />}

          <div className="flex-1" />

          <button
            onClick={toggleTheme}
            className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          >
            {state.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <NotificationsMenu />

          {state.user && (
            <UserMenu
              name={state.user.name}
              roleLabel={roleLabel}
              onSignOut={handleSignOut}
              onNavigate={navigate}
            />
          )}
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

// Cierra un menú al hacer clic fuera o presionar Escape.
function useClickOutside(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return ref;
}

// Campana de notificaciones. Hoy no hay feed de notificaciones real, así que
// muestra un panel vacío con un mensaje claro (antes el botón no hacía nada).
function NotificationsMenu() {
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(() => setOpen(false));
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-gray-800 dark:hover:text-white transition-colors relative"
        title="Notificaciones"
      >
        <Bell className="w-4 h-4" />
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-72 bg-white dark:bg-ink-800 border border-gray-200 dark:border-ink-border rounded-xl shadow-pop z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 dark:border-ink-border">
            <p className="text-sm font-semibold text-gray-900 dark:text-white">Notificaciones</p>
          </div>
          <div className="px-4 py-8 text-center">
            <Bell className="w-8 h-8 text-gray-300 dark:text-gray-600 mx-auto mb-2" />
            <p className="text-sm text-gray-500 dark:text-gray-400">No tienes notificaciones por ahora.</p>
          </div>
        </div>
      )}
    </div>
  );
}

// Menú del usuario. Antes solo mostraba nombre y cargo sin desplegar nada.
// Ahora abre un menú con Configuración, Seguridad y Cerrar sesión.
function UserMenu({
  name, roleLabel, onSignOut, onNavigate,
}: {
  name: string;
  roleLabel: string;
  onSignOut: () => void;
  onNavigate: (to: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(() => setOpen(false));
  const go = (to: string) => { setOpen(false); onNavigate(to); };
  return (
    <div className="relative pl-3 border-l border-gray-200 dark:border-ink-border" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-lg px-1 py-1 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
      >
        <div className="w-8 h-8 rounded-full bg-suma-600 flex items-center justify-center">
          <span className="text-white text-sm font-semibold">{name?.charAt(0).toUpperCase()}</span>
        </div>
        <div className="hidden md:block text-left">
          <p className="text-sm font-semibold text-gray-900 dark:text-white leading-tight">{name}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400">{roleLabel}</p>
        </div>
        <ChevronDown className="w-4 h-4 text-gray-400 hidden md:block" />
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-56 bg-white dark:bg-ink-800 border border-gray-200 dark:border-ink-border rounded-xl shadow-pop z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 dark:border-ink-border md:hidden">
            <p className="text-sm font-semibold text-gray-900 dark:text-white">{name}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">{roleLabel}</p>
          </div>
          <button onClick={() => go('/portal/configuracion')}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors">
            <UserIcon className="w-4 h-4 text-gray-400" /> Configuración
          </button>
          <button onClick={() => go('/portal/seguridad')}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors">
            <ShieldCheck className="w-4 h-4 text-gray-400" /> Seguridad
          </button>
          <div className="border-t border-gray-100 dark:border-ink-border">
            <button onClick={() => { setOpen(false); onSignOut(); }}
              className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-950 transition-colors">
              <LogOut className="w-4 h-4" /> Cerrar sesión
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function NavItem({
  href,
  icon,
  label,
  collapsed,
  active,
}: {
  href: string;
  icon: React.ReactNode;
  label: string;
  collapsed: boolean;
  active: boolean;
}) {
  return (
    <Link
      to={href}
      title={collapsed ? label : undefined}
      className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
        active
          ? 'bg-suma-50 dark:bg-suma-950 text-suma-700 dark:text-suma-300'
          : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white'
      }`}
    >
      <span className="flex-shrink-0">{icon}</span>
      {!collapsed && <span className="truncate">{label}</span>}
    </Link>
  );
}

// ─────────────────────────────────────────
// Selector de empresa activa (solo superadmin)
// El superadmin no tiene empresa propia: elige en cuál trabajar.
// Guarda la elección en el AppStore (state.company) y en localStorage.
// ─────────────────────────────────────────
function CompanySwitcher() {
  const { state, dispatch } = _useAppStore();
  const [companies, setCompanies] = useState<Company[]>([]);

  useEffect(() => {
    let cancelled = false;
    listCompanies().then((list) => {
      if (cancelled) return;
      setCompanies(list);
      // Restaurar la última empresa elegida si no hay una activa
      if (!state.company && list.length > 0) {
        const savedId = localStorage.getItem('suma-active-company');
        const chosen = list.find((c) => c.id === savedId) ?? list[0];
        localStorage.setItem('suma-active-company', chosen.id); // persistir siempre
        dispatch({ type: 'SET_COMPANY', payload: chosen });
      } else if (state.company) {
        // asegurar que localStorage refleje la empresa activa
        localStorage.setItem('suma-active-company', state.company.id);
      }
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (companies.length === 0) return null;

  return (
    <div className="flex items-center gap-2">
      <Building2 className="w-4 h-4 text-suma-500" />
      <select
        value={state.company?.id ?? ''}
        onChange={(e) => {
          const c = companies.find((x) => x.id === e.target.value) ?? null;
          if (c) localStorage.setItem('suma-active-company', c.id);
          dispatch({ type: 'SET_COMPANY', payload: c });
        }}
        className="max-w-[200px] px-2 py-1.5 rounded-lg border border-suma-300 dark:border-suma-700 text-sm bg-suma-50 dark:bg-suma-950 text-suma-800 dark:text-suma-200 font-medium focus:outline-none focus:ring-2 focus:ring-suma-500"
        title="Empresa activa (superadmin)"
      >
        {companies.map((c) => (
          <option key={c.id} value={c.id}>{c.commercial_name ?? c.name}</option>
        ))}
      </select>
    </div>
  );
}
