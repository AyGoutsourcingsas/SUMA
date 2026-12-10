// ============================================================
// SUMA Platform — Seguridad (cuenta del administrador)
// 2FA, recomendaciones de acceso y respaldo de datos de la empresa.
// ============================================================
import { Download, ShieldCheck, KeyRound } from 'lucide-react';
import { Card, CardHeader, CardBody, Button, Alert } from '@/components/ui';
import { useAppStore, useIsSuperAdmin } from '@/store/AppStore';
import { resetPassword } from '@/services/auth';
import TwoFactorSetup from '@/components/security/TwoFactorSetup';
import { useState } from 'react';

export default function SecurityPage() {
  const { state } = useAppStore();
  const isSuperAdmin = useIsSuperAdmin();
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const sendReset = async () => {
    setErr(null);
    try {
      if (state.user?.email) {
        await resetPassword(state.user.email);
        setSent(true);
      }
    } catch (e) {
      setErr((e as Error).message || 'No se pudo enviar el correo de cambio de clave.');
    }
  };

  return (
    <div className="page-container max-w-3xl">
      <div className="flex items-center gap-3 mb-6">
        <ShieldCheck className="w-7 h-7 text-suma-600" />
        <h1 className="text-2xl font-heading font-bold text-gray-900 dark:text-white">Seguridad</h1>
      </div>

      {/* 2FA (obligatorio para superadmin) */}
      <div className="mb-6">
        <TwoFactorSetup required={isSuperAdmin} />
      </div>

      {/* Cambio de contraseña */}
      <Card className="mb-6">
        <CardHeader>
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-suma-600" />
            <h2 className="font-semibold text-gray-900 dark:text-white">Contraseña</h2>
          </div>
        </CardHeader>
        <CardBody>
          {err && <Alert type="error" className="mb-3">{err}</Alert>}
          {sent ? (
            <Alert type="success">Te enviamos un correo a <strong>{state.user?.email}</strong> para cambiar tu contraseña.</Alert>
          ) : (
            <div className="flex items-center justify-between gap-4">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                Enviaremos un enlace seguro a tu correo para restablecer la contraseña.
              </p>
              <Button variant="secondary" onClick={sendReset}>Cambiar contraseña</Button>
            </div>
          )}
        </CardBody>
      </Card>

      {/* Respaldo de datos de la empresa */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Download className="w-5 h-5 text-suma-600" />
            <h2 className="font-semibold text-gray-900 dark:text-white">Respaldo de datos</h2>
          </div>
        </CardHeader>
        <CardBody>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
            Descarga una copia de la información de tu empresa (insumos, recetas, inventario, ventas).
            Guárdala en un lugar seguro: contiene datos confidenciales.
          </p>
          <Alert type="info">
            Próximamente: el respaldo completo en un archivo se habilitará en una actualización.
            Por ahora puedes exportar a Excel desde cada módulo (Costos, Inventario, Proveedores, Bitácora).
          </Alert>
        </CardBody>
      </Card>
    </div>
  );
}
