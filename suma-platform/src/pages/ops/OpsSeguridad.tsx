// ============================================================
// SUMA — Seguridad de la Consola (superadmin)
// 2FA, cambio de contraseña y respaldo de datos (export JSON de las tablas
// clave del SaaS: empresas, suscripciones, cobros). Solo superadmin.
// ============================================================
import { useState } from 'react';
import { ShieldCheck, KeyRound, Download } from 'lucide-react';
import { Card, CardHeader, CardBody, Button, Alert } from '@/components/ui';
import { useAppStore } from '@/store/AppStore';
import { resetPassword } from '@/services/auth';
import { supabase } from '@/services/supabase';
import TwoFactorSetup from '@/components/security/TwoFactorSetup';

export default function OpsSeguridad() {
  const { state } = useAppStore();
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [backing, setBacking] = useState(false);

  const sendReset = async () => {
    setErr(null);
    try { if (state.user?.email) { await resetPassword(state.user.email); setSent(true); } }
    catch (e) { setErr((e as Error).message || 'No se pudo enviar el correo.'); }
  };

  // Respaldo: exporta las tablas clave a un JSON descargable.
  const backup = async () => {
    setBacking(true); setErr(null);
    try {
      const [companies, subs, billings, modules] = await Promise.all([
        supabase.from('companies').select('*'),
        supabase.from('subscriptions').select('*'),
        supabase.from('billings').select('*'),
        supabase.from('company_modules').select('*'),
      ]);
      const data = {
        generado: new Date().toISOString(),
        companies: companies.data ?? [],
        subscriptions: subs.data ?? [],
        billings: billings.data ?? [],
        company_modules: modules.data ?? [],
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `suma-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click(); URL.revokeObjectURL(url);
    } catch (e: any) { setErr(e?.message || 'No se pudo generar el respaldo.'); }
    finally { setBacking(false); }
  };

  return (
    <div className="page-container max-w-3xl">
      <div className="flex items-center gap-3 mb-6">
        <ShieldCheck className="w-7 h-7 text-suma-600" />
        <h1 className="text-2xl font-heading font-bold text-gray-900 dark:text-white">Seguridad</h1>
      </div>

      {err && <Alert type="error" className="mb-4">{err}</Alert>}

      {/* 2FA obligatorio para el superadmin */}
      <div className="mb-6"><TwoFactorSetup required /></div>

      {/* Cambio de contraseña */}
      <Card className="mb-6">
        <CardHeader><div className="flex items-center gap-2"><KeyRound className="w-5 h-5 text-suma-600" /><h2 className="font-semibold text-gray-900 dark:text-white">Contraseña</h2></div></CardHeader>
        <CardBody>
          {sent ? (
            <Alert type="success">Te enviamos un correo a <strong>{state.user?.email}</strong> para cambiar tu contraseña.</Alert>
          ) : (
            <div className="flex items-center justify-between gap-4">
              <p className="text-sm text-gray-600 dark:text-gray-400">Enviaremos un enlace seguro a tu correo para restablecer la contraseña.</p>
              <Button variant="secondary" onClick={sendReset}>Cambiar contraseña</Button>
            </div>
          )}
        </CardBody>
      </Card>

      {/* Respaldo de datos */}
      <Card>
        <CardHeader><div className="flex items-center gap-2"><Download className="w-5 h-5 text-suma-600" /><h2 className="font-semibold text-gray-900 dark:text-white">Respaldo de datos</h2></div></CardHeader>
        <CardBody>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
            Descarga una copia (JSON) de la información clave del SaaS: empresas, suscripciones, cobros y módulos.
            Guárdala en un lugar seguro.
          </p>
          <Button onClick={backup} loading={backing} leftIcon={<Download className="w-4 h-4" />}>Descargar respaldo</Button>
        </CardBody>
      </Card>
    </div>
  );
}
