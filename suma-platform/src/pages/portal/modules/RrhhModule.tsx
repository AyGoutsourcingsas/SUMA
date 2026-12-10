// ============================================================
// SUMA Platform — Módulo RRHH
// Empleados + buzón de solicitudes (vacaciones, desprendibles,
// certificados, afiliación a seguridad social -> cobro).
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import {
  Users, Plus, RefreshCw, Edit2, Trash2, Inbox, Check, X, Receipt, KeyRound,
} from 'lucide-react';
import {
  Card, Button, Badge, Alert, Spinner, Field, SelectField, Modal, EmptyState, StatCard,
} from '@/components/ui';
import { useActiveCompanyId, useCanEdit, useIsSuperAdmin } from '@/store/AppStore';
import { formatCOP } from '@/config/brand';
import {
  fetchEmployees, createEmployee, updateEmployee, deleteEmployee,
  fetchHrRequests, createHrRequest, updateHrRequest, billHrRequest,
  nextEmployeeCode, createEmployeeAccess,
  REQUEST_TYPE_LABEL, REQUEST_STATUS_LABEL,
  type Employee, type EmployeeInput, type HrRequest, type HrRequestType, type HrRequestStatus,
} from '@/services/modules/rrhh';

const STATUS_VARIANT: Record<HrRequestStatus, 'yellow' | 'blue' | 'green' | 'red' | 'gray'> = {
  pendiente: 'yellow', en_tramite: 'blue', aprobada: 'green', rechazada: 'red', tramitada: 'gray',
};

const EMPTY_EMP: EmployeeInput = {
  code: '', full_name: '', doc_id: '', position: '', area: '', contract_type: 'indefinido',
  start_date: null, base_salary: null, status: 'activo', email: '', phone: '', notes: '',
};

