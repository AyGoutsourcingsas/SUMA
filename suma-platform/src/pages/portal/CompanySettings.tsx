// ============================================================
// SUMA Platform — Company Settings
// ============================================================
import { useState } from 'react';
import { Building2, Users, Settings2, Save } from 'lucide-react';
import { Card, CardHeader, CardBody, Field, Button, Badge, Alert } from '@/components/ui';
import { supabase } from '@/services/supabase';
import { useAppStore, useIsSuperAdmin, useCanManageCompany } from '@/store/AppStore';
import { MODULE_STATUS_LABELS, MODULE_STATUS_COLORS } from '@/config/brand';
import TwoFactorSetup from '@/components/security/TwoFactorSetup';
import AuditLogPanel from '@/components/security/AuditLogPanel';
import CopyConfigPanel from '@/components/security/CopyConfigPanel';
import SubscriptionPanel from './SubscriptionPanel';

export default function CompanySettings() {
  const { state } = useAppStore();
  const { company, user, modules } = state;
  const isSuperAdmin = useIsSuperAdmin();
  const canManageCompany = useCanManageCompany();
  const [saved, setSaved] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: company?.name ?? '',
    commercial_name: company?.commercial_name ?? '',
    city: company?.city ?? '',
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveErr(null);
    if (!company?.id) { setSaveErr('No hay empresa activa.'); return; }
    // Update directo: la RLS (companies_update) permite al admin de su empresa.
    const { error } = await supabase.from('companies').update({
      name: form.name.trim() || company.name,
      commercial_name: form.commercial_name.trim() || null,
      city: form.city.trim() || null,
    }).eq('id', company.id);
    if (error) { setSaveErr(error.message); return; }
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  };

  return (
    <div className="page-container max-w-3xl">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-6">Configuración</h1>

      {saved && <Alert type="success" className="mb-6">Cambios guardados correctamente.</Alert>}
      {saveErr && <Alert type="error" className="mb-6">{saveErr}</Alert>}

      {/* Empresa */}
      <Card className="mb-6">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-suma-600" />
            <h2 className="font-semibold text-gray-900 dark:text-white">Datos de la empresa</h2>
          </div>
        </CardHeader>
        <CardBody>
          <form onSubmit={handleSave} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Razón social" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} disabled={!canManageCompany} />
            <Field label="Nombre comercial" value={form.commercial_name} onChange={(e) => setForm({ ...form, commercial_name: e.target.value })} disabled={!canManageCompany} />
            <Field label="NIT" defaultValue={company?.nit ?? ''} disabled hint="El NIT identifica a la empresa y no se edita." />
            <Field label="Ciudad" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} disabled={!canManageCompany} />
            {canManageCompany && (
              <div className="md:col-span-2 flex justify-end">
                <Button type="submit" leftIcon={<Save className="w-4 h-4" />}>
                  Guardar cambios
                </Button>
              </div>
            )}
          </form>
        </CardBody>
      </Card>

      {/* Suscripción y pago (admin de la empresa) */}
      {canManageCompany && company?.id && (
        <div className="mb-6">
          <SubscriptionPanel companyId={company.id} email={user?.email ?? ''} isSuperadmin={isSuperAdmin} />
        </div>
      )}

      {/* Usuario actual */}
      <Card className="mb-6">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-suma-600" />
            <h2 className="font-semibold text-gray-900 dark:text-white">Mi perfil</h2>
          </div>
        </CardHeader>
        <CardBody>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Nombre" defaultValue={user?.name ?? ''} />
            <Field label="Correo electrónico" defaultValue={user?.email ?? ''} disabled />
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Rol</label>
              <div className="mt-1">
                <Badge variant={user?.role === 'owner' ? 'purple' : user?.role === 'admin' ? 'blue' : 'gray'}>
                  {user?.role === 'owner' ? 'Propietario' : user?.role === 'admin' ? 'Administrador' : 'Usuario'}
                </Badge>
              </div>
            </div>
          </div>
        </CardBody>
      </Card>

      {/* Seguridad — 2FA (obligatorio para superadmin) */}
      <div className="mb-6">
        <TwoFactorSetup required={isSuperAdmin} />
      </div>

      {/* Módulos */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Settings2 className="w-5 h-5 text-suma-600" />
            <h2 className="font-semibold text-gray-900 dark:text-white">Módulos contratados</h2>
          </div>
        </CardHeader>
        <CardBody>
          {modules.length === 0 ? (
            <p className="text-sm text-gray-500">No hay módulos registrados.</p>
          ) : (
            <div className="space-y-3">
              {modules.map((mod) => (
                <div key={mod.id} className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-gray-700 last:border-0">
                  <div>
                    <p className="font-medium text-gray-900 dark:text-white text-sm">{mod.name}</p>
                    <p className="text-xs text-gray-500">{mod.billing_period ?? '—'}</p>
                  </div>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${MODULE_STATUS_COLORS[mod.status]}`}>
                    {MODULE_STATUS_LABELS[mod.status]}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      {/* Copiar parametrización de otra empresa — admin/superadmin, con empresa activa */}
      {canManageCompany && company?.id && (
        <div className="mt-6">
          <CopyConfigPanel destCompanyId={company.id} />
        </div>
      )}

      {/* Bitácora de cambios — solo admin/superadmin (actividad de toda la empresa) */}
      {canManageCompany && (
        <div className="mt-6">
          <AuditLogPanel title="Historial de cambios de la empresa" />
        </div>
      )}
    </div>
  );
}
