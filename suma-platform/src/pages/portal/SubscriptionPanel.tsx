// ============================================================
// SUMA Platform — Panel de Suscripción y cobros (consola del superadmin)
// ------------------------------------------------------------
// NO maneja tarjetas: el cliente paga por Wompi (pasarela). Aquí el
// superadmin:
//   - Ve estado de la suscripción, último pago y próximo pago (estimado).
//   - Suspende / reactiva la suscripción (manual). Configura días de gracia
//     para la suspensión automática por falta de pago.
//   - Genera cuentas de cobro EXTRA (afiliaciones, contratos…) y las envía.
//   - Ve el historial de pagos y lo exporta a Excel (CSV).
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import { CreditCard, Ban, Play, Plus, Download, Receipt, CalendarClock, FileText, Send, CheckCircle2, RotateCcw, Gift, Zap } from 'lucide-react';
import { Card, CardHeader, CardBody, Button, Badge, Alert, Spinner, Field, SelectField, Modal } from '@/components/ui';
import { formatCOP } from '@/config/brand';
import {
  fetchSubscription, setSubscriptionStatus, setGraceDays, fetchSubscriptionOverview,
  createExtraCharge, fetchBillings, billingsToCSV, ensureSubscription, fetchChargeConcepts,
  setBillingStatus, setCourtesy, simulatePayment,
  type Subscription, type Billing, type SubscriptionOverview, type ChargeConcept,
} from '@/services/modules/cobros';
import { fetchInvoiceDetail, printInvoice, invoiceHtml } from '@/services/modules/factura';
import { sendEmail } from '@/services/email';
import { supabase } from '@/services/supabase';

const BILLING_LABEL: Record<string, string> = {
  por_cobrar: 'Por cobrar', pagado: 'Pagado', vencido: 'Vencido', anulado: 'Anulado',
};

