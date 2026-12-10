// ============================================================
// SUMA Platform — Panel del Superadmin (Consola SUMA)
// Administra TODAS las empresas desde arriba, sin entrar a su perfil:
// crear empresas, activar/apagar módulos, ver resumen 360 (cobro,
// solicitudes de RRHH, usuarios). Reservado al superadmin.
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import {
  Building, Plus, RefreshCw, CheckCircle2, Power, Receipt, Inbox, Users as UsersIcon,
  Zap, ShieldAlert, UserPlus,
} from 'lucide-react';
import {
  Card, CardHeader, CardBody, Button, Badge, Alert, Spinner, Field, SelectField, Modal, EmptyState,
} from '@/components/ui';
import { useIsSuperAdmin } from '@/store/AppStore';
import { formatCOP } from '@/config/brand';
import {
  fetchCompanies, fetchCompanyModules, createCompany, setCompanyModule,
  activateAllModules, fetchCompanyOverview, fetchCompanyUsers,
  type AdminCompany, type AdminCompanyModule, type CompanyOverview, type AdminCompanyUser,
} from '@/services/admin';
import { createCompanyUser } from '@/services/users';
import type { CompanyModuleStatus } from '@/types/domain';

const STATUS_VARIANT: Record<CompanyModuleStatus, 'green' | 'blue' | 'yellow' | 'gray'> = {
  activo: 'green', en_prueba: 'blue', suspendido: 'yellow', pendiente: 'yellow', no_contratado: 'gray',
};
const STATUS_LABEL: Record<CompanyModuleStatus, string> = {
  activo: 'Activo', en_prueba: 'En prueba', suspendido: 'Suspendido', pendiente: 'Pendiente', no_contratado: 'No contratado',
};

