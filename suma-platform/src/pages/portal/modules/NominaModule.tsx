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
  punch, fetchTimeEntries, fetchTimeEntriesRange, computeWorkedHours, hoursByDay,
  fetchIncapacities, createIncapacity, setIncapacityStatus,
  fetchNovedadParams, calendarDays, businessDays, addDays, uploadNovedadFile, signedNovedadUrl,
  fetchPayrollParams, savePayrollParams, runPayroll, fetchPayrollRuns, fetchPayslips, markPayslipSent,
  type TimeEntry, type TimeEvent, type Incapacity, type NovedadParam, type PayrollParams, type PayrollRun, type Payslip,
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
        {([['productividad', 'Productividad'], ['incapacidades', 'Novedades'], ['nomina', 'Nómina']] as [Tab, string][]).map(([k, label]) => (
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
  const [range, setRange] = useState<'dia' | 'mes'>('dia');
  const [day, setDay] = useState(new Date().toISOString().slice(0, 10));
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    if (!empId) { setEntries([]); return; }
    if (range === 'dia') {
      setEntries(await fetchTimeEntries(empId, day));
    } else {
      const from = `${month}-01`;
      const to = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).toISOString().slice(0, 10);
      setEntries(await fetchTimeEntriesRange(empId, from, to));
    }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [empId, range, day, month]);

  const hoursToday = useMemo(() => computeWorkedHours(entries), [entries]);
  const perDay = useMemo(() => hoursByDay(entries), [entries]);
  const monthTotal = useMemo(() => perDay.reduce((a, d) => a + d.hours, 0), [perDay]);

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
            {/* Filtro Día / Mes */}
            <div className="inline-flex p-1 rounded-xl bg-gray-100 dark:bg-ink-700 gap-1">
              {([['dia', 'Día'], ['mes', 'Mes']] as ['dia' | 'mes', string][]).map(([k, label]) => (
                <button key={k} onClick={() => setRange(k)}
                  className={`px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors ${
                    range === k ? 'bg-white dark:bg-ink-800 text-suma-700 dark:text-suma-300 shadow-card' : 'text-gray-500 dark:text-gray-400'
                  }`}>{label}</button>
              ))}
            </div>
            {range === 'dia'
              ? <Field label="Día" type="date" value={day} onChange={(e) => setDay(e.target.value)} className="w-44" />
              : <Field label="Mes" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-44" />}
            <div className="flex items-center gap-2 bg-suma-50 dark:bg-suma-950 rounded-lg px-4 py-2">
              <Clock className="w-4 h-4 text-suma-600" />
              {range === 'dia'
                ? <span className="text-sm">Día: <strong className="font-mono">{hoursToday.toFixed(2)} h</strong></span>
                : <span className="text-sm">Mes: <strong className="font-mono">{monthTotal.toFixed(2)} h</strong> ({perDay.length} días)</span>}
            </div>
          </div>
          {msg && <Alert type="error" className="mb-3">{msg}</Alert>}
          {/* Fichar solo tiene sentido en la vista de día (hoy) */}
          {canEdit && range === 'dia' && day === new Date().toISOString().slice(0, 10) && (
            <div className="flex flex-wrap gap-2">
              {BTNS.map(([ev, label]) => (
                <Button key={ev} variant="secondary" size="sm" onClick={() => doPunch(ev)} disabled={!empId}>{label}</Button>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      {range === 'dia' ? (
        <Card>
          <CardHeader><h3 className="font-semibold text-gray-900 dark:text-white">Fichajes del día</h3></CardHeader>
          <CardBody>
            {entries.length === 0 ? (
              <p className="text-sm text-gray-500">Sin fichajes para este día.</p>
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
      ) : (
        <Card>
          <CardHeader><h3 className="font-semibold text-gray-900 dark:text-white">Horas por día del mes</h3></CardHeader>
          <CardBody>
            {perDay.length === 0 ? (
              <p className="text-sm text-gray-500">Sin fichajes este mes para este empleado.</p>
            ) : (
              <div className="space-y-1.5">
                {perDay.map((d) => (
                  <div key={d.day} className="flex justify-between text-sm border-b border-gray-100 dark:border-ink-border py-1.5 last:border-0">
                    <span>{new Date(d.day + 'T00:00:00').toLocaleDateString('es-CO', { weekday: 'short', day: '2-digit', month: 'short' })}</span>
                    <span className="font-mono text-gray-700 dark:text-gray-300">{d.hours.toFixed(2)} h</span>
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      )}
    </div>
  );
}

// ─────────────────────────────────────────── Novedades
function IncapacidadesTab({ companyId, employees, isAdmin, onChange, setError }: {
  companyId: string; employees: Employee[]; isAdmin: boolean; onChange: () => void; setError: (s: string | null) => void;
}) {
  const [items, setItems] = useState<Incapacity[]>([]);
  const [types, setTypes] = useState<NovedadParam[]>([]);
  const [loading, setLoading] = useState(true);
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);

  // Formulario
  const [empId, setEmpId] = useState('');
  const [kind, setKind] = useState('enfermedad_general');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);

  const selectedType = useMemo(() => types.find((t) => t.kind === kind), [types, kind]);
  const basis: 'calendario' | 'habiles' = (selectedType?.day_basis as any) ?? 'calendario';
  const computedDays = useMemo(() => {
    if (!from || !to) return 0;
    return basis === 'habiles' ? businessDays(from, to) : calendarDays(from, to);
  }, [from, to, basis]);

  const load = async () => {
    setLoading(true);
    try {
      const [its, tps] = await Promise.all([
        fetchIncapacities(),
        companyId ? fetchNovedadParams(companyId, YEAR) : Promise.resolve([]),
      ]);
      setItems(its); setTypes(tps);
      if (tps.length && !tps.some((t) => t.kind === kind)) setKind(tps[0].kind);
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  // Al elegir tipo con días legales por defecto y una fecha de inicio,
  // sugerir la fecha fin automáticamente (ej. paternidad 14 días).
  const onPickKind = (k: string) => {
    setKind(k);
    const t = types.find((x) => x.kind === k);
    if (t?.default_days && from) setTo(addDays(from, t.default_days, (t.day_basis as any) ?? 'calendario'));
  };
  const onPickFrom = (d: string) => {
    setFrom(d);
    if (selectedType?.default_days && d) setTo(addDays(d, selectedType.default_days, basis));
  };

  const reset = () => { setEmpId(''); setKind(types[0]?.kind ?? 'enfermedad_general'); setFrom(''); setTo(''); setNote(''); setFile(null); };

  const save = async () => {
    if (!empId || !from || !to) { setError('Empleado y fechas son obligatorios.'); return; }
    if (selectedType?.requires_file && !file) { setError('Esta novedad requiere adjuntar el soporte (PDF o imagen).'); return; }
    setSaving(true); setError(null);
    try {
      let fileUrl: string | null = null;
      if (file) fileUrl = await uploadNovedadFile(companyId, file);
      await createIncapacity(companyId, {
        employee_id: empId, kind, date_from: from, date_to: to,
        note: note || null, file_url: fileUrl, day_basis: basis,
      });
      setShow(false); reset(); await load(); onChange();
    } catch (e: any) { setError(e?.message); } finally { setSaving(false); }
  };

  const resolve = async (i: Incapacity, status: 'aprobada' | 'rechazada') => {
    try { await setIncapacityStatus(i.id, status); await load(); } catch (e: any) { setError(e?.message); }
  };

  const openFile = async (path: string) => {
    const url = await signedNovedadUrl(path);
    if (url) window.open(url, '_blank');
    else setError('No se pudo abrir el soporte.');
  };

  const labelFor = (k: string) => types.find((t) => t.kind === k)?.label ?? k.replace(/_/g, ' ');

  if (loading) return <div className="flex justify-center py-10"><Spinner /></div>;

  return (
    <div className="space-y-4">
      <div><Button onClick={() => { reset(); setShow(true); }} leftIcon={<Plus className="w-4 h-4" />}>Subir novedad</Button></div>
      <Card>
        {items.length === 0 ? (
          <EmptyState icon={<CalendarDays className="w-12 h-12" />} title="Sin novedades"
            description="Registra incapacidades, licencias (maternidad, paternidad, luto…) y demás novedades del personal." />
        ) : (
          <div className="overflow-x-auto">
            <table className="suma-table">
              <thead><tr><th>Empleado</th><th>Novedad</th><th>Desde</th><th>Hasta</th><th>Días</th><th>Soporte</th><th>Estado</th><th></th></tr></thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id}>
                    <td className="font-medium">{i.employee_name}</td>
                    <td className="text-sm">{labelFor(i.kind)}</td>
                    <td className="text-sm">{i.date_from}</td>
                    <td className="text-sm">{i.date_to}</td>
                    <td className="font-mono">{i.days}</td>
                    <td>
                      {i.file_url
                        ? <button onClick={() => openFile(i.file_url!)} className="text-suma-600 hover:underline text-xs inline-flex items-center gap-1"><FileText className="w-3.5 h-3.5" /> Ver</button>
                        : <span className="text-gray-400 text-xs">—</span>}
                    </td>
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

      <Modal isOpen={show} onClose={() => setShow(false)} title="Subir novedad" size="md">
        <div className="p-6 space-y-4">
          <SelectField label="Empleado *" value={empId} onChange={(e) => setEmpId(e.target.value)}>
            <option value="">— Selecciona —</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
          </SelectField>
          <SelectField label="Tipo de novedad" value={kind} onChange={(e) => onPickKind(e.target.value)}>
            {types.map((t) => <option key={t.kind} value={t.kind}>{t.label}</option>)}
          </SelectField>
          {selectedType && (
            <p className="text-xs text-gray-500 -mt-2">
              {selectedType.default_days
                ? `Por ley ≈ ${selectedType.default_days} días (${selectedType.day_basis}). Se sugiere la fecha fin automáticamente; puedes ajustarla.`
                : `Los días se toman de las fechas (${selectedType.day_basis}).`}
              {` · Lo paga: ${selectedType.paid_by.replace('_', ' ')}.`}
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Desde *" type="date" value={from} onChange={(e) => onPickFrom(e.target.value)} />
            <Field label="Hasta *" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          {from && to && (
            <div className="bg-suma-50 dark:bg-suma-950 rounded-lg px-4 py-2 text-sm">
              Días calculados: <strong className="font-mono">{computedDays}</strong> ({basis})
            </div>
          )}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Soporte (PDF / imagen){selectedType?.requires_file ? ' *' : ''}
            </label>
            <input type="file" accept="application/pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="block w-full text-sm text-gray-600 dark:text-gray-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-suma-600 file:text-white file:text-sm hover:file:bg-suma-700" />
            <p className="text-xs text-gray-400 mt-1">Certificado médico, registro civil, acta de defunción, etc. según la novedad.</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Observaciones</label>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2}
              className="w-full px-3.5 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:border-suma-500 focus:ring-1 focus:ring-suma-500" />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShow(false)}>Cancelar</Button>
            <Button onClick={save} loading={saving} leftIcon={<Plus className="w-4 h-4" />}>Subir novedad</Button>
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