export default function SubscriptionPanel({ companyId, companyName = '' }: {
  companyId: string; companyName?: string;
}) {
  const [sub, setSub] = useState<Subscription | null>(null);
  const [ov, setOv] = useState<SubscriptionOverview | null>(null);
  const [billings, setBillings] = useState<Billing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [showExtra, setShowExtra] = useState(false);
  const [graceInput, setGraceInput] = useState(5);

  const load = async () => {
    if (!companyId) { setLoading(false); return; }
    setLoading(true); setError(null);
    try {
      // Garantiza que exista la suscripción (si la empresa se creó sin ella).
      await ensureSubscription(companyId).catch(() => undefined);
      const [s, o, bs] = await Promise.all([
        fetchSubscription(companyId),
        fetchSubscriptionOverview(companyId).catch(() => null),
        fetchBillings(),
      ]);
      setSub(s); setOv(o);
      setGraceInput(s?.dias_gracia ?? 5);
      setBillings(bs.filter((b) => b.company_id === companyId));
    } catch (e: any) { setError(e?.message || 'No se pudo cargar la suscripción. ¿Aplicaste las migraciones 030-033?'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [companyId]);

  const pending = useMemo(() => billings.filter((b) => b.status !== 'pagado' && b.status !== 'anulado'), [billings]);

  const suspend = async () => {
    if (!confirm('¿Suspender la suscripción de esta empresa? Perderá acceso hasta reactivarla.')) return;
    try { await setSubscriptionStatus(companyId, 'cancelada'); setInfo('Suscripción suspendida.'); await load(); }
    catch (e: any) { setError(e?.message); }
  };
  const reactivate = async () => {
    try { await setSubscriptionStatus(companyId, 'activa'); setInfo('Suscripción reactivada.'); await load(); }
    catch (e: any) { setError(e?.message); }
  };
  const saveGrace = async (dias: number) => {
    try { await setGraceDays(companyId, dias); setInfo(`Días de gracia: ${dias}.`); await load(); }
    catch (e: any) { setError(e?.message); }
  };

  // Cortesía: exenta a la empresa de cobros (para Melté / Alma Raíz en simulación).
  const toggleCourtesy = async () => {
    const next = !sub?.is_courtesy;
    const msg = next
      ? '¿Marcar esta empresa como CORTESÍA? No se le generarán cobros ni se suspenderá por mora. Úsalo para simular.'
      : '¿Quitar la cortesía? La empresa volverá a facturarse normalmente.';
    if (!confirm(msg)) return;
    setError(null); setInfo(null);
    try { await setCourtesy(companyId, next); setInfo(next ? 'Empresa marcada como cortesía (exenta de cobro).' : 'Cortesía retirada.'); await load(); }
    catch (e: any) { setError(e?.message || 'No se pudo cambiar la cortesía.'); }
  };

  // Simular pago: marca el cobro como pagado sin pasar por Wompi (pruebas).
  const simular = async (b: Billing) => {
    if (!confirm(`¿Simular el pago de ${b.period}? Se marcará como PAGADO sin cobrar por Wompi (solo para pruebas).`)) return;
    setError(null); setInfo(null);
    try { await simulatePayment(b.id); setInfo(`Pago de ${b.period} SIMULADO (marcado pagado sin Wompi).`); await load(); }
    catch (e: any) { setError(e?.message || 'No se pudo simular el pago.'); }
  };

  // Marcar un cobro como pagado (registro manual: pago por consignación, etc.).
  const marcarPagado = async (b: Billing) => {
    setError(null); setInfo(null);
    try { await setBillingStatus(b.id, 'pagado'); setInfo(`Cobro de ${b.period} marcado como PAGADO.`); await load(); }
    catch (e: any) { setError(e?.message || 'No se pudo marcar el pago.'); }
  };

  // Desmarcar pago: vuelve el cobro a "por cobrar" y borra la fecha de pago.
  const desmarcarPago = async (b: Billing) => {
    if (!confirm(`¿Desmarcar el pago de ${b.period}? El cobro volverá a "Por cobrar".`)) return;
    setError(null); setInfo(null);
    try { await setBillingStatus(b.id, 'por_cobrar'); setInfo(`Pago de ${b.period} desmarcado.`); await load(); }
    catch (e: any) { setError(e?.message || 'No se pudo desmarcar el pago.'); }
  };

  // Recibo: imprimir a PDF.
  const verRecibo = async (b: Billing) => {
    setError(null);
    try { const inv = await fetchInvoiceDetail(b.id); printInvoice(inv); }
    catch (e: any) { setError(e?.message || 'No se pudo generar el recibo.'); }
  };

  // Recibo: enviar por correo al admin de la empresa (Resend).
  const enviarRecibo = async (b: Billing) => {
    setError(null); setInfo(null);
    try {
      const inv = await fetchInvoiceDetail(b.id);
      // Buscar correo del admin de la empresa.
      const { data } = await supabase
        .from('company_users').select('email')
        .eq('company_id', companyId).in('role', ['admin', 'owner']).limit(1).maybeSingle();
      const to = (data as any)?.email;
      if (!to) { setError('La empresa no tiene un admin con correo para enviarle el recibo.'); return; }
      const r = await sendEmail({ to, subject: `Recibo de pago SUMA — ${b.period}`, html: invoiceHtml(inv) });
      if (!r.success) throw new Error('El servicio de correo no aceptó el envío. ¿Configuraste RESEND_API_KEY?');
      setInfo(`Recibo de ${b.period} enviado a ${to}.`);
    } catch (e: any) { setError(e?.message || 'No se pudo enviar el recibo.'); }
  };

  const exportCSV = () => {
    const csv = billingsToCSV(billings);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `cobros-${companyName || companyId}.csv`;
    a.click(); URL.revokeObjectURL(url);
  };

  if (loading) return <div className="flex justify-center py-10"><Spinner /></div>;

  const isSuspended = sub?.status === 'cancelada' || sub?.status === 'pausada';

  return (
    <div className="space-y-4">
      {error && <Alert type="error">{error}</Alert>}
      {info && <Alert type="success">{info}</Alert>}

      {/* Estado + pagos */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-suma-600" />
            <h2 className="font-semibold text-gray-900 dark:text-white">Suscripción</h2>
          </div>
        </CardHeader>
        <CardBody className="space-y-4">
          <div className="flex items-center gap-2 flex-wrap text-sm">
            <Badge variant={sub?.status === 'activa' ? 'green' : isSuspended ? 'red' : 'yellow'}>
              {sub?.status ?? 'sin suscripción'}
            </Badge>
            <span className="text-gray-500">Ciclo: {sub?.cycle ?? 'mensual'}</span>
            {sub?.is_courtesy && <Badge variant="purple">Cortesía (exenta de cobro)</Badge>}
          </div>

          {/* Cortesía: exenta de cobro (para empresas de simulación) */}
          <div className="flex items-center justify-between gap-3 rounded-lg border border-purple-200 dark:border-purple-900/40 bg-purple-50/50 dark:bg-purple-950/20 px-3 py-2">
            <div className="flex items-center gap-2 text-sm">
              <Gift className="w-4 h-4 text-purple-600" />
              <span className="text-gray-700 dark:text-gray-300">
                Cortesía: no se generan cobros ni se suspende por mora. Puedes <strong>simular pagos</strong> para probar el flujo.
              </span>
            </div>
            <Button size="xs" variant={sub?.is_courtesy ? 'secondary' : 'ghost'} onClick={toggleCourtesy}>
              {sub?.is_courtesy ? 'Quitar cortesía' : 'Marcar cortesía'}
            </Button>
          </div>

          {/* Último y próximo pago */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-lg border border-gray-200 dark:border-ink-border p-3">
              <p className="text-xs text-gray-400">Último pago</p>
              <p className="font-semibold text-gray-900 dark:text-white">
                {ov?.last_payment ? formatCOP(ov.last_payment.total) : '—'}
              </p>
              <p className="text-[11px] text-gray-400">
                {ov?.last_payment ? `${ov.last_payment.period}` : 'sin pagos'}
              </p>
            </div>
            <div className="rounded-lg border border-gray-200 dark:border-ink-border p-3">
              <p className="text-xs text-gray-400">Próximo pago (estimado)</p>
              <p className="font-semibold text-gray-900 dark:text-white">
                {ov ? formatCOP(ov.next_amount_estimate) : '—'}
              </p>
              <p className="text-[11px] text-gray-400">{ov?.next_period ?? ''}</p>
            </div>
            <div className="rounded-lg border border-gray-200 dark:border-ink-border p-3">
              <p className="text-xs text-gray-400">Días de gracia</p>
              <div className="flex items-center gap-1.5 mt-0.5">
                <input type="number" min={0} value={graceInput}
                  onChange={(e) => setGraceInput(Number(e.target.value))}
                  className="w-16 px-2 py-1 rounded border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700" />
                <span className="text-[11px] text-gray-400">días tras el corte → suspende</span>
              </div>
              {graceInput !== (sub?.dias_gracia ?? 5) && (
                <div className="flex gap-1.5 mt-2">
                  <Button size="xs" onClick={() => saveGrace(graceInput)}>Guardar</Button>
                  <Button size="xs" variant="ghost" onClick={() => setGraceInput(sub?.dias_gracia ?? 5)}>Cancelar</Button>
                </div>
              )}
            </div>
          </div>

          {/* Acciones de suscripción */}
          <div className="flex gap-2 flex-wrap">
            {isSuspended ? (
              <Button size="sm" variant="secondary" onClick={reactivate} leftIcon={<Play className="w-4 h-4" />}>Reactivar suscripción</Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={suspend} className="text-red-600 hover:bg-red-50 dark:hover:bg-red-950" leftIcon={<Ban className="w-4 h-4" />}>Suspender suscripción</Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => setShowExtra(true)} leftIcon={<Receipt className="w-4 h-4" />}>Generar cobro extra</Button>
          </div>
          <p className="text-xs text-gray-400 flex items-center gap-1.5">
            <CalendarClock className="w-3.5 h-3.5" />
            El cliente paga por Wompi. Si no paga dentro de los días de gracia tras el corte, la suscripción se suspende automáticamente (cuando el cron esté activo).
          </p>
        </CardBody>
      </Card>

      {/* Cobros pendientes */}
      {pending.length > 0 && (
        <Card>
          <CardHeader><h3 className="font-semibold text-gray-900 dark:text-white">Cobros pendientes</h3></CardHeader>
          <CardBody>
            <div className="space-y-2">
              {pending.map((b) => (
                <div key={b.id} className="flex items-center justify-between gap-3 py-2 border-b border-gray-100 dark:border-ink-border last:border-0">
                  <div className="text-sm">
                    <p className="font-semibold text-gray-900 dark:text-white">{b.period} · {formatCOP(b.total)}</p>
                    <p className="text-xs text-gray-400">{b.note || (b.due_date ? `vence ${b.due_date}` : '')}</p>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <Badge variant={b.status === 'vencido' ? 'red' : 'yellow'}>{BILLING_LABEL[b.status] ?? b.status}</Badge>
                    <Button size="xs" variant="ghost" onClick={() => simular(b)}
                      className="text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-950" leftIcon={<Zap className="w-3.5 h-3.5" />}>
                      Simular pago
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardBody>
        </Card>
      )}

      {/* Historial de pagos + exportar */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-gray-900 dark:text-white">Historial de pagos</h3>
            <Button size="sm" variant="ghost" onClick={exportCSV} leftIcon={<Download className="w-4 h-4" />}>Exportar Excel</Button>
          </div>
        </CardHeader>
        <CardBody>
          {billings.length === 0 ? (
            <p className="text-sm text-gray-500">Sin cobros generados aún.</p>
          ) : (
            <div className="divide-y divide-gray-100 dark:divide-ink-border">
              {billings.map((b) => (
                <div key={b.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="text-sm min-w-0">
                    <p className="font-medium text-gray-900 dark:text-white">{b.period} · {formatCOP(b.total)}</p>
                    <p className="text-xs text-gray-400">
                      {b.paid_at ? `pagado ${new Date(b.paid_at).toLocaleDateString('es-CO')}` : (b.due_date ? `vence ${b.due_date}` : '')}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <Badge variant={b.status === 'pagado' ? 'green' : b.status === 'vencido' ? 'red' : b.status === 'anulado' ? 'gray' : 'yellow'}>
                      {BILLING_LABEL[b.status] ?? b.status}
                    </Badge>
                    {b.status === 'pagado' ? (
                      <button onClick={() => desmarcarPago(b)} title="Desmarcar pago (volver a Por cobrar)"
                        className="p-1.5 text-gray-400 hover:text-amber-600 rounded"><RotateCcw className="w-4 h-4" /></button>
                    ) : b.status !== 'anulado' && (
                      <button onClick={() => marcarPagado(b)} title="Marcar como pagado"
                        className="p-1.5 text-gray-400 hover:text-emerald-600 rounded"><CheckCircle2 className="w-4 h-4" /></button>
                    )}
                    <button onClick={() => verRecibo(b)} title="Ver / imprimir recibo"
                      className="p-1.5 text-gray-400 hover:text-suma-600 rounded"><FileText className="w-4 h-4" /></button>
                    <button onClick={() => enviarRecibo(b)} title="Enviar recibo por correo"
                      className="p-1.5 text-gray-400 hover:text-suma-600 rounded"><Send className="w-4 h-4" /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      {showExtra && (
        <ExtraChargeModal
          companyId={companyId}
          onClose={() => setShowExtra(false)}
          onDone={() => { setShowExtra(false); setInfo('Cobro extra generado. El cliente lo verá en su cuenta para pagar por Wompi.'); load(); }}
        />
      )}
    </div>
  );
}

// Generar una cuenta de cobro extra. Elige un concepto (con precio base
// editable en la consola), cantidad, y el valor = precio × cantidad.
function ExtraChargeModal({ companyId, onClose, onDone }: {
  companyId: string; onClose: () => void; onDone: () => void;
}) {
  const [concepts, setConcepts] = useState<ChargeConcept[]>([]);
  const [conceptId, setConceptId] = useState('');
  const [customName, setCustomName] = useState('');
  const [qty, setQty] = useState(1);
  const [unitPrice, setUnitPrice] = useState(0);
  const [mode, setMode] = useState<'independiente' | 'sumar'>('independiente');
  const [targetPeriod, setTargetPeriod] = useState(() => {
    const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { fetchChargeConcepts().then(setConcepts).catch(() => setConcepts([])); }, []);

  const selected = concepts.find((c) => c.id === conceptId);
  const isOther = selected?.name?.toLowerCase().includes('otro');
  const total = unitPrice * qty;

  const onPickConcept = (id: string) => {
    setConceptId(id);
    const c = concepts.find((x) => x.id === id);
    if (c) { setUnitPrice(c.unit_price); if (!c.name.toLowerCase().includes('otro')) setCustomName(''); }
  };

  const save = async () => {
    const name = isOther || !selected ? customName.trim() : selected.name;
    if (!name) { setErr('Elige un concepto o escribe uno.'); return; }
    if (qty <= 0) { setErr('La cantidad debe ser mayor a 0.'); return; }
    if (total <= 0) { setErr('El valor debe ser mayor a 0 (define el precio del concepto en la consola).'); return; }
    const description = qty > 1 ? `${name} (x${qty})` : name;
    setSaving(true); setErr(null);
    try {
      await createExtraCharge({ companyId, description, amount: total, mode, period: mode === 'sumar' ? targetPeriod : undefined });
      onDone();
    } catch (e: any) { setErr(e?.message || 'No se pudo generar el cobro.'); } finally { setSaving(false); }
  };

  return (
    <Modal isOpen onClose={onClose} title="Generar cobro extra" size="lg">
      <div className="p-6 space-y-4">
        {err && <Alert type="error">{err}</Alert>}
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Para afiliaciones, contratos, entrevistas u otros servicios. El cliente lo paga por Wompi.
          Los precios base de cada concepto se editan en <strong>Consola → Tarifas</strong>.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <SelectField label="Concepto *" value={conceptId} onChange={(e) => onPickConcept(e.target.value)}>
            <option value="">— Elige —</option>
            {concepts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </SelectField>
          {(isOther || concepts.length === 0) && (
            <Field label="Nombre del concepto" value={customName} onChange={(e) => setCustomName(e.target.value)} placeholder="Describe el concepto" />
          )}
          <Field label="Cantidad" type="number" value={qty} onChange={(e) => setQty(Math.max(1, Number(e.target.value)))} />
          <Field label="Valor unitario (COP)" type="number" value={unitPrice} onChange={(e) => setUnitPrice(Number(e.target.value))}
            hint="Se precarga del concepto; puedes ajustarlo." />
        </div>
        <div className="bg-gray-50 dark:bg-ink-700 rounded-lg px-4 py-2 flex justify-between text-sm">
          <span className="text-gray-500">Total ({qty} × {formatCOP(unitPrice)})</span>
          <span className="font-bold text-suma-700 dark:text-suma-300">{formatCOP(total)}</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <SelectField label="Cómo cobrarlo" value={mode} onChange={(e) => setMode(e.target.value as 'independiente' | 'sumar')}>
            <option value="independiente">Cobro independiente (lo paga aparte)</option>
            <option value="sumar">Sumar al periodo seleccionado</option>
          </SelectField>
          {mode === 'sumar' && (
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Periodo al que se suma</label>
              <input type="month" value={targetPeriod} onChange={(e) => setTargetPeriod(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700" />
              <p className="text-[11px] text-gray-400 mt-1">Si ese cobro aún no existe, el cargo queda en espera y se suma cuando lo generes.</p>
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} loading={saving} leftIcon={<Plus className="w-4 h-4" />}>Generar cobro</Button>
        </div>
      </div>
    </Modal>
  );
}
