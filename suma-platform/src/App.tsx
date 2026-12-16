// ============================================================
// SUMA Platform — App.tsx — Router principal
// ============================================================
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useEffect } from 'react';
import { PublicLayout, PortalLayout } from '@/components/layout';
import { LoadingScreen } from '@/components/ui';
import { useAppStore } from '@/store/AppStore';
import { supabase } from '@/services/supabase';
import { getCurrentUser, getCurrentCompany, getCompanyModules } from '@/services/auth';
import { getAssuranceStatus } from '@/services/mfa';
import TwoFactorChallenge from '@/components/security/TwoFactorChallenge';

// Páginas públicas
import Home from '@/pages/public/Home';
import Services from '@/pages/public/Services';
import Pricing from '@/pages/public/Pricing';
import About from '@/pages/public/About';
import Contact from '@/pages/public/Contact';
import Login from '@/pages/public/Login';
import ResetPassword from '@/pages/public/ResetPassword';
import Checkout from '@/pages/public/Checkout';
import CheckoutSuccess from '@/pages/public/CheckoutSuccess';

// Portal
import PortalHome from '@/pages/portal/PortalHome';
import CompanySettings from '@/pages/portal/CompanySettings';
import SecurityPage from '@/pages/portal/SecurityPage';
import ModuleWorkspace from '@/pages/portal/ModuleWorkspace';

// Módulos específicos
import CostosModule from '@/pages/portal/modules/CostosModule';
import InventariosModule from '@/pages/portal/modules/InventariosModule';
import VentasModule from '@/pages/portal/modules/VentasModule';
import CostosInventarioWorkspace from '@/pages/portal/modules/CostosInventarioWorkspace';

// Ops (Consola SUMA)
import OpsLayout from '@/components/layout/OpsLayout';
import OpsConsole from '@/pages/ops/OpsConsole';
import AdminPanel from '@/pages/ops/AdminPanel';
import OpsDashboard from '@/pages/ops/OpsDashboard';
import OpsTarifas from '@/pages/ops/OpsTarifas';
import OpsPqrs from '@/pages/ops/OpsPqrs';
import OpsTareas from '@/pages/ops/OpsTareas';
import OpsCalendario from '@/pages/ops/OpsCalendario';
import OpsRrhh from '@/pages/ops/OpsRrhh';
import OpsSeguridad from '@/pages/ops/OpsSeguridad';

// Guard de ruta privada (portal de empresa).
function PrivateRoute({ children }: { children: React.ReactNode }) {
  const { state } = useAppStore();
  if (state.isLoading) return <LoadingScreen />;
  if (!state.user) return <Navigate to="/login" replace />;
  // El superadmin NO usa el portal de empresa: su lugar es la consola /ops.
  const isSuper = state.user.role === 'superadmin' || state.user.role === 'super_admin';
  if (isSuper) return <Navigate to="/ops" replace />;
  return <>{children}</>;
}

// Guard de la consola (/ops): SOLO superadmin. Un usuario cliente autenticado
// (owner/admin/editor/user/viewer) que navegue manualmente a /ops es redirigido
// a su portal. Primera línea de defensa; la RLS/endpoints son la segunda.
function OpsRoute({ children }: { children: React.ReactNode }) {
  const { state } = useAppStore();
  if (state.isLoading) return <LoadingScreen />;
  if (!state.user) return <Navigate to="/login" replace />;
  const isSuper = state.user.role === 'superadmin' || state.user.role === 'super_admin';
  if (!isSuper) return <Navigate to="/portal" replace />;
  return <>{children}</>;
}

