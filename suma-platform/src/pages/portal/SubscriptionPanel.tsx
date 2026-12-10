// ============================================================
// SUMA Platform — Panel de Suscripción y método de pago (Wompi)
// Reutilizable: lo usa el ADMIN de la empresa (en Configuración) y el
// SUPERADMIN (en la consola). Permite ver la suscripción, registrar una
// tarjeta, autorizar el autopago, pagar un cobro pendiente y cancelar.
// ============================================================
import { useEffect, useState } from 'react';
import { CreditCard, ShieldCheck, Ban, Play, Plus } from 'lucide-react';
import { Card, CardHeader, CardBody, Button, Badge, Alert, Spinner, Field, Modal } from '@/components/ui';
import { formatCOP } from '@/config/brand';
import {
  fetchSubscription, setSubscriptionStatus, savePaymentMethod, chargeBilling, fetchBillings,
  type Subscription, type Billing,
} from '@/services/modules/cobros';

export default function SubscriptionPanel({ companyId, email, isSuperadmin = false }: {
  companyId: string; email: string; isSuperadmin?: boolean;
}) {
  const [sub, setSub] = useState<Subscription | null>(null);
  const [pending, setPending] = useState<Billing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [showCard, setShowCard] = useState(false);
  const [charging, setCharging] = useState<string | null>(null);

  const load = async () => {
    if (!companyId) { setLoading(false); return; }
    setLoading(true); setError(null);
    try {
      const [s, bs] = await Promise.all([fetchSubscription(companyId), fetchBillings()]);
      setSub(s);
      setPending(bs.filter((b) => b.company_id === companyId && b.status !== 'pagado' && b.status !== 'anulado'));
    } catch (e: any) { setError(e?.message || 'No se pudo cargar la suscripción. ¿Aplicaste la migración 030?'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [companyId]);

  const cancel = async () => {
    if (!companyId) return;
    if (!confirm('¿Cancelar la suscripción de esta empresa? Dejará de generarse el cobro.')) return;
    try { await setSubscriptionStatus(companyId, 'cancelada'); setInfo('Suscripción cancelada.'); await load(); }
    catch (e: any) { setError(e?.message); }
  };
  const reactivate = async () => {
    try { await setSubscriptionStatus(companyId, 'activa'); setInfo('Suscripción reactivada.'); await load(); }
    catch (e: any) { setError(e?.message); }
  };

  const pay = async (b: Billing) => {
    setCharging(b.id); setError(null); setInfo(null);
    try {
      const r = await chargeBilling(b.id, email);
      if (r.success) setInfo(`Pago aprobado por ${formatCOP(b.total)}.`);
      else setError(`El pago no se aprobó (${r.result}). ${r.detail ?? ''}`);
      await load();
    } catch (e: any) { setError(e?.message || 'No se pudo cobrar.'); } finally { setCharging(null); }
  };

  if (loading) return <div className="flex justify-center py-10"><Spinner /></div>;

  return (
    <div className="space-y-4">
      {error && <Alert type="error">{error}</Alert>}
      {info && <Alert type="success">{info}</Alert>}

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-suma-600" />
            <h2 className="font-semibold text-gray-900 dark:text-white">Suscripción y pago</h2>
          </div>
        </CardHeader>
        <CardBody className="space-y-4">
          <div className="flex items-center gap-2 flex-wrap text-sm">
            <Badge variant={sub?.status === 'activa' ? 'green' : sub?.status === 'cancelada' ? 'red' : 'yellow'}>
              {sub?.status ?? 'sin suscripción'}
            </Badge>
            <span className="text-gray-500">Ciclo: {sub?.cycle ?? 'mensual'}</span>
            {sub?.autopay_enabled && <Badge variant="blue">Autopago activo</Badge>}
          </div>

          {/* Método de pago */}
          <div className="flex items-center justify-between gap-3 border border-gray-200 dark:border-ink-border rounded-lg p-3">
            <div className="text-sm">
              {sub?.wompi_payment_source_id ? (
                <span className="text-gray-700 dark:text-gray-300">
                  Tarjeta {sub.wompi_card_brand} •••• {sub.wompi_card_last_four}
                  {sub.autopay_enabled ? ' · débito automático autorizado' : ' · sin autopago'}
                </span>
              ) : (
                <span className="text-gray-500">Sin método de pago registrado.</span>
              )}
            </div>
            <Button size="sm" variant="secondary" onClick={() => setShowCard(true)} leftIcon={<Plus className="w-4 h-4" />}>
              {sub?.wompi_payment_source_id ? 'Cambiar tarjeta' : 'Agregar tarjeta'}
            </Button>
          </div>

          {/* Acciones de suscripción */}
          <div className="flex gap-2 flex-wrap">
            {sub?.status === 'cancelada' ? (
              <Button size="sm" variant="secondary" onClick={reactivate} leftIcon={<Play className="w-4 h-4" />}>Reactivar</Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={cancel} className="text-red-600 hover:bg-red-50 dark:hover:bg-red-950" leftIcon={<Ban className="w-4 h-4" />}>
                Cancelar suscripción
              </Button>
            )}
          </div>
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
                    <p className="text-xs text-gray-400">{b.pay_to ? `pagar antes del ${b.pay_to}` : (b.due_date ? `vence ${b.due_date}` : '')}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={b.status === 'vencido' ? 'red' : 'yellow'}>{b.status}</Badge>
                    <Button size="sm" loading={charging === b.id} disabled={!sub?.wompi_payment_source_id}
                      onClick={() => pay(b)} leftIcon={<CreditCard className="w-4 h-4" />}>
                      {isSuperadmin ? 'Ejecutar cobro' : 'Pagar ahora'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
            {!sub?.wompi_payment_source_id && (
              <p className="text-xs text-gray-400 mt-2">Registra una tarjeta para poder pagar.</p>
            )}
          </CardBody>
        </Card>
      )}

      {showCard && (
        <CardForm companyId={companyId} email={email}
          onClose={() => setShowCard(false)}
          onSaved={async () => { setShowCard(false); setInfo('Tarjeta registrada de forma segura (tokenizada por Wompi).'); await load(); }}
        />
      )}
    </div>
  );
}

function CardForm({ companyId, email, onClose, onSaved }: {
  companyId: string; email: string; onClose: () => void; onSaved: () => void;
}) {
  const [holder, setHolder] = useState('');
  const [number, setNumber] = useState('');
  const [exp, setExp] = useState('');      // MM/AA
  const [cvc, setCvc] = useState('');
  const [autopay, setAutopay] = useState(true);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    const m = /^(\d{2})\s*\/\s*(\d{2})$/.exec(exp.trim());
    if (!holder.trim() || number.replace(/\s/g, '').length < 12 || !m || cvc.length < 3) {
      setErr('Revisa los datos de la tarjeta (número, vencimiento MM/AA y CVC).'); return;
    }
    setSaving(true); setErr(null);
    try {
      await savePaymentMethod({
        companyId, email, autopay,
        card: { number: number.replace(/\s/g, ''), cvc, exp_month: m[1], exp_year: m[2], card_holder: holder.trim() },
      });
      onSaved();
    } catch (e: any) { setErr(e?.message || 'No se pudo registrar la tarjeta.'); } finally { setSaving(false); }
  };

  return (
    <Modal isOpen onClose={onClose} title="Agregar tarjeta" size="md">
      <div className="p-6 space-y-4">
        {err && <Alert type="error">{err}</Alert>}
        <Alert type="info">
          Tus datos de tarjeta se envían cifrados a Wompi (Bancolombia) y se tokenizan.
          SUMA nunca guarda tu número de tarjeta, solo un token seguro.
        </Alert>
        <Field label="Nombre en la tarjeta *" value={holder} onChange={(e) => setHolder(e.target.value)} placeholder="Como aparece en la tarjeta" />
        <Field label="Número de tarjeta *" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="4242 4242 4242 4242" />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Vencimiento (MM/AA) *" value={exp} onChange={(e) => setExp(e.target.value)} placeholder="08/28" />
          <Field label="CVC *" value={cvc} onChange={(e) => setCvc(e.target.value.replace(/\D/g, ''))} placeholder="123" />
        </div>
        <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
          <input type="checkbox" checked={autopay} onChange={(e) => setAutopay(e.target.checked)} className="mt-0.5" />
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-suma-600" />
            Autorizo el <strong>débito automático</strong> de mi mensualidad en la fecha de corte.
          </span>
        </label>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} loading={saving} leftIcon={<CreditCard className="w-4 h-4" />}>Guardar tarjeta</Button>
        </div>
      </div>
    </Modal>
  );
}
