// ============================================================
// SUMA Platform — Módulo RRHH
// Empleados + buzón de solicitudes (vacaciones, desprendibles,
// certificados, afiliación a seguridad social -> cobro).
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import {
  Users, Plus, RefreshCw, Edit2, Trash2, Inbox, Check, X, Receipt, KeyRound, ListChecks,
} from 'lucide-react';
import {
  Card, Button, Badge, Alert, Spinner, Field, SelectField, Modal, EmptyState, StatCard,
} from '@/components/ui';
import { useActiveCompanyId, useCanEdit, useIsSuperAdmin } from '@/store/AppStore';
import { formatCOP } from '@/config/brand';
import { sendEmail } from '@/services/email';
import { supabase } from '@/services/supabase';
import { isArchived, type ArchiveView } from '@/lib/archive';
import {
  fetchEmployees, createEmployee, updateEmployee, deleteEmployee,
  fetchHrRequests, createHrRequest, updateHrRequest, billHrRequest,
  nextEmployeeCode, createEmployeeAccess,
  fetchHrConcepts, fetchRequestTasks, setRequestTaskStatus,
  REQUEST_TYPE_LABEL, REQUEST_STATUS_LABEL,
  type Employee, type EmployeeInput, type HrRequest, type HrRequestType, type HrRequestStatus,
  type HrConcept, type HrRequestTask, type HrTaskStatus,
} from '@/services/modules/rrhh';

