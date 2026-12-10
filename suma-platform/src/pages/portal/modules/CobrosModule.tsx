// ============================================================
// SUMA Platform — Módulo COBROS (facturación del SaaS)
// Superadmin: precio por módulo + mensualidades por empresa.
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import {
  CreditCard, RefreshCw, Play, Check, DollarSign, Package, AlertTriangle,
} from 'lucide-react';
import {
  Card, Button, Badge, Alert, Spinner, Field, StatCard, EmptyState,
} from '@/components/ui';
import { useIsSuperAdmin } from '@/store/AppStore';
import { formatCOP } from '@/config/brand';
import {
  fetchModulePrices, updateModulePrice, fetchBillings, generateBillings, setBillingStatus,
  BILLING_STATUS_LABEL,
  type ModulePrice, type Billing, type BillingStatus,
} from '@/services/modules/cobros';

const STATUS_VARIANT: Record<BillingStatus, 'yellow' | 'green' | 'red' | 'gray'> = {
  por_cobrar: 'yellow', pagado: 'green', vencido: 'red', anulado: 'gray',
};

function currentPeriod(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function CobrosModule() {
  const isSuperAdmin = useIsSuperAdmin();
  const [tab, setTab] = useState<'mensualidades' | 'precios'>('mensualidades');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const [prices, setPrices] = useState<ModulePrice[]>([]);
  const [billings, setBillings] = useState<Billing[]>([]);
  const [period, setPeriod] = useState(currentPeriod());
  const [working, setWorking] = useState(false);

  const load = async () => {
    setLoading(true); setError(null);
    try {
      const [p, b] = await Promise.all([fetchModulePrices(), fetchBillings()]);
      setPrices(p); setBillings(b);
    } catch (e: any) {
      setError(e?.message || 'No se pudieron cargar los cobros. ¿Aplicaste la migración 018 en Supabase?');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  const periodBillings = useMemo(() => billings.filter((b) => b.period === period), [billings, period]);
  const stats = useMemo(() => {
    const porCobrar = periodBillings.filter((b) => b.status === 'por_cobrar').reduce((s, b) => s + b.total, 0);
    const vencidos = periodBillings.filter((b) => b.status === 'vencido').length;
    const pagados = periodBillings.filter((b) => b.status === 'pagado').reduce((s, b) => s + b.total, 0);
    return { porCobrar, vencidos, pagados };
  }, [periodBillings]);

  if (!isSuperAdmin) {
    return (
      <div className="page-container">
        <EmptyState icon={<CreditCard className="w-12 h-12" />} title="Solo para SUMA"
          description="El módulo de Cobros es exclusivo del superadministrador de la plataforma." />
      </div>
    );
  }

  if (loading) return <div className="page-container flex justify-center py-20"><Spinner size="lg" /></div>;

  const generate = async () => {
    setWorking(true); setError(null); setInfo(null);
    try {
      const res = await generateBillings(period);
      setInfo(`Periodo ${res.periodo}: ${res.creados} cobros creados, ${res.omitidos} ya existían.`);
      await load();
    } catch (e: any) {
      setError(e?.message || 'No se pudieron generar los cobros.');
    } finally {
      setWorking(false);
    }
  };

  const markPaid = async (b: Billing) => {
    try { await setBillingStatus(b.id, 'pagado'); await load(); }
    catch (e: any) { setError(e?.message || 'No se pudo marcar como pagado.'); }
  };

  const savePrice = async (mp: ModulePrice, value: number) => {
    try { await updateModulePrice(mp.module_id, { price_monthly: value }); await load(); }
    catch (e: any) { setError(e?.message || 'No se pudo actualizar el precio.'); }
  };

  return (
    <div className="page-container">
      <div className="flex items-center gap-3 mb-6">
        <CreditCard className="w-7 h-7 text-suma-600" />
        <h1 className="text-2xl font-heading font-bold text-gray-900 dark:text-white">Cobros</h1>
        <Badge variant="purple">Super Admin</Badge>
      </div>

      {error && <Alert type="error" className="mb-4">{error}</Alert>}
      {info && <Alert type="success" className="mb-4">{info}</Alert>}

      {/* Tabs */}
      <div className="inline-flex p-1 rounded-xl bg-gray-100 dark:bg-ink-700 gap-1 mb-6">
        {(['mensualidades', 'precios'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
              tab === t ? 'bg-white dark:bg-ink-800 text-suma-700 dark:text-suma-300 shadow-card' : 'text-gray-500 dark:text-gray-400'
            }`}>
            {t === 'mensualidades' ? 'Mensualidades' : 'Precios por módulo'}
          </button>
        ))}
      </div>

      {tab === 'mensualidades' ? (
        <>
          {/* Controles de periodo */}
          <div className="flex flex-wrap items-end gap-3 mb-5">
            <Field label="Periodo (mes)" type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="w-44" />
            <Button onClick={generate} loading={working} leftIcon={<Play className="w-4 h-4" />}>Generar cobros del mes</Button>
            <Button variant="ghost" onClick={load} leftIcon={<RefreshCw className="w-4 h-4" />}>Actualizar</Button>
          </div>

          {/* Stats */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
            <StatCard title="Por cobrar" value={formatCOP(stats.porCobrar)} icon={<DollarSign className="w-5 h-5" />} color="orange" />
            <StatCard title="Pagado" value={formatCOP(stats.pagados)} icon={<Check className="w-5 h-5" />} color="green" />
            <StatCard title="Vencidos" value={stats.vencidos} icon={<AlertTriangle className="w-5 h-5" />} color="red" />
          </div>

          <Card>
            {periodBillings.length === 0 ? (
              <EmptyState icon={<CreditCard className="w-12 h-12" />} title={`Sin cobros en ${period}`}
                description='Pulsa "Generar cobros del mes" para crear las mensualidades de las empresas con módulos activos.' />
            ) : (
              <div className="overflow-x-auto">
                <table className="suma-table">
                  <thead>
                    <tr><th>Empresa</th><th>Detalle</th><th>Total</th><th>Vence</th><th>Estado</th><th></th></tr>
                  </thead>
                  <tbody>
                    {periodBillings.map((b) => (
                      <tr key={b.id}>
                        <td className="font-semibold text-gray-900 dark:text-white">{b.company_name}</td>
                        <td className="text-xs text-gray-500">
                          {(b.billing_items ?? []).map((it) => it.description).join(' · ') || '—'}
                        </td>
                        <td className="font-mono font-bold">{formatCOP(b.total)}</td>
                        <td className="text-sm text-gray-500">{b.due_date ?? '—'}</td>
                        <td><Badge variant={STATUS_VARIANT[b.status]}>{BILLING_STATUS_LABEL[b.status]}</Badge></td>
                        <td>
                          {b.status !== 'pagado' && (
                            <Button size="xs" variant="secondary" onClick={() => markPaid(b)} leftIcon={<Check className="w-3.5 h-3.5" />}>
                              Marcar pagado
                            </Button>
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
        <Card>
          <div className="overflow-x-auto">
            <table className="suma-table">
              <thead>
                <tr><th>Módulo</th><th>Precio mensual (COP)</th><th>Activo</th></tr>
              </thead>
              <tbody>
                {prices.map((mp) => (
                  <PriceRow key={mp.module_id} price={mp} onSave={savePrice} onToggle={async (active) => {
                    try { await updateModulePrice(mp.module_id, { is_active: active }); await load(); }
                    catch (e: any) { setError(e?.message); }
                  }} />
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-3 text-xs text-gray-400 flex items-center gap-1.5">
            <Package className="w-3.5 h-3.5" /> Estos precios se muestran en la página pública y se usan al generar las mensualidades.
          </div>
        </Card>
      )}
    </div>
  );
}

function PriceRow({
  price, onSave, onToggle,
}: {
  price: ModulePrice;
  onSave: (mp: ModulePrice, value: number) => void | Promise<void>;
  onToggle: (active: boolean) => void | Promise<void>;
}) {
  const [value, setValue] = useState(String(price.price_monthly));
  const dirty = Number(value) !== price.price_monthly;
  return (
    <tr>
      <td className="font-semibold text-gray-900 dark:text-white">{price.name}</td>
      <td>
        <div className="flex items-center gap-2">
          <input
            type="number" value={value} onChange={(e) => setValue(e.target.value)}
            className="w-32 px-2 py-1.5 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 font-mono"
          />
          {dirty && <Button size="xs" onClick={() => onSave(price, Number(value))}>Guardar</Button>}
        </div>
      </td>
      <td>
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={price.is_active} onChange={(e) => onToggle(e.target.checked)} />
          {price.is_active ? 'Sí' : 'No'}
        </label>
      </td>
    </tr>
  );
}