export default function AdminPanel() {
  const isSuperAdmin = useIsSuperAdmin();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [companies, setCompanies] = useState<AdminCompany[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [modules, setModules] = useState<AdminCompanyModule[]>([]);
  const [overview, setOverview] = useState<CompanyOverview | null>(null);
  const [companyUsers, setCompanyUsers] = useState<AdminCompanyUser[]>([]);
  const [loadingCompany, setLoadingCompany] = useState(false);

  // Crear empresa
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', nit: '', commercial_name: '', city: '' });
  const [creating, setCreating] = useState(false);

  // Crear usuario de la empresa
  const [showUser, setShowUser] = useState(false);
  const [userForm, setUserForm] = useState({ email: '', password: '', name: '', role: 'admin' as 'admin' | 'editor' | 'user' | 'viewer' });
  const [creatingUser, setCreatingUser] = useState(false);

  const selected = useMemo(() => companies.find((c) => c.id === selectedId) ?? null, [companies, selectedId]);

  const loadCompanies = async () => {
    setLoading(true); setError(null);
    try {
      const cs = await fetchCompanies();
      setCompanies(cs);
      if (!selectedId && cs.length > 0) setSelectedId(cs[0].id);
    } catch (e: any) {
      setError(e?.message || 'No se pudieron cargar las empresas. ¿Aplicaste la migración 021 en Supabase?');
    } finally { setLoading(false); }
  };

  const loadCompanyDetail = async (id: string) => {
    if (!id) return;
    setLoadingCompany(true); setError(null);
    // Cada carga es independiente: si una falla (p. ej. overview por una tabla
    // que aún no existe), las demás (módulos, usuarios) igual se muestran.
    const [m, o, u] = await Promise.allSettled([
      fetchCompanyModules(id), fetchCompanyOverview(id), fetchCompanyUsers(id),
    ]);
    setModules(m.status === 'fulfilled' ? m.value : []);
    setOverview(o.status === 'fulfilled' ? o.value : null);
    setCompanyUsers(u.status === 'fulfilled' ? u.value : []);
    const failed = [m, o, u].find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
    if (failed) setError(failed.reason?.message || 'Parte del detalle no se pudo cargar (revisa que aplicaste todas las migraciones).');
    setLoadingCompany(false);
  };

  useEffect(() => { loadCompanies(); }, []);
  useEffect(() => { if (selectedId) loadCompanyDetail(selectedId); }, [selectedId]);

  if (!isSuperAdmin) {
    return (
      <div className="page-container">
        <EmptyState icon={<ShieldAlert className="w-12 h-12" />} title="Acceso restringido"
          description="El panel de administración es exclusivo del superadministrador de SUMA." />
      </div>
    );
  }

  if (loading) return <div className="page-container flex justify-center py-20"><Spinner size="lg" /></div>;

  const doCreate = async () => {
    if (!form.name.trim() || !form.nit.trim()) { setError('Nombre y NIT son obligatorios.'); return; }
    setCreating(true); setError(null); setInfo(null);
    try {
      const id = await createCompany(form.name.trim(), form.nit.trim(), form.commercial_name.trim() || undefined, form.city.trim() || undefined);
      setShowCreate(false);
      setForm({ name: '', nit: '', commercial_name: '', city: '' });
      setInfo(`Empresa "${form.name.trim()}" creada.`);
      await loadCompanies();
      setSelectedId(id);
    } catch (e: any) {
      setError(e?.message || 'No se pudo crear la empresa.');
    } finally { setCreating(false); }
  };

  const changeModule = async (moduleId: string, status: CompanyModuleStatus) => {
    if (!selectedId) return;
    setError(null);
    try {
      await setCompanyModule(selectedId, moduleId, status);
      await loadCompanyDetail(selectedId);
    } catch (e: any) { setError(e?.message || 'No se pudo cambiar el módulo.'); }
  };

  const activateAll = async () => {
    if (!selectedId) return;
    setError(null); setInfo(null);
    try {
      await activateAllModules(selectedId);
      setInfo('Todos los módulos quedaron activos para esta empresa.');
      await loadCompanyDetail(selectedId);
    } catch (e: any) { setError(e?.message || 'No se pudieron activar los módulos.'); }
  };

  const doCreateUser = async () => {
    if (!selectedId) return;
    if (!userForm.email.trim() || !userForm.password.trim()) { setError('Correo y contraseña son obligatorios.'); return; }
    if (userForm.password.length < 8) { setError('La contraseña debe tener al menos 8 caracteres.'); return; }
    setCreatingUser(true); setError(null); setInfo(null);
    try {
      await createCompanyUser({
        email: userForm.email.trim(),
        password: userForm.password,
        name: userForm.name.trim() || undefined,
        companyId: selectedId,
        role: userForm.role,
      });
      setShowUser(false);
      setUserForm({ email: '', password: '', name: '', role: 'admin' });
      setInfo('Usuario creado y asociado a la empresa.');
      await loadCompanyDetail(selectedId);
    } catch (e: any) {
      setError(e?.message || 'No se pudo crear el usuario.');
    } finally { setCreatingUser(false); }
  };

  return (
    <div className="page-container">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <Building className="w-7 h-7 text-suma-600" />
          <h1 className="text-2xl font-heading font-bold text-gray-900 dark:text-white">Empresas y usuarios</h1>
          <Badge variant="purple">Consola SUMA</Badge>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => setShowCreate(true)} leftIcon={<Plus className="w-4 h-4" />}>Nueva empresa</Button>
          <Button variant="ghost" onClick={loadCompanies} leftIcon={<RefreshCw className="w-4 h-4" />}>Actualizar</Button>
        </div>
      </div>

      {error && <Alert type="error" className="mb-4">{error}</Alert>}
      {info && <Alert type="success" className="mb-4">{info}</Alert>}

      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6">
        {/* Lista de empresas */}
        <aside className="space-y-1">
          <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider px-2 pb-1">
            Empresas ({companies.length})
          </p>
          {companies.length === 0 ? (
            <p className="text-sm text-gray-500 px-2">Aún no hay empresas. Crea la primera.</p>
          ) : companies.map((c) => (
            <button key={c.id} onClick={() => setSelectedId(c.id)}
              className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors ${
                selectedId === c.id ? 'bg-suma-50 dark:bg-suma-950 text-suma-700 dark:text-suma-300' : 'hover:bg-gray-100 dark:hover:bg-white/5 text-gray-700 dark:text-gray-300'
              }`}>
              <p className="font-semibold text-sm">{c.name}</p>
              <p className="text-xs text-gray-400">NIT {c.nit}</p>
            </button>
          ))}
        </aside>

        {/* Detalle de la empresa seleccionada */}
        <section>
          {!selected ? (
            <EmptyState icon={<Building className="w-12 h-12" />} title="Selecciona una empresa"
              description="Elige una empresa de la izquierda para administrar sus módulos y ver su resumen." />
          ) : loadingCompany ? (
            <div className="flex justify-center py-16"><Spinner /></div>
          ) : (
            <div className="space-y-6">
              {/* Encabezado empresa */}
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-heading font-bold text-gray-900 dark:text-white">{selected.name}</h2>
                  <p className="text-sm text-gray-500">NIT {selected.nit}{selected.city ? ` · ${selected.city}` : ''}</p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => setShowUser(true)} leftIcon={<UserPlus className="w-4 h-4" />}>
                  Crear usuario
                </Button>
              </div>

              {/* Resumen 360 */}
              {overview && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <OverviewCard icon={<CheckCircle2 className="w-5 h-5" />} label="Módulos activos" value={String(overview.modules_active)} />
                  <OverviewCard icon={<UsersIcon className="w-5 h-5" />} label="Usuarios" value={String(overview.users)} />
                  <OverviewCard icon={<Inbox className="w-5 h-5" />} label="Solicitudes RRHH" value={String(overview.hr_requests_pending)} />
                  <OverviewCard icon={<Receipt className="w-5 h-5" />} label="Último cobro"
                    value={overview.last_billing ? formatCOP(overview.last_billing.total) : '—'}
                    sub={overview.last_billing ? `${overview.last_billing.period} · ${overview.last_billing.status}` : 'sin cobros'} />
                </div>
              )}

              {/* Módulos */}
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-gray-900 dark:text-white">Módulos contratados</h3>
                    <Button size="sm" variant="secondary" onClick={activateAll} leftIcon={<Zap className="w-4 h-4" />}>
                      Activar todos
                    </Button>
                  </div>
                </CardHeader>
                <CardBody>
                  {modules.length === 0 ? (
                    <p className="text-sm text-gray-500">
                      No se cargaron los módulos. Verifica que aplicaste la migración 021 en Supabase y pulsa Actualizar.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {modules.map((m) => (
                        <div key={m.module_id} className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-ink-border last:border-0">
                          <div className="flex items-center gap-3">
                            <span className="font-medium text-gray-900 dark:text-white text-sm w-32">{m.name}</span>
                            <Badge variant={STATUS_VARIANT[m.status]}>{STATUS_LABEL[m.status]}</Badge>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {m.status === 'activo' ? (
                              <Button size="xs" variant="ghost" onClick={() => changeModule(m.module_id, 'suspendido')} leftIcon={<Power className="w-3.5 h-3.5" />}>
                                Apagar
                              </Button>
                            ) : (
                              <Button size="xs" variant="secondary" onClick={() => changeModule(m.module_id, 'activo')} leftIcon={<Power className="w-3.5 h-3.5" />}>
                                Activar
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardBody>
              </Card>

              {/* Usuarios de la empresa */}
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-gray-900 dark:text-white">Usuarios</h3>
                    <Button size="sm" variant="secondary" onClick={() => setShowUser(true)} leftIcon={<UserPlus className="w-4 h-4" />}>
                      Crear usuario
                    </Button>
                  </div>
                </CardHeader>
                <CardBody>
                  {companyUsers.length === 0 ? (
                    <p className="text-sm text-gray-500">Esta empresa aún no tiene usuarios. Crea el primero.</p>
                  ) : (
                    <div className="space-y-2">
                      {companyUsers.map((u) => (
                        <div key={u.auth_id} className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-ink-border last:border-0">
                          <div>
                            <p className="font-medium text-gray-900 dark:text-white text-sm">{u.name || u.email}</p>
                            <p className="text-xs text-gray-400">{u.email}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge variant="blue">{u.role}</Badge>
                            <Badge variant={u.status === 'Activo' ? 'green' : 'gray'}>{u.status}</Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardBody>
              </Card>

              <p className="text-xs text-gray-400">
                Administras esta empresa desde la consola SUMA sin entrar a su perfil ni usar sus usuarios.
                Lo operativo (sus datos del día a día) queda del lado de la empresa.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Modal crear empresa */}
      {showCreate && (
        <CreateCompanyModal
          form={form} setForm={setForm} creating={creating}
          onClose={() => setShowCreate(false)} onCreate={doCreate} error={error}
        />
      )}

      {/* Modal crear usuario de la empresa */}
      <Modal isOpen={showUser} onClose={() => setShowUser(false)} title={`Nuevo usuario · ${selected?.name ?? ''}`} size="md">
        <div className="p-6 space-y-4">
          {error && <Alert type="error">{error}</Alert>}
          <Field label="Correo *" required type="email" value={userForm.email}
            onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} placeholder="usuario@empresa.com" />
          <Field label="Nombre" value={userForm.name}
            onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} placeholder="Nombre del usuario" />
          <Field label="Contraseña temporal *" required value={userForm.password}
            onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} placeholder="Mínimo 8 caracteres"
            hint="El usuario la puede cambiar luego desde '¿Olvidaste tu contraseña?'." />
          <SelectField label="Rol" value={userForm.role}
            onChange={(e) => setUserForm({ ...userForm, role: e.target.value as 'admin' | 'editor' | 'user' | 'viewer' })}>
            <option value="admin">Administrador (configura la empresa)</option>
            <option value="editor">Editor (ejecuta tareas)</option>
            <option value="viewer">Consulta (solo lectura)</option>
          </SelectField>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowUser(false)}>Cancelar</Button>
            <Button onClick={doCreateUser} loading={creatingUser} leftIcon={<UserPlus className="w-4 h-4" />}>Crear usuario</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function OverviewCard({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub?: string }) {
  return (
    <div className="bg-white dark:bg-ink-800 rounded-xl border border-gray-200 dark:border-ink-border p-4 shadow-card">
      <div className="flex items-center gap-2 text-suma-600 mb-2">{icon}</div>
      <p className="text-xl font-heading font-extrabold text-gray-900 dark:text-white">{value}</p>
      <p className="text-xs text-gray-500">{label}</p>
      {sub && <p className="text-[11px] text-gray-400 mt-0.5">{sub}</p>}
    </div>
  );
}

function CreateCompanyModal({
  form, setForm, creating, onClose, onCreate, error,
}: {
  form: { name: string; nit: string; commercial_name: string; city: string };
  setForm: (f: { name: string; nit: string; commercial_name: string; city: string }) => void;
  creating: boolean;
  onClose: () => void;
  onCreate: () => void;
  error: string | null;
}) {
  // Modal inline (usamos el Modal del design system vía import dinámico simple).
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md bg-white dark:bg-ink-800 border border-gray-200 dark:border-ink-border rounded-2xl shadow-pop">
        <div className="px-6 py-4 border-b border-gray-200 dark:border-ink-border">
          <h2 className="text-lg font-heading font-bold text-gray-900 dark:text-white">Nueva empresa</h2>
        </div>
        <div className="p-6 space-y-4">
          {error && <Alert type="error">{error}</Alert>}
          <Field label="Nombre / razón social *" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ej. Melté S.A.S." />
          <Field label="NIT *" required value={form.nit} onChange={(e) => setForm({ ...form, nit: e.target.value })} placeholder="900123456-7" />
          <Field label="Nombre comercial" value={form.commercial_name} onChange={(e) => setForm({ ...form, commercial_name: e.target.value })} placeholder="Melté" />
          <Field label="Ciudad" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="Medellín" />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>Cancelar</Button>
            <Button onClick={onCreate} loading={creating} leftIcon={<Plus className="w-4 h-4" />}>Crear empresa</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
