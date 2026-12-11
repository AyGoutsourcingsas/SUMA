// ============================================================
// SUMA Platform — Restablecer contraseña
// El usuario llega aquí desde el enlace del correo (Supabase lo deja
// en una sesión de recuperación). Aquí fija su nueva contraseña.
// ============================================================
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, Eye, EyeOff } from 'lucide-react';
import { Button, Alert, Logo } from '@/components/ui';
import { supabase } from '@/services/supabase';
import { updatePassword, signOut } from '@/services/auth';

export default function ResetPassword() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  // El enlace del correo trae el token. Supabase puede entregarlo de dos formas:
  //  - Hash: #access_token=...&type=recovery  (flujo implícito)
  //  - Query: ?code=...                        (flujo PKCE)
  // Habilitamos el formulario si: ya hay sesión, llega el evento PASSWORD_RECOVERY,
  // o detectamos el token en la URL (aunque el evento se pierda por timing).
  useEffect(() => {
    const hash = window.location.hash || '';
    const search = window.location.search || '';
    const looksLikeRecovery =
      hash.includes('type=recovery') ||
      hash.includes('access_token=') ||
      search.includes('code=');
    if (looksLikeRecovery) setReady(true);

    // Si vino un ?code=... (PKCE), canjearlo por sesión explícitamente.
    const params = new URLSearchParams(search);
    const code = params.get('code');
    if (code) {
      supabase.auth.exchangeCodeForSession(code)
        .then(() => setReady(true))
        .catch(() => { /* el listener/hash cubren el resto */ });
    }

    supabase.auth.getSession().then(({ data }) => {
      if (data.session) setReady(true);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
        setReady(true);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (pass.length < 8) { setError('La contraseña debe tener al menos 8 caracteres.'); return; }
    if (pass !== pass2) { setError('Las contraseñas no coinciden.'); return; }
    setLoading(true);
    try {
      await updatePassword(pass);
      // Cerrar la sesión de recuperación para que el usuario entre limpio con
      // su nueva contraseña (evita sesión residual que confundía el login).
      await signOut().catch(() => undefined);
      setDone(true);
      setTimeout(() => navigate('/login'), 2500);
    } catch (err) {
      setError((err as Error).message || 'No se pudo cambiar la contraseña. Pide un nuevo enlace.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-white dark:bg-ink">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8"><Logo size="lg" /></div>
        <div className="flex items-center gap-2 mb-1">
          <KeyRound className="w-5 h-5 text-suma-600" />
          <h1 className="text-2xl font-heading font-bold text-gray-900 dark:text-white">Nueva contraseña</h1>
        </div>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-8">Escribe tu nueva contraseña para ingresar a SUMA.</p>

        {done ? (
          <Alert type="success">Contraseña actualizada. Te llevamos al inicio de sesión…</Alert>
        ) : !ready ? (
          <Alert type="info">
            Abre esta página desde el enlace que te llegó al correo. Si llegaste directo, vuelve al
            login y pulsa "¿Olvidaste tu contraseña?".
          </Alert>
        ) : (
          <form onSubmit={submit} className="space-y-5">
            {error && <Alert type="error">{error}</Alert>}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Nueva contraseña</label>
              <div className="relative">
                <input
                  type={show ? 'text' : 'password'}
                  value={pass}
                  onChange={(e) => setPass(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  className="w-full px-3.5 py-2 pr-10 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:border-suma-500 focus:ring-1 focus:ring-suma-500"
                />
                <button type="button" onClick={() => setShow(!show)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400">
                  {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Repite la contraseña</label>
              <input
                type={show ? 'text' : 'password'}
                value={pass2}
                onChange={(e) => setPass2(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:border-suma-500 focus:ring-1 focus:ring-suma-500"
              />
            </div>
            <Button type="submit" loading={loading} className="w-full" size="lg">Guardar contraseña</Button>
          </form>
        )}
      </div>
    </div>
  );
}