export default function App() {
  const { state, dispatch } = useAppStore();

  // Inicializar sesión al montar
  useEffect(() => {
    const initSession = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const session = data?.session;

        if (session?.user) {
          try {
            // Si la sesión tiene 2FA pendiente (aal1 con factor activo),
            // bloqueamos el portal y pedimos el código (no cargamos datos).
            let needsStepUp = false;
            try {
              needsStepUp = (await getAssuranceStatus()).needsStepUp;
            } catch {
              needsStepUp = false;
            }
            if (needsStepUp) {
              dispatch({ type: 'SET_MFA_PENDING', payload: true });
            } else {
              const [user, company, modules] = await Promise.all([
                getCurrentUser(),
                getCurrentCompany(),
                getCompanyModules(),
              ]);
              dispatch({ type: 'SET_USER', payload: user });
              dispatch({ type: 'SET_COMPANY', payload: company });
              dispatch({ type: 'SET_MODULES', payload: modules });
            }
          } catch {
            dispatch({ type: 'RESET' });
          }
        }
      } catch (err) {
        console.warn('Error al verificar sesión:', err);
      } finally {
        dispatch({ type: 'SET_LOADING', payload: false });
      }
    };

    initSession();

    let subscription: { unsubscribe: () => void } | null = null;
    try {
      const res = supabase.auth.onAuthStateChange(
        async (event, session) => {
          // Importante: NO escuchamos MFA_CHALLENGE_VERIFIED aquí. Ese evento lo
          // maneja la pantalla de 2FA (onVerified). Re-evaluarlo aquí causaba una
          // carrera que devolvía al usuario al login tras poner el código.
          if (event === 'SIGNED_IN' && session) {
            try {
              // En login fresco: si la cuenta tiene 2FA, pedir el código antes del portal.
              let needsStepUp = false;
              try {
                needsStepUp = (await getAssuranceStatus()).needsStepUp;
              } catch {
                needsStepUp = false;
              }
              if (needsStepUp) {
                dispatch({ type: 'SET_MFA_PENDING', payload: true });
                return;
              }
              const [user, company, modules] = await Promise.all([
                getCurrentUser(),
                getCurrentCompany(),
                getCompanyModules(),
              ]);
              dispatch({ type: 'SET_MFA_PENDING', payload: false });
              dispatch({ type: 'SET_USER', payload: user });
              dispatch({ type: 'SET_COMPANY', payload: company });
              dispatch({ type: 'SET_MODULES', payload: modules });
            } catch {
              // fallback demo
            }
          } else if (event === 'SIGNED_OUT') {
            dispatch({ type: 'RESET' });
          }
        }
      );
      subscription = res.data?.subscription ?? null;
    } catch {
      // Ignorar si auth listener no está listo
    }

    return () => {
      subscription?.unsubscribe();
    };
  }, [dispatch]);

  if (state.isLoading) return <LoadingScreen />;

  // Puerta de 2FA: si la sesión está pendiente del segundo factor, no se
  // muestra el portal hasta que el usuario escriba el código.
  if (state.mfaPending) {
    return (
      <TwoFactorChallenge
        onVerified={async () => {
          // Tras verificar el 2FA, la sesión ya está en aal2. Cargamos el
          // usuario y SOLO si carga bien quitamos la puerta de 2FA. Si falla
          // la carga, dejamos la puerta puesta (no caer al login con user=null).
          try {
            const user = await getCurrentUser();
            if (!user) throw new Error('No se pudo cargar el perfil del usuario.');
            const [company, modules] = await Promise.all([getCurrentCompany(), getCompanyModules()]);
            dispatch({ type: 'SET_USER', payload: user });
            dispatch({ type: 'SET_COMPANY', payload: company });
            dispatch({ type: 'SET_MODULES', payload: modules });
            dispatch({ type: 'SET_MFA_PENDING', payload: false });
            // La puerta de 2FA se renderiza fuera del router y el usuario pudo
            // llegar aquí estando en /login. Si seguimos en una ruta pública
            // (login o raíz), lo mandamos a su destino: /ops el superadmin, el
            // portal los demás. Sin esto, el router muestra Login otra vez y
            // parece que "lo sacó a poner credenciales".
            const isSuper = user.role === 'superadmin' || user.role === 'super_admin';
            const dest = isSuper ? '/ops' : '/portal';
            // Navegación real a la ruta destino (replace recarga la vista en esa
            // ruta; replaceState no dispara el router). Así el superadmin llega
            // a su consola /ops y no al portal general.
            window.location.replace(dest);
          } catch (e) {
            // Mantener la puerta; el reto mostrará que algo falló al cargar.
            throw e;
          }
        }}
        onCancel={() => dispatch({ type: 'RESET' })}
      />
    );
  }

  return (
    <BrowserRouter>
      <Routes>
        {/* ─── Rutas Públicas ─── */}
        <Route element={<PublicLayout />}>
          <Route path="/" element={<Home />} />
          <Route path="/servicios" element={<Services />} />
          <Route path="/precios" element={<Pricing />} />
          <Route path="/nosotros" element={<About />} />
          <Route path="/contacto" element={<Contact />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/checkout/exito" element={<CheckoutSuccess />} />
          <Route path="/login" element={<Login />} />
        </Route>

        {/* Restablecer contraseña (pantalla completa, fuera del layout público) */}
        <Route path="/recuperar-clave" element={<ResetPassword />} />

        {/* ─── Portal (autenticado) ─── */}
        <Route
          path="/portal"
          element={
            <PrivateRoute>
              <PortalLayout />
            </PrivateRoute>
          }
        >
          <Route index element={<PortalHome />} />
          <Route path="configuracion" element={<CompanySettings />} />
          <Route path="seguridad" element={<SecurityPage />} />
          <Route path="modulos/:moduleId" element={<ModuleWorkspace />} />
          <Route path="modulos/costos-inventario/*" element={<CostosInventarioWorkspace />} />
          <Route path="modulos/costos/*" element={<CostosModule />} />
          <Route path="modulos/inventarios/*" element={<InventariosModule />} />
          <Route path="modulos/ventas/*" element={<VentasModule />} />
        </Route>

        {/* ─── Consola SUMA (superadmin) con menú lateral ─── */}
        <Route
          path="/ops"
          element={
            <OpsRoute>
              <OpsLayout />
            </OpsRoute>
          }
        >
          <Route index element={<AdminPanel />} />
          <Route path="dashboard" element={<OpsDashboard />} />
          <Route path="tarifas" element={<OpsTarifas />} />
          <Route path="pqrs" element={<OpsPqrs />} />
          <Route path="tareas" element={<OpsTareas />} />
          <Route path="calendario" element={<OpsCalendario />} />
          <Route path="solicitudes" element={<OpsConsole />} />
          <Route path="rrhh" element={<OpsRrhh />} />
          <Route path="seguridad" element={<OpsSeguridad />} />
        </Route>

        {/* Catch-all */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
