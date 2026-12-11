// ============================================================
// SUMA — Dashboard de la Consola (visión del negocio SaaS)
// KPIs + ingresos por mes + módulos más vendidos + estado de empresas.
// Gráficas con CSS puro (barras) para no agregar dependencias pesadas.
// ============================================================
import { useEffect, useState } from 'react';
import {
  LayoutDashboard, Building2, CheckCircle2, PauseCircle, XCircle,
  DollarSign, AlertTriangle, LifeBuoy, RefreshCw, TrendingUp,
} from 'lucide-react';
import { Card, CardHeader, CardBody, Spinner, Alert, Badge, Button } from '@/components/ui';
import { formatCOP } from '@/config/brand';
import {
  fetchDashboardSummary, fetchRevenueByMonth, fetchModulesSold, fetchCompaniesStatus,
  type DashboardSummary, type CompanyStatusRow,
} from '@/services/ops';

export default function OpsDashboard() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [revenue, setRevenue] = useState<{ period: string; total: number }[]>([]);
  const [modules, setModules] = useState<{ module_id: string; name: string; empresas: number }[]>([]);
  const [companies, setCompanies] = useState<CompanyStatusRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true); setError(null);
    try {
      const [s, r, m, c] = await Promise.all([
        fetchDashboardSummary(), fetchRevenueByMonth(), fetchModulesSold(), fetchCompaniesStatus(),
      ]);
      setSummary(s); setRevenue([...r].reverse()); setModules(m); setCompanies(c);
    } catch (e: any) { setError(e?.message || 'No se pudo cargar el dashboard. ¿Aplicaste las migraciones 034 y 035?'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  if (loading) return <div className="page-container flex justify-center py-20"><Spinner size="lg" /></div>;

  const maxRev = Math.max(1, ...revenue.map((r) => r.total));
  const maxMod = Math.max(1, ...modules.map((m) => m.empresas));

  return (
    <div className="page-container">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <LayoutDashboard className="w-7 h-7 text-suma-600" />
          <h1 className="text-2xl font-heading font-bold text-gray-900 dark:text-white">Dashboard</h1>
        </div>
        <Button variant="ghost" onClick={load} leftIcon={<RefreshCw className="w-4 h-4" />}>Actualizar</Button>
      </div>

      {error && <Alert type="error" className="mb-4">{error}</Alert>}

      {/* KPIs */}
      {summary && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
            <Kpi icon={<Building2 className="w-5 h-5" />} label="Empresas" value={String(summary.empresas_total)} color="blue" />
            <Kpi icon={<CheckCircle2 className="w-5 h-5" />} label="Activas" value={String(summary.empresas_activas)} color="green" />
            <Kpi icon={<PauseCircle className="w-5 h-5" />} label="Suspendidas" value={String(summary.empresas_suspendidas)} color="orange" />
            <Kpi icon={<XCircle className="w-5 h-5" />} label="Canceladas" value={String(summary.empresas_canceladas)} color="red" />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <Kpi icon={<DollarSign className="w-5 h-5" />} label={`Ingresos ${summary.mes}`} value={formatCOP(summary.ingreso_mes)} color="green" />
            <Kpi icon={<TrendingUp className="w-5 h-5" />} label={`Ingresos ${summary.anio}`} value={formatCOP(summary.ingreso_anio)} color="blue" />
            <Kpi icon={<AlertTriangle className="w-5 h-5" />} label="Por cobrar + vencido" value={formatCOP(summary.por_cobrar + summary.vencido)} color="orange" />
            <Kpi icon={<LifeBuoy className="w-5 h-5" />} label="PQRS abiertos" value={String(summary.pqrs_abiertos)} color="purple" />
          </div>
        </>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        {/* Ingresos por mes */}
        <Card>
          <CardHeader><h3 className="font-semibold text-gray-900 dark:text-white">Ingresos por mes (pagados)</h3></CardHeader>
          <CardBody>
            {revenue.length === 0 ? <p className="text-sm text-gray-500">Aún no hay pagos registrados.</p> : (
              <div className="space-y-2">
                {revenue.map((r) => (
                  <div key={r.period} className="flex items-center gap-3">
                    <span className="text-xs text-gray-500 w-16">{r.period}</span>
                    <div className="flex-1 h-5 bg-gray-100 dark:bg-ink-700 rounded overflow-hidden">
                      <div className="h-full bg-suma-500 rounded" style={{ width: `${(r.total / maxRev) * 100}%` }} />
                    </div>
                    <span className="text-xs font-mono text-gray-700 dark:text-gray-300 w-24 text-right">{formatCOP(r.total)}</span>
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>

        {/* Módulos más vendidos */}
        <Card>
          <CardHeader><h3 className="font-semibold text-gray-900 dark:text-white">Módulos más vendidos</h3></CardHeader>
          <CardBody>
            {modules.length === 0 ? <p className="text-sm text-gray-500">Sin módulos activos.</p> : (
              <div className="space-y-2">
                {modules.map((m) => (
                  <div key={m.module_id} className="flex items-center gap-3">
                    <span className="text-xs text-gray-600 dark:text-gray-300 w-28 truncate">{m.name}</span>
                    <div className="flex-1 h-5 bg-gray-100 dark:bg-ink-700 rounded overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded" style={{ width: `${(m.empresas / maxMod) * 100}%` }} />
                    </div>
                    <span className="text-xs font-mono text-gray-700 dark:text-gray-300 w-10 text-right">{m.empresas}</span>
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      </div>

      {/* Estado de empresas */}
      <Card>
        <CardHeader><h3 className="font-semibold text-gray-900 dark:text-white">Estado de las empresas</h3></CardHeader>
        <div className="overflow-x-auto">
          <table className="suma-table">
            <thead><tr><th>Empresa</th><th>NIT</th><th>Suscripción</th><th>Último pago</th><th>Mensualidad</th><th>Pendiente</th></tr></thead>
            <tbody>
              {companies.map((c) => (
                <tr key={c.company_id}>
                  <td className="font-semibold text-gray-900 dark:text-white">{c.name}</td>
                  <td className="text-xs text-gray-500">{c.nit}</td>
                  <td><Badge variant={c.sub_status === 'activa' ? 'green' : c.sub_status === 'cancelada' ? 'red' : c.sub_status === 'pausada' ? 'yellow' : 'gray'}>{c.sub_status}</Badge></td>
                  <td className="text-sm text-gray-500">{c.last_paid_period ?? '—'}</td>
                  <td className="font-mono text-sm">{formatCOP(c.next_amount)}</td>
                  <td className="font-mono text-sm">{c.pending > 0 ? <span className="text-red-500">{formatCOP(c.pending)}</span> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function Kpi({ icon, label, value, color }: { icon: React.ReactNode; label: string; value: string; color: string }) {
  const c: Record<string, string> = {
    blue: 'bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400',
    green: 'bg-green-50 text-green-600 dark:bg-green-900/20 dark:text-green-400',
    orange: 'bg-orange-50 text-orange-600 dark:bg-orange-900/20 dark:text-orange-400',
    red: 'bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-400',
    purple: 'bg-purple-50 text-purple-600 dark:bg-purple-900/20 dark:text-purple-400',
  };
  return (
    <div className="bg-white dark:bg-ink-800 rounded-xl border border-gray-200 dark:border-ink-border p-4 shadow-card">
      <div className={`inline-flex p-2 rounded-lg ${c[color] ?? c.blue} mb-2`}>{icon}</div>
      <p className="text-xl font-heading font-extrabold text-gray-900 dark:text-white">{value}</p>
      <p className="text-xs text-gray-500">{label}</p>
    </div>
  );
}
