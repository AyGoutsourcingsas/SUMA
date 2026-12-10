// ============================================================
// SUMA Platform — Nómina + Productividad (ley Colombia)
// Pestañas: Productividad (fichaje+horas), Incapacidades, Nómina.
// Los parámetros de ley son configurables por año.
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import {
  Clock, CalendarDays, Wallet, Play, Check, X, RefreshCw, FileText, Settings2, Plus, Download,
} from 'lucide-react';
import {
  Card, CardHeader, CardBody, Button, Badge, Alert, Spinner, Field, SelectField, Modal, EmptyState,
} from '@/components/ui';
import { useActiveCompanyId, useCanEdit, useIsAdmin } from '@/store/AppStore';
import { formatCOP } from '@/config/brand';
import { fetchEmployees, type Employee } from '@/services/modules/rrhh';
import {
  punch, fetchTimeEntries, computeWorkedHours,
  fetchIncapacities, createIncapacity, setIncapacityStatus,
  fetchPayrollParams, savePayrollParams, runPayroll, fetchPayrollRuns, fetchPayslips, markPayslipSent,
  type TimeEntry, type TimeEvent, type Incapacity, type PayrollParams, type PayrollRun, type Payslip,
} from '@/services/modules/nomina';
import { sendEmail } from '@/services/email';

type Tab = 'productividad' | 'incapacidades' | 'nomina';
const YEAR = new Date().getFullYear();
function thisPeriod() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }

