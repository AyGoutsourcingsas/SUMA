// ============================================================
// SUMA Platform — Panel del Superadmin (Consola SUMA)
// Administra TODAS las empresas desde arriba, sin entrar a su perfil:
// crear empresas, activar/apagar módulos, ver resumen 360 (cobro,
// solicitudes de RRHH, usuarios). Reservado al superadmin.
// ============================================================
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Building, Plus, RefreshCw, CheckCircle2, Power, Receipt, Inbox, Users as UsersIcon,
  Zap, ShieldAlert, UserPlus, Trash2, Lock, Unlock, KeyRound, Settings2, CreditCard, Search,
} from 'lucide-react';
import SubscriptionPanel from '@/pages/portal/SubscriptionPanel';
import { fetchSubscription } from '@/services/modules/cobros';
import { CityField } from '@/components/CityField';
import {
  Card, CardHeader, CardBody, Button, Badge, Alert, Spinner, Field, SelectField, Modal, EmptyState,
} from '@/components/ui';
import { useIsSuperAdmin } from '@/store/AppStore';
import { formatCOP } from '@/config/brand';
import {
  fetchCompanies, fetchCompanyModules, createCompany, setCompanyModule,
  activateAllModules, fetchCompanyOverview, fetchCompanyUsers,
  fetchCompanyUserLimit, updateCompany, setUserStatus, setUserRole, deleteCompany, deleteUser,
  fetchCompanyBillings, fetchCompanyHrRequests, setBillingStatusAdmin,
  type AdminCompany, type AdminCompanyModule, type CompanyOverview, type AdminCompanyUser,
  type CompanyUserLimit, type CompanyBilling, type CompanyHrRequestLite,
} from '@/services/admin';
import { createCompanyUser, resetUserPassword } from '@/services/users';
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
  const [companySearch, setCompanySearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');
  const [modules, setModules] = useState<AdminCompanyModule[]>([]);
  const [overview, setOverview] = useState<CompanyOverview | null>(null);
  const [companyUsers, setCompanyUsers] = useState<AdminCompanyUser[]>([]);
  const [userLimit, setUserLimit] = useState<CompanyUserLimit | null>(null);
  const [subStatus, setSubStatus] = useState<string | null>(null);
  const [loadingCompany, setLoadingCompany] = useState(false);

  // Modales de gestión
  const [showEditCompany, setShowEditCompany] = useState(false);
  const [showDeleteCompany, setShowDeleteCompany] = useState(false);
  const [showSubscription, setShowSubscription] = useState(false);
  const [resetUser, setResetUser] = useState<AdminCompanyUser | null>(null);
  const [deleteUserTarget, setDeleteUserTarget] = useState<AdminCompanyUser | null>(null);
  // Detalle del resumen 360 (abre lista al pulsar una tarjeta)
  const [detail, setDetail] = useState<null | 'modulos' | 'usuarios' | 'rrhh' | 'cobros'>(null);

  // Crear empresa
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', nit: '', commercial_name: '', city: '' });
  const [creating, setCreating] = useState(false);

  // Crear usuario de la empresa
  const [showUser, setShowUser] = useState(false);
  const [userForm, setUserForm] = useState({ email: '', password: '', name: '', role: 'admin' as 'admin' | 'editor' | 'user' | 'viewer' });
  const [creatingUser, setCreatingUser] = useState(false);

  const selected = useMemo(() => companies.find((c) => c.id === selectedId) ?? null, [companies, selectedId]);

  // Empresas ordenadas alfabéticamente y filtradas por el buscador.
  const visibleCompanies = useMemo(() => {
    const q = companySearch.trim().toLowerCase();
    return [...companies]
      .filter((c) => !q || c.name.toLowerCase().includes(q) || (c.nit ?? '').toLowerCase().includes(q) || (c.commercial_name ?? '').toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
  }, [companies, companySearch]);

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
    const [m, o, u, lim, sub] = await Promise.allSettled([
      fetchCompanyModules(id), fetchCompanyOverview(id), fetchCompanyUsers(id), fetchCompanyUserLimit(id),
      fetchSubscription(id).catch(() => null),
    ]);
    setModules(m.status === 'fulfilled' ? m.value : []);
    setOverview(o.status === 'fulfilled' ? o.value : null);
    setCompanyUsers(u.status === 'fulfilled' ? u.value : []);
    setUserLimit(lim.status === 'fulfilled' ? lim.value : null);
    setSubStatus(sub.status === 'fulfilled' ? (sub.value?.status ?? null) : null);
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

  const toggleUserStatus = async (u: AdminCompanyUser) => {
    setError(null); setInfo(null);
    try {
      const next = u.status === 'Suspendido' ? 'Activo' : 'Suspendido';
      await setUserStatus(u.auth_id, next);
      setInfo(`Usuario ${next === 'Suspendido' ? 'bloqueado' : 'activado'}.`);
      if (selectedId) await loadCompanyDetail(selectedId);
    } catch (e: any) { setError(e?.message || 'No se pudo cambiar el estado del usuario.'); }
  };

  const changeUserRole = async (authId: string, role: 'admin' | 'editor' | 'user' | 'viewer') => {
    setError(null); setInfo(null);
    try {
      await setUserRole(authId, role);
      setInfo('Rol actualizado.');
      if (selectedId) await loadCompanyDetail(selectedId);
    } catch (e: any) { setError(e?.message || 'No se pudo cambiar el rol.'); }
  };

  const doDeleteUser = async () => {
    if (!deleteUserTarget) return;
    setError(null); setInfo(null);
    try {
      await deleteUser(deleteUserTarget.auth_id);
      setDeleteUserTarget(null);
      setInfo('Usuario eliminado.');
      if (selectedId) await loadCompanyDetail(selectedId);
    } catch (e: any) { setError(e?.message || 'No se pudo eliminar el usuario.'); }
  };

  const doDeleteCompany = async () => {
    if (!selectedId) return;
    setError(null); setInfo(null);
    try {
      await deleteCompany(selectedId);
      setShowDeleteCompany(false);
      setSelectedId('');
      setInfo('Empresa eliminada.');
      await loadCompanies();
    } catch (e: any) { setError(e?.message || 'No se pudo eliminar la empresa.'); }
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
          {/* Buscador */}
          <div className="relative px-1 pb-2">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={companySearch}
              onChange={(e) => setCompanySearch(e.target.value)}
              placeholder="Buscar empresa o NIT…"
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-1 focus:ring-suma-500"
            />
          </div>
          {companies.length === 0 ? (
            <p className="text-sm text-gray-500 px-2">Aún no hay empresas. Crea la primera.</p>
          ) : visibleCompanies.length === 0 ? (
            <p className="text-sm text-gray-500 px-2">Sin resultados para "{companySearch}".</p>
          ) : visibleCompanies.map((c) => (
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
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-xl font-heading font-bold text-gray-900 dark:text-white">{selected.name}</h2>
                    {subStatus && (
                      <Badge variant={subStatus === 'activa' ? 'green' : subStatus === 'cancelada' || subStatus === 'pausada' ? 'red' : 'yellow'}>
                        {subStatus === 'activa' ? 'Suscripción activa' : subStatus === 'cancelada' ? 'Suspendida' : subStatus === 'pausada' ? 'Pausada' : subStatus}
                      </Badge>
                    )}
                  </div>
                  <p className="text-sm text-gray-500">NIT {selected.nit}{selected.city ? ` · ${selected.city}` : ''}</p>
                </div>
                <div className="flex gap-2 flex-wrap">
                  <Button size="sm" variant="ghost" onClick={() => setShowEditCompany(true)} leftIcon={<Settings2 className="w-4 h-4" />}>
                    Editar
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setShowUser(true)} leftIcon={<UserPlus className="w-4 h-4" />}>
                    Crear usuario
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setShowSubscription(true)} leftIcon={<CreditCard className="w-4 h-4" />}>
                    Suscripción y cobros
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setShowDeleteCompany(true)}
                    className="text-red-600 hover:bg-red-50 dark:hover:bg-red-950" leftIcon={<Trash2 className="w-4 h-4" />}>
                    Eliminar
                  </Button>
                </div>
              </div>

              {/* Resumen 360 — cada tarjeta abre su lista (no solo el número) */}
              {overview && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <OverviewCard icon={<CheckCircle2 className="w-5 h-5" />} label="Módulos activos" value={String(overview.modules_active)} onClick={() => setDetail('modulos')} />
                  <OverviewCard icon={<UsersIcon className="w-5 h-5" />} label="Usuarios" value={String(overview.users)} onClick={() => setDetail('usuarios')} />
                  <OverviewCard icon={<Inbox className="w-5 h-5" />} label="Solicitudes RRHH" value={String(overview.hr_requests_pending)} onClick={() => setDetail('rrhh')} />
                  <OverviewCard icon={<Receipt className="w-5 h-5" />} label="Último cobro"
                    value={overview.last_billing ? formatCOP(overview.last_billing.total) : '—'}
                    sub={overview.last_billing ? `${overview.last_billing.period} · ${overview.last_billing.status}` : 'sin cobros'}
                    onClick={() => setDetail('cobros')} />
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
                    <div>
                      <h3 className="font-semibold text-gray-900 dark:text-white">Usuarios</h3>
                      {userLimit && (
                        <p className="text-xs text-gray-400 mt-0.5">
                          {userLimit.count} de {userLimit.limit} usuarios usados
                          {!userLimit.can_add && ' · tope alcanzado'}
                        </p>
                      )}
                    </div>
                    <Button size="sm" variant="secondary" onClick={() => setShowUser(true)}
                      disabled={userLimit ? !userLimit.can_add : false}
                      leftIcon={<UserPlus className="w-4 h-4" />}>
                      Crear usuario
                    </Button>
                  </div>
                </CardHeader>
                <CardBody>
                  {userLimit && !userLimit.can_add && (
                    <Alert type="warning" className="mb-3">
                      Esta empresa alcanzó su tope de usuarios ({userLimit.count}/{userLimit.limit}).
                      Sube el plan o el tope con el botón <strong>Editar</strong> de la empresa.
                      El tope sube automáticamente si contratan <strong>Tareas</strong> o <strong>Productividad</strong>.
                    </Alert>
                  )}
                  {companyUsers.length === 0 ? (
                    <p className="text-sm text-gray-500">Esta empresa aún no tiene usuarios. Crea el primero.</p>
                  ) : (
                    <div className="space-y-2">
                      {companyUsers.map((u) => (
                        <div key={u.auth_id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2.5 border-b border-gray-100 dark:border-ink-border last:border-0">
                          <div className="min-w-0">
                            <p className="font-medium text-gray-900 dark:text-white text-sm truncate">{u.name || u.email}</p>
                            <p className="text-xs text-gray-400 truncate">{u.email}</p>
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <select
                              value={['admin', 'editor', 'user', 'viewer'].includes(u.role) ? u.role : 'editor'}
                              onChange={(e) => changeUserRole(u.auth_id, e.target.value as 'admin' | 'editor' | 'user' | 'viewer')}
                              className="text-xs px-2 py-1 rounded-lg border border-gray-300 dark:border-ink-border bg-white dark:bg-ink-700 text-gray-700 dark:text-gray-200"
                              title="Rol del usuario">
                              <option value="admin">Administrador</option>
                              <option value="editor">Editor</option>
                              <option value="user">Usuario</option>
                              <option value="viewer">Solo lectura</option>
                            </select>
                            <Badge variant={u.status === 'Activo' ? 'green' : 'gray'}>{u.status}</Badge>
                            <button onClick={() => toggleUserStatus(u)} title={u.status === 'Suspendido' ? 'Activar' : 'Bloquear'}
                              className="p-1.5 text-gray-400 hover:text-amber-600 rounded">
                              {u.status === 'Suspendido' ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                            </button>
                            <button onClick={() => setResetUser(u)} title="Restablecer contraseña"
                              className="p-1.5 text-gray-400 hover:text-suma-600 rounded">
                              <KeyRound className="w-4 h-4" />
                            </button>
                            <button onClick={() => setDeleteUserTarget(u)} title="Eliminar usuario"
                              className="p-1.5 text-gray-400 hover:text-red-600 rounded">
                              <Trash2 className="w-4 h-4" />
                            </button>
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

      {/* Modal editar empresa */}
      {showEditCompany && selected && (
        <EditCompanyModal
          company={selected}
          userLimit={userLimit}
          onClose={() => setShowEditCompany(false)}
          onSaved={async () => { setShowEditCompany(false); setInfo('Empresa actualizada.'); await loadCompanies(); if (selectedId) await loadCompanyDetail(selectedId); }}
        />
      )}

      {/* Modal eliminar empresa */}
      <Modal isOpen={showDeleteCompany} onClose={() => setShowDeleteCompany(false)} title="Eliminar empresa" size="md">
        <div className="p-6 space-y-4">
          <Alert type="error">
            Esto elimina <strong>{selected?.name}</strong> y <strong>todos sus datos</strong>
            (empleados, tareas, ventas, inventario, cobros…). Es irreversible.
          </Alert>
          <p className="text-sm text-gray-600 dark:text-gray-300">
            ¿Seguro que quieres eliminar esta empresa? Esta acción no se puede deshacer.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowDeleteCompany(false)}>Cancelar</Button>
            <Button variant="danger" onClick={doDeleteCompany} leftIcon={<Trash2 className="w-4 h-4" />}>Eliminar definitivamente</Button>
          </div>
        </div>
      </Modal>

      {/* Modal reset de contraseña */}
      {resetUser && (
        <ResetPasswordModal
          user={resetUser}
          onClose={() => setResetUser(null)}
          onDone={() => { setResetUser(null); setInfo('Contraseña restablecida. Compártela con el usuario.'); }}
        />
      )}

      {/* Modal suscripción y cobros de la empresa (superadmin) */}
      {showSubscription && selected && (
        <Modal isOpen onClose={() => setShowSubscription(false)} title={`Suscripción y cobros · ${selected.name}`} size="2xl">
          <div className="p-6">
            <SubscriptionPanel companyId={selected.id} companyName={selected.name} />
          </div>
        </Modal>
      )}

      {/* Modal eliminar usuario */}
      <Modal isOpen={!!deleteUserTarget} onClose={() => setDeleteUserTarget(null)} title="Eliminar usuario" size="sm">
        <div className="p-6 space-y-4">
          <Alert type="error">
            Esto elimina la cuenta de <strong>{deleteUserTarget?.name || deleteUserTarget?.email}</strong> y su acceso.
            Úsalo cuando alguien deja la empresa (ej. cambió el administrador).
          </Alert>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleteUserTarget(null)}>Cancelar</Button>
            <Button variant="danger" onClick={doDeleteUser} leftIcon={<Trash2 className="w-4 h-4" />}>Eliminar usuario</Button>
          </div>
        </div>
      </Modal>

      {/* Modal detalle del resumen 360 (lista) */}
      {detail && selected && (
        <OverviewDetailModal
          kind={detail}
          company={selected}
          modules={modules}
          users={companyUsers}
          onClose={() => setDetail(null)}
          onBillingChanged={() => { if (selectedId) loadCompanyDetail(selectedId); }}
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

function OverviewCard({ icon, label, value, sub, onClick }: { icon: React.ReactNode; label: string; value: string; sub?: string; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick} disabled={!onClick}
      className="text-left w-full bg-white dark:bg-ink-800 rounded-xl border border-gray-200 dark:border-ink-border p-4 shadow-card transition-all enabled:hover:border-suma-400 enabled:hover:shadow-card-hover enabled:cursor-pointer">
      <div className="flex items-center justify-between text-suma-600 mb-2">{icon}{onClick && <span className="text-[10px] text-gray-400">ver →</span>}</div>
      <p className="text-xl font-heading font-extrabold text-gray-900 dark:text-white">{value}</p>
      <p className="text-xs text-gray-500">{label}</p>
      {sub && <p className="text-[11px] text-gray-400 mt-0.5">{sub}</p>}
    </button>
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
          <CityField label="Ciudad" value={form.city} onChange={(v) => setForm({ ...form, city: v })} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>Cancelar</Button>
            <Button onClick={onCreate} loading={creating} leftIcon={<Plus className="w-4 h-4" />}>Crear empresa</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Editar datos y plan de una empresa (NIT no se edita: es la llave única).
function EditCompanyModal({
  company, userLimit, onClose, onSaved,
}: {
  company: AdminCompany;
  userLimit: CompanyUserLimit | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(company.name);
  const [nit, setNit] = useState(company.nit);
  const [commercial, setCommercial] = useState(company.commercial_name ?? '');
  const [city, setCity] = useState(company.city ?? '');
  const [maxUsers, setMaxUsers] = useState<number>(userLimit?.limit ?? 3);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    if (!name.trim()) { setErr('El nombre es obligatorio.'); return; }
    if (!nit.trim()) { setErr('El NIT es obligatorio.'); return; }
    setSaving(true); setErr(null);
    try {
      await updateCompany(company.id, {
        name: name.trim(),
        nit: nit.trim(),
        commercial_name: commercial.trim() || null,
        city: city.trim() || null,
        // Si tiene Tareas/Productividad, el tope efectivo lo da max_usuarios_operativos.
        max_usuarios: maxUsers,
        max_usuarios_operativos: maxUsers,
      });
      onSaved();
    } catch (e: any) { setErr(e?.message || 'No se pudo guardar.'); } finally { setSaving(false); }
  };

  return (
    <Modal isOpen onClose={onClose} title={`Editar · ${company.name}`} size="md">
      <div className="p-6 space-y-4">
        {err && <Alert type="error">{err}</Alert>}
        <Field label="Nombre / razón social *" required value={name} onChange={(e) => setName(e.target.value)} />
        <Field label="NIT *" required value={nit} onChange={(e) => setNit(e.target.value)}
          hint="Editable por si hubo un error. Debe ser único; no puede repetir el de otra empresa." />
        <Field label="Nombre comercial" value={commercial} onChange={(e) => setCommercial(e.target.value)} />
        <CityField label="Ciudad" value={city} onChange={setCity} />
        <Field label="Tope de usuarios (plan)" type="number" value={maxUsers}
          onChange={(e) => setMaxUsers(Math.max(1, Number(e.target.value)))}
          hint="Cuántos usuarios con login puede tener la empresa. Si lo bajas por debajo de los que ya tiene, no se borran usuarios: solo no deja crear nuevos hasta estar por debajo del tope." />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} loading={saving}>Guardar cambios</Button>
        </div>
      </div>
    </Modal>
  );
}

// El superadmin fija una contraseña temporal a un usuario (olvido/bloqueo).
function ResetPasswordModal({
  user, onClose, onDone,
}: {
  user: AdminCompanyUser;
  onClose: () => void;
  onDone: () => void;
}) {
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    if (password.length < 8) { setErr('La contraseña debe tener al menos 8 caracteres.'); return; }
    setSaving(true); setErr(null);
    try {
      await resetUserPassword(user.auth_id, password);
      onDone();
    } catch (e: any) { setErr(e?.message || 'No se pudo restablecer la contraseña.'); } finally { setSaving(false); }
  };

  return (
    <Modal isOpen onClose={onClose} title="Restablecer contraseña" size="md">
      <div className="p-6 space-y-4">
        {err && <Alert type="error">{err}</Alert>}
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Nueva contraseña temporal para <strong>{user.name || user.email}</strong>. Compártela de forma segura;
          el usuario podrá cambiarla luego desde "¿Olvidaste tu contraseña?".
        </p>
        <Field label="Nueva contraseña *" required value={password}
          onChange={(e) => setPassword(e.target.value)} placeholder="Mínimo 8 caracteres" />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} loading={saving} leftIcon={<KeyRound className="w-4 h-4" />}>Restablecer</Button>
        </div>
      </div>
    </Modal>
  );
}

// Detalle del resumen 360: muestra la LISTA tras el número (lo que pediste).
// Módulos y usuarios ya están en memoria; cobros y RRHH se cargan al abrir.
const BILLING_LABEL: Record<string, string> = {
  por_cobrar: 'Por cobrar', pagado: 'Pagado', vencido: 'Vencido', anulado: 'Anulado',
};
function OverviewDetailModal({
  kind, company, modules, users, onClose, onBillingChanged,
}: {
  kind: 'modulos' | 'usuarios' | 'rrhh' | 'cobros';
  company: AdminCompany;
  modules: AdminCompanyModule[];
  users: AdminCompanyUser[];
  onClose: () => void;
  onBillingChanged: () => void;
}) {
  const [billings, setBillings] = useState<CompanyBilling[]>([]);
  const [hr, setHr] = useState<CompanyHrRequestLite[]>([]);
  const [loading, setLoading] = useState(kind === 'cobros' || kind === 'rrhh');

  useEffect(() => {
    let cancel = false;
    (async () => {
      try {
        if (kind === 'cobros') { const b = await fetchCompanyBillings(company.id); if (!cancel) setBillings(b); }
        if (kind === 'rrhh') { const r = await fetchCompanyHrRequests(company.id); if (!cancel) setHr(r); }
      } finally { if (!cancel) setLoading(false); }
    })();
    return () => { cancel = true; };
  }, [kind, company.id]);

  const title: Record<typeof kind, string> = {
    modulos: 'Módulos de la empresa', usuarios: 'Usuarios', rrhh: 'Solicitudes de RRHH', cobros: 'Historial de cobros',
  } as any;

  const markPaid = async (id: string) => { await setBillingStatusAdmin(id, 'pagado'); setBillings(await fetchCompanyBillings(company.id)); onBillingChanged(); };
  const unmarkPaid = async (id: string) => { await setBillingStatusAdmin(id, 'por_cobrar'); setBillings(await fetchCompanyBillings(company.id)); onBillingChanged(); };

  return (
    <Modal isOpen onClose={onClose} title={`${title[kind]} · ${company.name}`} size="lg">
      <div className="p-6">
        {loading ? (
          <div className="flex justify-center py-8"><Spinner /></div>
        ) : kind === 'modulos' ? (
          modules.length === 0 ? <Empty text="Sin módulos." /> : (
            <div className="divide-y divide-gray-100 dark:divide-ink-border">
              {modules.map((m) => (
                <Row key={m.module_id} left={m.name} right={<Badge variant={STATUS_VARIANT[m.status]}>{STATUS_LABEL[m.status]}</Badge>} />
              ))}
            </div>
          )
        ) : kind === 'usuarios' ? (
          users.length === 0 ? <Empty text="Sin usuarios." /> : (
            <div className="divide-y divide-gray-100 dark:divide-ink-border">
              {users.map((u) => (
                <Row key={u.auth_id} left={<span>{u.name || u.email}<span className="block text-xs text-gray-400">{u.email}</span></span>}
                  right={<div className="flex gap-1.5"><Badge variant="blue">{u.role}</Badge><Badge variant={u.status === 'Activo' ? 'green' : 'gray'}>{u.status}</Badge></div>} />
              ))}
            </div>
          )
        ) : kind === 'rrhh' ? (
          hr.length === 0 ? <Empty text="Sin solicitudes de RRHH." /> : (
            <div className="divide-y divide-gray-100 dark:divide-ink-border">
              {hr.map((r) => (
                <Row key={r.id} left={<span className="capitalize">{r.type.replace(/_/g, ' ')}<span className="block text-xs text-gray-400">{r.employee_name ?? '—'}</span></span>}
                  right={<Badge variant={r.status === 'aprobada' || r.status === 'tramitada' ? 'green' : r.status === 'rechazada' ? 'red' : 'yellow'}>{r.status}</Badge>} />
              ))}
            </div>
          )
        ) : (
          billings.length === 0 ? <Empty text="Sin cobros generados." /> : (
            <div className="divide-y divide-gray-100 dark:divide-ink-border">
              {billings.map((b) => (
                <Row key={b.id}
                  left={<span>{b.period}<span className="block text-xs text-gray-400">{b.due_date ? `vence ${b.due_date}` : ''}{b.paid_at ? ` · pagado ${new Date(b.paid_at).toLocaleDateString('es-CO')}` : ''}</span></span>}
                  right={
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm">{formatCOP(b.total)}</span>
                      <Badge variant={b.status === 'pagado' ? 'green' : b.status === 'vencido' ? 'red' : b.status === 'anulado' ? 'gray' : 'yellow'}>{BILLING_LABEL[b.status] ?? b.status}</Badge>
                      {b.status !== 'pagado' && b.status !== 'anulado' && (
                        <Button size="xs" variant="ghost" onClick={() => markPaid(b.id)}>Marcar pagado</Button>
                      )}
                      {b.status === 'pagado' && (
                        <Button size="xs" variant="ghost" onClick={() => unmarkPaid(b.id)} title="Desmarcar (por si fue error)">Desmarcar</Button>
                      )}
                    </div>
                  } />
              ))}
            </div>
          )
        )}
      </div>
    </Modal>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="text-sm text-gray-500 py-4">{text}</p>;
}
function Row({ left, right }: { left: ReactNode; right: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <div className="text-sm text-gray-800 dark:text-gray-200 min-w-0">{left}</div>
      <div className="flex-shrink-0">{right}</div>
    </div>
  );
}