function currentPeriod(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function RrhhModule() {
  const companyId = useActiveCompanyId();
  const canEdit = useCanEdit();
  const isSuperAdmin = useIsSuperAdmin();

  const [tab, setTab] = useState<'empleados' | 'solicitudes'>('empleados');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [requests, setRequests] = useState<HrRequest[]>([]);

  // Empleado form
  const [showEmp, setShowEmp] = useState(false);
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [empForm, setEmpForm] = useState<EmployeeInput>({ ...EMPTY_EMP });
  const [deletingEmp, setDeletingEmp] = useState<Employee | null>(null);
  const [accessEmp, setAccessEmp] = useState<Employee | null>(null);  // crear login

  // Solicitud form
  const [showReq, setShowReq] = useState(false);
  const [reqType, setReqType] = useState<HrRequestType>('vacaciones');
  const [reqEmployee, setReqEmployee] = useState('');
  const [reqFrom, setReqFrom] = useState('');
  const [reqTo, setReqTo] = useState('');
  const [reqDetail, setReqDetail] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true); setError(null);
    try {
      const [e, r] = await Promise.all([fetchEmployees(), fetchHrRequests()]);
      setEmployees(e); setRequests(r);
    } catch (e: any) {
      setError(e?.message || 'No se pudo cargar RRHH. ¿Aplicaste la migración 020 en Supabase?');
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const stats = useMemo(() => ({
    total: employees.length,
    activos: employees.filter((e) => e.status === 'activo').length,
    pendientes: requests.filter((r) => r.status === 'pendiente').length,
  }), [employees, requests]);

  if (loading) return <div className="page-container flex justify-center py-20"><Spinner size="lg" /></div>;

  // ── Empleados ──
  const openCreateEmp = async () => {
    setEditingEmp(null);
    // Sugerir el próximo código automático (EMP-001, EMP-002…). El usuario
    // puede dejarlo o cambiarlo; si lo borra, la base lo autogenera igual.
    let code = '';
    if (companyId) { try { code = await nextEmployeeCode(companyId); } catch { code = ''; } }
    setEmpForm({ ...EMPTY_EMP, code });
    setShowEmp(true);
  };
  const openEditEmp = (e: Employee) => {
    setEditingEmp(e);
    setEmpForm({ code: e.code ?? '', full_name: e.full_name, doc_id: e.doc_id ?? '', position: e.position ?? '', area: e.area ?? '', contract_type: e.contract_type ?? 'indefinido', start_date: e.start_date, base_salary: e.base_salary, status: e.status, email: e.email ?? '', phone: e.phone ?? '', notes: e.notes ?? '' });
    setShowEmp(true);
  };
  const saveEmp = async () => {
    if (!empForm.full_name.trim()) { setError('El nombre del empleado es obligatorio.'); return; }
    if (!companyId) { setError('Selecciona una empresa activa.'); return; }
    setSaving(true); setError(null);
    try {
      if (editingEmp) await updateEmployee(editingEmp.id, empForm);
      else await createEmployee(companyId, empForm);
      setShowEmp(false); await load();
    } catch (e: any) { setError(e?.message || 'No se pudo guardar el empleado.'); }
    finally { setSaving(false); }
  };

  // ── Solicitudes ──
  const saveReq = async () => {
    if (!companyId) { setError('Selecciona una empresa activa.'); return; }
    setSaving(true); setError(null);
    try {
      await createHrRequest(companyId, {
        type: reqType,
        employee_id: reqEmployee || null,
        date_from: reqFrom || null,
        date_to: reqTo || null,
        detail: reqDetail || null,
      });
      setShowReq(false);
      setReqType('vacaciones'); setReqEmployee(''); setReqFrom(''); setReqTo(''); setReqDetail('');
      await load();
    } catch (e: any) { setError(e?.message || 'No se pudo radicar la solicitud.'); }
    finally { setSaving(false); }
  };

  const resolveReq = async (r: HrRequest, status: HrRequestStatus) => {
    try { await updateHrRequest(r.id, { status }); await load(); }
    catch (e: any) { setError(e?.message); }
  };

  const setCost = async (r: HrRequest, cost: number) => {
    try { await updateHrRequest(r.id, { extra_cost: cost }); await load(); }
    catch (e: any) { setError(e?.message); }
  };

  const bill = async (r: HrRequest) => {
    setInfo(null); setError(null);
    try {
      const res = await billHrRequest(r.id, currentPeriod());
      setInfo(res.facturado
        ? `Afiliación facturada por ${formatCOP(res.valor)} en el cobro de ${currentPeriod()}.`
        : `Afiliación marcada como tramitada. (El módulo Cobros no está disponible; aplica la migración 018 para generar el cargo.)`);
      await load();
    } catch (e: any) { setError(e?.message || 'No se pudo facturar la afiliación.'); }
  };

  return (
    <div className="page-container">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <Users className="w-7 h-7 text-suma-600" />
          <h1 className="text-2xl font-heading font-bold text-gray-900 dark:text-white">RRHH</h1>
        </div>
        <Button variant="ghost" onClick={load} leftIcon={<RefreshCw className="w-4 h-4" />}>Actualizar</Button>
      </div>

      {error && <Alert type="error" className="mb-4">{error}</Alert>}
      {info && <Alert type="success" className="mb-4">{info}</Alert>}

      <div className="grid grid-cols-3 gap-4 mb-6">
        <StatCard title="Colaboradores" value={stats.total} icon={<Users className="w-5 h-5" />} color="blue" />
        <StatCard title="Activos" value={stats.activos} icon={<Check className="w-5 h-5" />} color="green" />
        <StatCard title="Solicitudes pendientes" value={stats.pendientes} icon={<Inbox className="w-5 h-5" />} color="orange" />
      </div>

      {/* Tabs */}
      <div className="inline-flex p-1 rounded-xl bg-gray-100 dark:bg-ink-700 gap-1 mb-6">
        {(['empleados', 'solicitudes'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
              tab === t ? 'bg-white dark:bg-ink-800 text-suma-700 dark:text-suma-300 shadow-card' : 'text-gray-500 dark:text-gray-400'
            }`}>
            {t === 'empleados' ? 'Empleados' : 'Solicitudes'}
          </button>
        ))}
      </div>

      {tab === 'empleados' ? (
        <>
          {canEdit && <div className="mb-4"><Button onClick={openCreateEmp} leftIcon={<Plus className="w-4 h-4" />}>Nuevo colaborador</Button></div>}
          <Card>
            {employees.length === 0 ? (
              <EmptyState icon={<Users className="w-12 h-12" />} title="Sin empleados"
                description={canEdit ? 'Agrega tu primer colaborador.' : 'No hay empleados registrados.'} />
            ) : (
              <div className="overflow-x-auto">
                <table className="suma-table">
                  <thead><tr><th>Código</th><th>Nombre</th><th>Cargo</th><th>Área</th><th>Contrato</th><th>Ingreso</th><th>Estado</th><th>Acceso</th><th></th></tr></thead>
                  <tbody>
                    {employees.map((e) => (
                      <tr key={e.id}>
                        <td className="font-mono text-xs text-gray-500">{e.code || '—'}</td>
                        <td className="font-semibold text-gray-900 dark:text-white">{e.full_name}</td>
                        <td className="text-sm">{e.position || '—'}</td>
                        <td className="text-sm text-gray-500">{e.area || '—'}</td>
                        <td className="text-sm text-gray-500">{e.contract_type || '—'}</td>
                        <td className="text-sm text-gray-500">{e.start_date || '—'}</td>
                        <td><Badge variant={e.status === 'activo' ? 'green' : e.status === 'vacaciones' ? 'yellow' : 'gray'}>{e.status}</Badge></td>
                        <td>
                          {e.auth_id
                            ? <Badge variant="green">Con acceso</Badge>
                            : isSuperAdmin
                              ? <Button size="xs" variant="ghost" onClick={() => setAccessEmp(e)} leftIcon={<KeyRound className="w-3.5 h-3.5" />}>Crear acceso</Button>
                              : <span className="text-xs text-gray-400">Sin acceso</span>}
                        </td>
                        <td>
                          {canEdit && (
                            <div className="flex items-center gap-1">
                              <button onClick={() => openEditEmp(e)} className="p-1.5 text-gray-400 hover:text-suma-600 rounded"><Edit2 className="w-4 h-4" /></button>
                              <button onClick={() => setDeletingEmp(e)} className="p-1.5 text-gray-400 hover:text-red-600 rounded"><Trash2 className="w-4 h-4" /></button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      ) : (
        <>
          {canEdit && <div className="mb-4"><Button onClick={() => setShowReq(true)} leftIcon={<Plus className="w-4 h-4" />}>Nueva solicitud</Button></div>}
          <Card>
            {requests.length === 0 ? (
              <EmptyState icon={<Inbox className="w-12 h-12" />} title="Sin solicitudes"
                description="Aquí llegan vacaciones, desprendibles, certificados y afiliaciones a seguridad social." />
            ) : (
              <div className="overflow-x-auto">
                <table className="suma-table">
                  <thead><tr><th>Tipo</th><th>Empleado</th><th>Detalle</th><th>Estado</th><th>Acciones</th></tr></thead>
                  <tbody>
                    {requests.map((r) => (
                      <tr key={r.id}>
                        <td className="font-medium">{REQUEST_TYPE_LABEL[r.type]}</td>
                        <td className="text-sm">{r.employee_name || '—'}</td>
                        <td className="text-xs text-gray-500">
                          {r.type === 'vacaciones' && r.date_from ? `${r.date_from} → ${r.date_to ?? ''}` : (r.detail || '—')}
                          {r.type === 'afiliacion_ss' && (
                            <span className="ml-1">
                              {r.extra_cost ? ` · ${formatCOP(r.extra_cost)}` : ''}
                              {r.billed ? ' · facturada' : ''}
                            </span>
                          )}
                        </td>
                        <td><Badge variant={STATUS_VARIANT[r.status]}>{REQUEST_STATUS_LABEL[r.status]}</Badge></td>
                        <td>
                          <div className="flex items-center gap-1 flex-wrap">
                            {canEdit && r.status === 'pendiente' && (
                              <>
                                <Button size="xs" variant="secondary" onClick={() => resolveReq(r, 'aprobada')} leftIcon={<Check className="w-3.5 h-3.5" />}>Aprobar</Button>
                                <Button size="xs" variant="ghost" onClick={() => resolveReq(r, 'rechazada')} leftIcon={<X className="w-3.5 h-3.5" />}>Rechazar</Button>
                              </>
                            )}
                            {/* Afiliación SS: el superadmin fija costo y factura */}
                            {isSuperAdmin && r.type === 'afiliacion_ss' && !r.billed && (
                              <>
                                <input
                                  type="number" placeholder="Costo" defaultValue={r.extra_cost ?? ''}
                                  onBlur={(e) => e.target.value && setCost(r, Number(e.target.value))}
                                  className="w-24 px-2 py-1 rounded border border-gray-300 dark:border-ink-border text-xs bg-white dark:bg-ink-700"
                                />
                                <Button size="xs" onClick={() => bill(r)} leftIcon={<Receipt className="w-3.5 h-3.5" />}>Facturar</Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {/* Modal empleado */}
      <Modal isOpen={showEmp} onClose={() => setShowEmp(false)} title={editingEmp ? 'Editar colaborador' : 'Nuevo colaborador'} size="xl">
        <div className="p-6 space-y-4">
          {error && <Alert type="error">{error}</Alert>}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Código" value={empForm.code ?? ''} onChange={(e) => setEmpForm((f) => ({ ...f, code: e.target.value }))} placeholder="EMP-001" />
            <Field label="Documento" value={empForm.doc_id ?? ''} onChange={(e) => setEmpForm((f) => ({ ...f, doc_id: e.target.value }))} placeholder="Cédula" />
            <div className="col-span-2"><Field label="Nombre completo *" required value={empForm.full_name} onChange={(e) => setEmpForm((f) => ({ ...f, full_name: e.target.value }))} /></div>
            <Field label="Cargo" value={empForm.position ?? ''} onChange={(e) => setEmpForm((f) => ({ ...f, position: e.target.value }))} />
            <Field label="Área" value={empForm.area ?? ''} onChange={(e) => setEmpForm((f) => ({ ...f, area: e.target.value }))} />
            <SelectField label="Contrato" value={empForm.contract_type ?? 'indefinido'} onChange={(e) => setEmpForm((f) => ({ ...f, contract_type: e.target.value }))}>
              <option value="indefinido">Término indefinido</option>
              <option value="termino_fijo">Término fijo</option>
              <option value="prestacion">Prestación de servicios</option>
              <option value="obra_labor">Obra o labor</option>
              <option value="aprendizaje">Aprendizaje</option>
            </SelectField>
            <SelectField label="Estado" value={empForm.status} onChange={(e) => setEmpForm((f) => ({ ...f, status: e.target.value }))}>
              <option value="activo">Activo</option><option value="vacaciones">Vacaciones</option><option value="inactivo">Inactivo</option>
            </SelectField>
            <Field label="Fecha de ingreso" type="date" value={empForm.start_date ?? ''} onChange={(e) => setEmpForm((f) => ({ ...f, start_date: e.target.value || null }))} />
            <Field label="Salario base" type="number" value={empForm.base_salary ?? ''} onChange={(e) => setEmpForm((f) => ({ ...f, base_salary: e.target.value ? Number(e.target.value) : null }))} />
            <Field label="Correo" value={empForm.email ?? ''} onChange={(e) => setEmpForm((f) => ({ ...f, email: e.target.value }))} />
            <Field label="Teléfono" value={empForm.phone ?? ''} onChange={(e) => setEmpForm((f) => ({ ...f, phone: e.target.value }))} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowEmp(false)}>Cancelar</Button>
            <Button onClick={saveEmp} loading={saving}>{editingEmp ? 'Guardar' : 'Crear'}</Button>
          </div>
        </div>
      </Modal>

      {/* Modal solicitud */}
      <Modal isOpen={showReq} onClose={() => setShowReq(false)} title="Nueva solicitud" size="lg">
        <div className="p-6 space-y-4">
          {error && <Alert type="error">{error}</Alert>}
          <div className="grid grid-cols-2 gap-3">
            <SelectField label="Tipo de solicitud" value={reqType} onChange={(e) => setReqType(e.target.value as HrRequestType)}>
              {(Object.keys(REQUEST_TYPE_LABEL) as HrRequestType[]).map((t) => <option key={t} value={t}>{REQUEST_TYPE_LABEL[t]}</option>)}
            </SelectField>
            <SelectField label="Empleado" value={reqEmployee} onChange={(e) => setReqEmployee(e.target.value)}>
              <option value="">(Opcional)</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
            </SelectField>
            {reqType === 'vacaciones' && (
              <>
                <Field label="Desde" type="date" value={reqFrom} onChange={(e) => setReqFrom(e.target.value)} />
                <Field label="Hasta" type="date" value={reqTo} onChange={(e) => setReqTo(e.target.value)} />
              </>
            )}
            <div className="col-span-2">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                {reqType === 'afiliacion_ss' ? 'Datos de la persona a afiliar' : 'Detalle / motivo'}
              </label>
              <textarea value={reqDetail} onChange={(e) => setReqDetail(e.target.value)} rows={2}
                className="w-full px-3.5 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:border-suma-500 focus:ring-1 focus:ring-suma-500" />
            </div>
          </div>
          {reqType === 'afiliacion_ss' && (
            <Alert type="info">La afiliación a seguridad social la tramita SUMA. Al cierre de mes se genera un cargo por el trámite en tu módulo de Cobros.</Alert>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowReq(false)}>Cancelar</Button>
            <Button onClick={saveReq} loading={saving}>Radicar solicitud</Button>
          </div>
        </div>
      </Modal>

      {/* Crear acceso (login) del empleado */}
      {accessEmp && companyId && (
        <CreateAccessModal
          employee={accessEmp}
          companyId={companyId}
          onClose={() => setAccessEmp(null)}
          onDone={() => { setAccessEmp(null); setInfo('Acceso creado. Comparte el correo y la contraseña con el empleado.'); load(); }}
        />
      )}

      {/* Eliminar empleado */}
      <Modal isOpen={!!deletingEmp} onClose={() => setDeletingEmp(null)} title="Eliminar colaborador" size="sm">
        <div className="p-6 space-y-4">
          <p>¿Eliminar a <strong>{deletingEmp?.full_name}</strong>?</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeletingEmp(null)}>Cancelar</Button>
            <Button variant="danger" onClick={async () => { if (deletingEmp) { await deleteEmployee(deletingEmp.id); setDeletingEmp(null); await load(); } }} leftIcon={<Trash2 className="w-4 h-4" />}>Eliminar</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

// Genera un login para un empleado. El correo se precarga de su ficha.
// Queda ligado a employees.auth_id (migración 028). Va por Netlify Function.
function CreateAccessModal({
  employee, companyId, onClose, onDone,
}: {
  employee: Employee;
  companyId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [email, setEmail] = useState(employee.email ?? '');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'admin' | 'editor' | 'user' | 'viewer'>('editor');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    if (!email.trim()) { setErr('El correo es obligatorio.'); return; }
    if (password.length < 8) { setErr('La contraseña debe tener al menos 8 caracteres.'); return; }
    setSaving(true); setErr(null);
    try {
      await createEmployeeAccess({
        employeeId: employee.id, email: email.trim(), password,
        name: employee.full_name, companyId, role,
      });
      onDone();
    } catch (e: any) { setErr(e?.message || 'No se pudo crear el acceso.'); } finally { setSaving(false); }
  };

  return (
    <Modal isOpen onClose={onClose} title={`Crear acceso · ${employee.full_name}`} size="md">
      <div className="p-6 space-y-4">
        {err && <Alert type="error">{err}</Alert>}
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Se creará un usuario para que <strong>{employee.full_name}</strong> entre a SUMA, vea sus tareas
          y fiche su turno en Productividad. Cuenta para el tope de usuarios del plan.
        </p>
        <Field label="Correo *" required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="empleado@empresa.com" />
        <Field label="Contraseña temporal *" required value={password} onChange={(e) => setPassword(e.target.value)}
          placeholder="Mínimo 8 caracteres" hint="El empleado puede cambiarla luego desde '¿Olvidaste tu contraseña?'." />
        <SelectField label="Rol" value={role} onChange={(e) => setRole(e.target.value as 'admin' | 'editor' | 'user' | 'viewer')}>
          <option value="editor">Editor (ejecuta y marca sus tareas)</option>
          <option value="viewer">Consulta (solo lectura)</option>
          <option value="admin">Administrador (configura la empresa)</option>
        </SelectField>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} loading={saving} leftIcon={<KeyRound className="w-4 h-4" />}>Crear acceso</Button>
        </div>
      </div>
    </Modal>
  );
}