const STATUS_VARIANT: Record<HrRequestStatus, 'yellow' | 'blue' | 'green' | 'red' | 'gray'> = {
  pendiente: 'yellow', en_tramite: 'blue', aprobada: 'green', rechazada: 'red', tramitada: 'gray', finalizada: 'green',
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
  const [concepts, setConcepts] = useState<HrConcept[]>([]);
  const [processReq, setProcessReq] = useState<HrRequest | null>(null);   // ver checklist del proceso
  const [reqView, setReqView] = useState<ArchiveView>('activas');          // activas / finalizadas (archivo)
  const [reqQuery, setReqQuery] = useState('');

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
  const [reqConcept, setReqConcept] = useState('');   // concepto/proceso (opcional)
  const [reqQty, setReqQty] = useState(1);            // nº de personas
  const [reqProfile, setReqProfile] = useState('');   // perfil / detalles del cargo
  const [reqPayMode, setReqPayMode] = useState<'siguiente_factura' | 'inmediato'>('siguiente_factura');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true); setError(null);
    try {
      const [e, r, c] = await Promise.all([fetchEmployees(), fetchHrRequests(), fetchHrConcepts().catch(() => [])]);
      setEmployees(e); setRequests(r); setConcepts(c);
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

  // Solicitudes visibles según vista (activas / archivo de finalizadas) + buscador.
  const visibleRequests = useMemo(() => {
    const q = reqQuery.trim().toLowerCase();
    return requests.filter((r) => {
      const archived = isArchived(r.closed_at);
      if (reqView === 'finalizadas' ? !archived : archived) return false;
      if (q) {
        const hay = `${REQUEST_TYPE_LABEL[r.type]} ${r.employee_name ?? ''} ${r.detail ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [requests, reqView, reqQuery]);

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
      const concept = concepts.find((c) => c.id === reqConcept);
      await createHrRequest(companyId, {
        type: reqType,
        employee_id: reqEmployee || null,
        date_from: reqFrom || null,
        date_to: reqTo || null,
        detail: reqDetail || null,
        concept_id: reqConcept || null,
        qty: reqConcept ? reqQty : 1,
        profile_desc: reqConcept ? (reqProfile || null) : null,
        unit_price: concept?.unit_price ?? 0,
        pay_mode: reqPayMode,
      });
      setShowReq(false);
      setReqType('vacaciones'); setReqEmployee(''); setReqFrom(''); setReqTo(''); setReqDetail('');
      setReqConcept(''); setReqQty(1); setReqProfile(''); setReqPayMode('siguiente_factura');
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
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            {canEdit ? <Button onClick={() => setShowReq(true)} leftIcon={<Plus className="w-4 h-4" />}>Nueva solicitud</Button> : <span />}
            <div className="flex items-center gap-2">
              <div className="inline-flex p-1 rounded-lg bg-gray-100 dark:bg-ink-700 gap-1">
                {(['activas', 'finalizadas'] as ArchiveView[]).map((v) => (
                  <button key={v} onClick={() => setReqView(v)}
                    className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${reqView === v ? 'bg-white dark:bg-ink-800 text-suma-700 dark:text-suma-300 shadow-card' : 'text-gray-500 dark:text-gray-400'}`}>
                    {v === 'activas' ? 'Activas' : 'Finalizadas'}
                  </button>
                ))}
              </div>
              <input value={reqQuery} onChange={(e) => setReqQuery(e.target.value)} placeholder="Buscar solicitud…"
                className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 w-44" />
            </div>
          </div>
          {reqView === 'finalizadas' && <p className="text-xs text-gray-400 mb-3">Solicitudes cerradas hace 5 días o más, archivadas para consulta.</p>}
          <Card>
            {visibleRequests.length === 0 ? (
              <EmptyState icon={<Inbox className="w-12 h-12" />} title="Sin solicitudes"
                description="Aquí llegan vacaciones, desprendibles, certificados y afiliaciones a seguridad social." />
            ) : (
              <div className="overflow-x-auto">
                <table className="suma-table">
                  <thead><tr><th>Tipo</th><th>Empleado</th><th>Detalle</th><th>Estado</th><th>Acciones</th></tr></thead>
                  <tbody>
                    {visibleRequests.map((r) => (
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
                            {r.concept_id && (
                              <Button size="xs" variant="secondary" onClick={() => setProcessReq(r)} leftIcon={<ListChecks className="w-3.5 h-3.5" />}>Ver proceso</Button>
                            )}
                            {canEdit && r.status === 'pendiente' && !r.concept_id && (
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
            {concepts.length > 0 && (
              <div className="col-span-2">
                <SelectField label="Servicio / proceso (opcional)" value={reqConcept} onChange={(e) => setReqConcept(e.target.value)}
                  hint="Si eliges un servicio (ej. Proceso de entrevista), SUMA lo gestiona paso a paso y se cobra según su precio.">
                  <option value="">(Sin servicio)</option>
                  {concepts.map((c) => <option key={c.id} value={c.id}>{c.name}{c.unit_price ? ` — ${formatCOP(c.unit_price)}` : ''}</option>)}
                </SelectField>
              </div>
            )}
            {reqConcept && (
              <>
                <Field label="Cantidad de personas" type="number" value={reqQty} onChange={(e) => setReqQty(Math.max(1, Number(e.target.value)))} />
                <SelectField label="¿Cómo pagar?" value={reqPayMode} onChange={(e) => setReqPayMode(e.target.value as 'siguiente_factura' | 'inmediato')}>
                  <option value="siguiente_factura">Sumar a mi próxima factura</option>
                  <option value="inmediato">Pagar de inmediato (próximamente)</option>
                </SelectField>
                <div className="col-span-2">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Perfil / detalles del cargo que buscas</label>
                  <textarea value={reqProfile} onChange={(e) => setReqProfile(e.target.value)} rows={2}
                    placeholder="Cargo, funciones, requisitos, salario, ciudad… (para publicar la vacante)"
                    className="w-full px-3.5 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:border-suma-500 focus:ring-1 focus:ring-suma-500" />
                </div>
                {(() => {
                  const c = concepts.find((x) => x.id === reqConcept);
                  const total = (c?.unit_price ?? 0) * reqQty;
                  return total > 0 ? (
                    <div className="col-span-2 bg-gray-50 dark:bg-ink-700 rounded-lg px-4 py-2 flex justify-between text-sm">
                      <span className="text-gray-500">Total estimado ({reqQty} × {formatCOP(c?.unit_price ?? 0)})</span>
                      <span className="font-bold text-suma-700 dark:text-suma-300">{formatCOP(total)}</span>
                    </div>
                  ) : null;
                })()}
              </>
            )}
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

      {/* Proceso: checklist de tareas de una solicitud.
          En el PORTAL (empresa) es SOLO LECTURA: la empresa ve el avance,
          pero quien ejecuta los pasos es ops desde la consola. */}
      {processReq && (
        <ProcessModal
          request={processReq}
          canEdit={false}
          onClose={() => setProcessReq(null)}
          onChanged={load}
        />
      )}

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

// Proceso de una solicitud: checklist de tareas (plantilla del concepto).
// Al marcar una tarea como hecha, si notify_client, avisa al cliente por correo.
// Cuando todas quedan hechas, la solicitud se finaliza (trigger en BD).
function ProcessModal({
  request, canEdit, onClose, onChanged,
}: {
  request: HrRequest; canEdit: boolean; onClose: () => void; onChanged: () => void;
}) {
  const [tasks, setTasks] = useState<HrRequestTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const load = async () => {
    setLoading(true); setErr(null);
    try { setTasks(await fetchRequestTasks(request.id)); }
    catch (e: any) { setErr(e?.message || 'No se pudieron cargar las tareas.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [request.id]);

  const done = tasks.filter((t) => t.status === 'hecha').length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;

  // Correo del admin/owner de la empresa de la solicitud (para notificar).
  const clientEmail = async (): Promise<string | null> => {
    const { data } = await supabase
      .from('company_users').select('email')
      .eq('company_id', request.company_id).in('role', ['admin', 'owner']).limit(1).maybeSingle();
    return (data as any)?.email ?? null;
  };

  const setStatus = async (t: HrRequestTask, status: HrTaskStatus) => {
    setBusy(t.id); setErr(null); setInfo(null);
    try {
      const res = await setRequestTaskStatus(t.id, status);
      // Notificar al cliente cuando se CIERRA un paso marcado para notificar.
      if (status === 'hecha' && t.notify_client) {
        const to = await clientEmail();
        if (to) {
          await sendEmail({
            to,
            subject: `SUMA · Avance de tu solicitud: ${t.title}`,
            html: `<p>Hola,</p><p>Tu solicitud de RRHH avanzó: completamos el paso <strong>${t.title}</strong>.</p>
                   <p>Progreso: ${res.done} de ${res.total} pasos.</p>
                   <p>Gracias por confiar en SUMA.</p>`,
          }).catch(() => undefined);
        }
      }
      if (res.done === res.total && res.total > 0) setInfo('¡Proceso completado! La solicitud quedó finalizada.');
      await load();
      onChanged();
    } catch (e: any) { setErr(e?.message || 'No se pudo actualizar la tarea.'); }
    finally { setBusy(null); }
  };

  return (
    <Modal isOpen onClose={onClose} title={`Proceso · ${REQUEST_TYPE_LABEL[request.type]}`} size="lg">
      <div className="p-6 space-y-4">
        {err && <Alert type="error">{err}</Alert>}
        {info && <Alert type="success">{info}</Alert>}
        {!canEdit && (
          <Alert type="info">Este es el avance de tu solicitud. El equipo de SUMA ejecuta cada paso y te notifica al cerrarlo.</Alert>
        )}

        {/* Barra de progreso */}
        <div>
          <div className="flex justify-between text-xs text-gray-500 mb-1">
            <span>Progreso del proceso</span><span>{done} / {tasks.length} ({pct}%)</span>
          </div>
          <div className="h-2 bg-gray-100 dark:bg-ink-700 rounded-full overflow-hidden">
            <div className="h-full bg-suma-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
          </div>
        </div>

        {loading ? <div className="flex justify-center py-8"><Spinner /></div> : (
          <div className="divide-y divide-gray-100 dark:divide-ink-border">
            {tasks.length === 0 ? (
              <p className="text-sm text-gray-500 py-4">Esta solicitud no tiene pasos de proceso.</p>
            ) : tasks.map((t) => (
              <div key={t.id} className="flex items-start justify-between gap-3 py-3">
                <div className="flex items-start gap-3 min-w-0">
                  <button
                    disabled={!canEdit || busy === t.id}
                    onClick={() => setStatus(t, t.status === 'hecha' ? 'pendiente' : 'hecha')}
                    className={`mt-0.5 w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0 ${
                      t.status === 'hecha' ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-gray-300 dark:border-ink-border'
                    } ${!canEdit ? 'opacity-50 cursor-not-allowed' : ''}`}>
                    {t.status === 'hecha' && <Check className="w-3.5 h-3.5" />}
                  </button>
                  <div className="min-w-0">
                    <p className={`text-sm font-medium ${t.status === 'hecha' ? 'line-through text-gray-400' : 'text-gray-900 dark:text-white'}`}>
                      {t.position}. {t.title}
                    </p>
                    {t.description && <p className="text-xs text-gray-400">{t.description}</p>}
                    {t.done_at && <p className="text-[11px] text-emerald-600">Completado {new Date(t.done_at).toLocaleDateString('es-CO')}</p>}
                  </div>
                </div>
                {t.notify_client && <Badge variant="blue">avisa al cliente</Badge>}
              </div>
            ))}
          </div>
        )}
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>Cerrar</Button>
        </div>
      </div>
    </Modal>
  );
}
