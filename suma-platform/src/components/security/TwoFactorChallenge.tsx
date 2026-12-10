// ============================================================
// SUMA Platform — Reto de segundo factor (step-up)
// Se muestra tras la contraseña cuando el usuario tiene 2FA activo.
// Pide el código de 6 dígitos de la app de autenticación.
// ============================================================
import { useState } from 'react';
import { ShieldCheck, LogOut } from 'lucide-react';
import { Button, Alert, Logo } from '@/components/ui';
import { verifyStepUp } from '@/services/mfa';
import { signOut } from '@/services/auth';

export default function TwoFactorChallenge({
  onVerified,
  onCancel,
}: {
  onVerified: () => void | Promise<void>;
  onCancel?: () => void;
}) {
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await verifyStepUp(code);
    } catch {
      setError('Código incorrecto o vencido. Abre tu app de autenticación e intenta con el código vigente.');
      setLoading(false);
      return;
    }
    // El código fue correcto; ahora cargamos la sesión.
    try {
      await onVerified();
    } catch (err) {
      setError((err as Error)?.message || 'Código verificado, pero no se pudo cargar tu cuenta. Reintenta.');
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = async () => {
    await signOut().catch(() => undefined);
    onCancel?.();
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-white dark:bg-gray-950">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <Logo size="lg" />
        </div>

        <div className="flex items-center gap-2 mb-1">
          <ShieldCheck className="w-5 h-5 text-suma-600" />
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white">Verificación en dos pasos</h2>
        </div>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-8">
          Escribe el código de 6 dígitos de tu app de autenticación (Google Authenticator, Authy…).
        </p>

        {error && <Alert type="error" className="mb-4">{error}</Alert>}

        <form onSubmit={handleVerify} className="space-y-5">
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            placeholder="000000"
            autoFocus
            className="w-full text-center tracking-[0.5em] text-2xl font-mono px-3 py-3 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-suma-500"
          />
          <Button type="submit" loading={loading} disabled={code.length !== 6} className="w-full" size="lg">
            Verificar e ingresar
          </Button>
        </form>

        <button
          type="button"
          onClick={handleCancel}
          className="mt-6 w-full flex items-center justify-center gap-2 text-sm text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"
        >
          <LogOut className="w-4 h-4" /> Cancelar y salir
        </button>
      </div>
    </div>
  );
}