export default function NominaModule() {
  const companyId = useActiveCompanyId();
  const canEdit = useCanEdit();
  const isAdmin = useIsAdmin();

  const [tab, setTab] = useState<Tab>('productividad');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);

  const load = async () => {
    setLoading(true); setError(null);
    try { setEmployees(await fetchEmployees()); }
    catch (e: any) { setError(e?.message || 'No se pudo cargar. ¿Aplicaste las migraciones 022 y 023 en Supabase?'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  if (loading) return <div className="page-container flex justify-center py-20"><Spinner size="lg" /></div>;

  return (
    <div className="page-container">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <Wallet className="w-7 h-7 text-suma-600" />
          <h1 className="text-2xl font-heading font-bold text-gray-900 dark:text-white">Nómina y Productividad</h1>
        </div>
        <Button variant="ghost" onClick={load} leftIcon={<RefreshCw className="w-4 h-4" />}>Actualizar</Button>
      </div>

      {error && <Alert type="error" className="mb-4">{error}</Alert>}
      {info && <Alert type="success" className="mb-4">{info}</Alert>}

      <div className="inline-flex p-1 rounded-xl bg-gray-100 dark:bg-ink-700 gap-1 mb-6">
        {([['productividad', 'Productividad'], ['incapacidades', 'Incapacidades'], ['nomina', 'Nómina']] as [Tab, string][]).map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
              tab === k ? 'bg-white dark:bg-ink-800 text-suma-700 dark:text-suma-300 shadow-card' : 'text-gray-500 dark:text-gray-400'
            }`}>{label}</button>
        ))}
      </div>

      {tab === 'productividad' && <ProductividadTab companyId={companyId} employees={employees} canEdit={canEdit} />}
      {tab === 'incapacidades' && <IncapacidadesTab companyId={companyId} employees={employees} isAdmin={isAdmin} onChange={load} setError={setError} />}
      {tab === 'nomina' && <NominaTab companyId={companyId} isAdmin={isAdmin} setError={setError} setInfo={setInfo} />}
    </div>
  );
}

// ─────────────────────────────────────────── Productividad
function ProductividadTab({ companyId, employees, canEdit }: { companyId: string; employees: Employee[]; canEdit: boolean }) {
  const [empId, setEmpId] = useState('');
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  const load = async () => { if (empId) setEntries(await fetchTimeEntries(empId, today)); };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [empId]);

  const hours = useMemo(() => computeWorkedHours(entries), [entries]);

  const doPunch = async (event: TimeEvent) => {
    if (!empId) { setMsg('Elige un empleado primero.'); return; }
    setMsg(null);
    try { await punch(companyId, empId, event); await load(); } catch (e: any) { setMsg(e?.message); }
  };

  const BTNS: [TimeEvent, string][] = [
    ['entrada', 'Entrada'], ['break_inicio', 'Inicia break'], ['break_fin', 'Fin break'],
    ['almuerzo_inicio', 'Inicia almuerzo'], ['almuerzo_fin', 'Fin almuerzo'], ['salida', 'Salida'],
  ];

  return (
    <div className="space-y-5">
      <Card>
        <CardBody>
          <div className="flex flex-wrap items-end gap-3 mb-4">
            <SelectField label="Empleado" value={empId} onChange={(e) => setEmpId(e.target.value)} className="w-64">
              <option value="">— Selecciona —</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
            </SelectField>
            <div className="flex items-center gap-2 bg-suma-50 dark:bg-suma-950 rounded-lg px-4 py-2">
              <Clock className="w-4 h-4 text-suma-600" />
              <span className="text-sm">Hoy: <strong className="font-mono">{hours.toFixed(2)} h</strong></span>
            </div>
          </div>
          {msg && <Alert type="error" className="mb-3">{msg}</Alert>}
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              {BTNS.map(([ev, label]) => (
                <Button key={ev} variant="secondary" size="sm" onClick={() => doPunch(ev)} disabled={!empId}>{label}</Button>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader><h3 className="font-semibold text-gray-900 dark:text-white">Fichajes de hoy</h3></CardHeader>
        <CardBody>
          {entries.length === 0 ? (
            <p className="text-sm text-gray-500">Sin fichajes hoy para este empleado.</p>
          ) : (
            <div className="space-y-1.5">
              {entries.map((e) => (
                <div key={e.id} className="flex justify-between text-sm border-b border-gray-100 dark:border-ink-border py-1.5 last:border-0">
                  <span className="capitalize">{e.event.replace('_', ' ')}</span>
                  <span className="font-mono text-gray-500">{new Date(e.at).toLocaleTimeString('es-CO')}</span>
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

// ─────────────────────────────────────────── Incapacidades
function IncapacidadesTab({ companyId, employees, isAdmin, onChange, setError }: {
  companyId: string; employees: Employee[]; isAdmin: boolean; onChange: () => void; setError: (s: string | null) => void;
}) {
  const [items, setItems] = useState<Incapacity[]>([]);
  const [loading, setLoading] = useState(true);
  const [show, setShow] = useState(false);
  const [form, setForm] = useState({ employee_id: '', kind: 'enfermedad_general', date_from: '', date_to: '', note: '' });
  const [saving, setSaving] = useState(false);

  const load = async () => { setLoading(true); try { setItems(await fetchIncapacities()); } finally { setLoading(false); } };
  useEffect(() => { load(); }, []);

  const save = async () => {
    if (!form.employee_id || !form.date_from || !form.date_to) { setError('Empleado y fechas son obligatorios.'); return; }
    setSaving(true); setError(null);
    try { await createIncapacity(companyId, form); setShow(false); setForm({ employee_id: '', kind: 'enfermedad_general', date_from: '', date_to: '', note: '' }); await load(); onChange(); }
    catch (e: any) { setError(e?.message); } finally { setSaving(false); }
  };

  const resolve = async (i: Incapacity, status: 'aprobada' | 'rechazada') => {
    try { await setIncapacityStatus(i.id, status); await load(); } catch (e: any) { setError(e?.message); }
  };

  if (loading) return <div className="flex justify-center py-10"><Spinner /></div>;

  return (
    <div className="space-y-4">
      <div><Button onClick={() => setShow(true)} leftIcon={<Plus className="w-4 h-4" />}>Subir incapacidad</Button></div>
      <Card>
        {items.length === 0 ? (
          <EmptyState icon={<CalendarDays className="w-12 h-12" />} title="Sin incapacidades" description="Sube una incapacidad para que el admin la apruebe." />
        ) : (
          <div className="overflow-x-auto">
            <table className="suma-table">
              <thead><tr><th>Empleado</th><th>Tipo</th><th>Desde</th><th>Hasta</th><th>Días</th><th>Estado</th><th></th></tr></thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id}>
                    <td className="font-medium">{i.employee_name}</td>
                    <td className="text-sm">{i.kind.replace('_', ' ')}</td>
                    <td className="text-sm">{i.date_from}</td>
                    <td className="text-sm">{i.date_to}</td>
                    <td className="font-mono">{i.days}</td>
                    <td><Badge variant={i.status === 'aprobada' ? 'green' : i.status === 'rechazada' ? 'red' : 'yellow'}>{i.status}</Badge></td>
                    <td>
                      {isAdmin && i.status === 'pendiente' && (
                        <div className="flex gap-1">
                          <Button size="xs" variant="secondary" onClick={() => resolve(i, 'aprobada')} leftIcon={<Check className="w-3.5 h-3.5" />}>Aprobar</Button>
                          <Button size="xs" variant="ghost" onClick={() => resolve(i, 'rechazada')} leftIcon={<X className="w-3.5 h-3.5" />}>Rechazar</Button>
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

      <Modal isOpen={show} onClose={() => setShow(false)} title="Subir incapacidad" size="md">
        <div className="p-6 space-y-4">
          <SelectField label="Empleado *" value={form.employee_id} onChange={(e) => setForm({ ...form, employee_id: e.target.value })}>
            <option value="">— Selecciona —</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
          </SelectField>
          <SelectField label="Tipo" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
            <option value="enfermedad_general">Enfermedad general</option>
            <option value="laboral">Accidente laboral</option>
            <option value="maternidad">Maternidad / paternidad</option>
          </SelectField>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Desde *" type="date" value={form.date_from} onChange={(e) => setForm({ ...form, date_from: e.target.value })} />
            <Field label="Hasta *" type="date" value={form.date_to} onChange={(e) => setForm({ ...form, date_to: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShow(false)}>Cancelar</Button>
            <Button onClick={save} loading={saving}>Subir</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

// ─────────────────────────────────────────── Nómina
function NominaTab({ companyId, isAdmin, setError, setInfo }: {
  companyId: string; isAdmin: boolean; setError: (s: string | null) => void; setInfo: (s: string | null) => void;
}) {
  const [params, setParams] = useState<PayrollParams | null>(null);
  const [runs, setRuns] = useState<PayrollRun[]>([]);
  const [payslips, setPayslips] = useState<Payslip[]>([]);
  const [selectedRun, setSelectedRun] = useState<string>('');
  const [period, setPeriod] = useState(thisPeriod());
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [showParams, setShowParams] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [p, r] = await Promise.all([fetchPayrollParams(companyId, YEAR), fetchPayrollRuns()]);
      setParams(p); setRuns(r);
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);
  useEffect(() => { if (selectedRun) fetchPayslips(selectedRun).then(setPayslips); }, [selectedRun]);

  if (loading) return <div className="flex justify-center py-10"><Spinner /></div>;

  const liquidar = async () => {
    setWorking(true); setError(null); setInfo(null);
    try {
      const res = await runPayroll(companyId, period, YEAR);
      setInfo(`Nómina de ${period} liquidada. Neto total: ${formatCOP(res.total_neto)}.`);
      await load();
      setSelectedRun(res.run_id);
    } catch (e: any) { setError(e?.message || 'No se pudo liquidar.'); }
    finally { setWorking(false); }
  };

  const sendPayslip = async (p: Payslip, per: string) => {
    setError(null); setInfo(null);
    if (!p.employee_email) { setError(`${p.employee_name} no tiene correo registrado. Agrégalo en RRHH/empleados.`); return; }
    try {
      const r = await sendEmail({
        to: p.employee_email,
        subject: `Recibo de nómina — ${per}`,
        html: payslipHtml(p, per),
      });
      if (!r.success) throw new Error('El servicio de correo no aceptó el envío.');
      await markPayslipSent(p.id);
      if (selectedRun) setPayslips(await fetchPayslips(selectedRun));
      setInfo(`Recibo de ${p.employee_name} enviado a ${p.employee_email}.`);
    } catch (e: any) {
      setError(e?.message || 'No se pudo enviar el recibo. ¿Configuraste Resend (RESEND_API_KEY) en Netlify?');
    }
  };

  return (
    <div className="space-y-5">
      {!params && (
        <Alert type="warning">
          No hay parámetros de ley para {YEAR}. Configúralos antes de liquidar (SMLV, auxilio, %…).
        </Alert>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <Field label="Periodo" type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="w-44" />
        {isAdmin && <Button onClick={liquidar} loading={working} leftIcon={<Play className="w-4 h-4" />}>Liquidar nómina</Button>}
        {isAdmin && <Button variant="secondary" onClick={() => setShowParams(true)} leftIcon={<Settings2 className="w-4 h-4" />}>Parámetros {YEAR}</Button>}
      </div>

      {/* Corridas */}
      <Card>
        <CardHeader><h3 className="font-semibold text-gray-900 dark:text-white">Nóminas liquidadas</h3></CardHeader>
        <CardBody>
          {runs.length === 0 ? (
            <p className="text-sm text-gray-500">Aún no has liquidado ninguna nómina.</p>
          ) : (
            <div className="space-y-1.5">
              {runs.map((r) => (
                <button key={r.id} onClick={() => setSelectedRun(r.id)}
                  className={`w-full flex justify-between items-center px-3 py-2 rounded-lg text-sm ${selectedRun === r.id ? 'bg-suma-50 dark:bg-suma-950' : 'hover:bg-gray-100 dark:hover:bg-white/5'}`}>
                  <span className="font-semibold">{r.period}</span>
                  <span className="font-mono text-green-600">{formatCOP(r.total_neto)}</span>
                </button>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      {/* Recibos del periodo seleccionado */}
      {selectedRun && payslips.length > 0 && (
        <Card>
          <CardHeader><h3 className="font-semibold text-gray-900 dark:text-white">Recibos de pago</h3></CardHeader>
          <div className="overflow-x-auto">
            <table className="suma-table">
              <thead><tr><th>Empleado</th><th>Días</th><th>Devengado</th><th>Deducido</th><th>Neto</th><th></th></tr></thead>
              <tbody>
                {payslips.map((p) => (
                  <tr key={p.id}>
                    <td className="font-semibold">{p.employee_name}</td>
                    <td className="font-mono text-sm">{p.worked_days}{p.incap_days ? ` (+${p.incap_days} inc.)` : ''}</td>
                    <td className="font-mono text-sm">{formatCOP(p.total_devengado)}</td>
                    <td className="font-mono text-sm text-red-500">-{formatCOP(p.total_deducido)}</td>
                    <td className="font-mono font-bold text-green-600">{formatCOP(p.neto_pagar)}</td>
                    <td>
                      <div className="flex items-center gap-1">
                        <Button size="xs" variant="ghost" onClick={() => printPayslip(p, period)} leftIcon={<Download className="w-3.5 h-3.5" />}>PDF</Button>
                        <Button size="xs" variant="ghost" onClick={() => sendPayslip(p, period)} leftIcon={<FileText className="w-3.5 h-3.5" />} title={p.sent_at ? 'Reenviar' : 'Enviar por correo'}>
                          {p.sent_at ? 'Reenviar' : 'Enviar'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-3 text-xs text-gray-400 flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5" /> El PDF se genera con "Imprimir → Guardar como PDF". El envío automático por correo se hace con Resend (lo conectas tú).
          </div>
        </Card>
      )}

      {showParams && params !== undefined && (
        <ParamsModal companyId={companyId} current={params} onClose={() => setShowParams(false)} onSaved={async () => { setShowParams(false); await load(); }} setError={setError} />
      )}
    </div>
  );
}

// Modal de parámetros de ley (editable por año)
function ParamsModal({ companyId, current, onClose, onSaved, setError }: {
  companyId: string; current: PayrollParams | null; onClose: () => void; onSaved: () => void; setError: (s: string | null) => void;
}) {
  const [smmlv, setSmmlv] = useState(String(current?.smmlv ?? 0));
  const [aux, setAux] = useState(String(current?.transport_aid_value ?? 0));
  const [uvt, setUvt] = useState(String(current?.uvt ?? 0));
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true); setError(null);
    try {
      await savePayrollParams(companyId, YEAR, {
        smmlv: Number(smmlv), transport_aid_value: Number(aux), uvt: Number(uvt),
      });
      onSaved();
    } catch (e: any) { setError(e?.message); } finally { setSaving(false); }
  };

  return (
    <Modal isOpen onClose={onClose} title={`Parámetros de ley ${YEAR}`} size="md">
      <div className="p-6 space-y-4">
        <p className="text-sm text-gray-500">Actualiza los valores vigentes cada año. El resto de porcentajes (salud, pensión, parafiscales, prestaciones) ya están cargados y también son editables desde la base.</p>
        <Field label="Salario mínimo (SMLV)" type="number" value={smmlv} onChange={(e) => setSmmlv(e.target.value)} />
        <Field label="Auxilio de transporte" type="number" value={aux} onChange={(e) => setAux(e.target.value)} />
        <Field label="Valor UVT" type="number" value={uvt} onChange={(e) => setUvt(e.target.value)} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} loading={saving}>Guardar</Button>
        </div>
      </div>
    </Modal>
  );
}

// HTML del recibo (compartido por impresión PDF y envío por correo).
function payslipHtml(p: Payslip, period: string): string {
  const rows = (obj: Record<string, number>) =>
    Object.entries(obj).map(([k, v]) => `<tr><td>${k.replace(/_/g, ' ')}</td><td style="text-align:right">${formatCOP(v)}</td></tr>`).join('');
  return `
    <html><head><meta charset="utf-8"><title>Recibo ${p.employee_name} ${period}</title>
    <style>body{font-family:system-ui,Arial,sans-serif;padding:40px;color:#111} h1{font-size:18px} table{width:100%;border-collapse:collapse;margin:12px 0} td{padding:6px 0;border-bottom:1px solid #eee;font-size:14px} .tot{font-weight:700;font-size:16px}</style>
    </head><body>
    <h1>Recibo de nómina — ${period}</h1>
    <p><strong>${p.employee_name}</strong> · Días trabajados: ${p.worked_days}${p.incap_days ? ` (+${p.incap_days} incapacidad)` : ''}</p>
    <h3>Devengado</h3><table>${rows(p.devengado)}<tr class="tot"><td>Total devengado</td><td style="text-align:right">${formatCOP(p.total_devengado)}</td></tr></table>
    <h3>Deducciones</h3><table>${rows(p.deducido)}<tr class="tot"><td>Total deducido</td><td style="text-align:right">${formatCOP(p.total_deducido)}</td></tr></table>
    <h2>Neto a pagar: ${formatCOP(p.neto_pagar)}</h2>
    <p style="font-size:11px;color:#888;margin-top:20px">Provisiones empleador (no deducidas): ${Object.entries(p.provisiones).map(([k, v]) => `${k.replace(/_/g, ' ')} ${formatCOP(v)}`).join(' · ')}</p>
    </body></html>`;
}

// Genera el recibo imprimible (el usuario guarda como PDF).
function printPayslip(p: Payslip, period: string) {
  const w = window.open('', '_blank');
  if (w) { w.document.write(payslipHtml(p, period)); w.document.close(); w.focus(); w.print(); }
}
