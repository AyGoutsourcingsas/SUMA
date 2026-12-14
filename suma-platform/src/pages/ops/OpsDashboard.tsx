// ============================================================
// SUMA — Dashboard de la Consola (visión del negocio SaaS)
// KPIs + ingresos por mes + módulos más vendidos + estado de empresas.
// Gráficas con CSS puro (barras) para no agregar dependencias pesadas.
// ============================================================
import { useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard, Building2, CheckCircle2, PauseCircle, XCircle,
  DollarSign, AlertTriangle, LifeBuoy, RefreshCw, TrendingUp, Download, Filter,
} from 'lucide-react';
import { Card, CardHeader, CardBody, Spinner, Alert, Badge, Button } from '@/components/ui';
import { formatCOP } from '@/config/brand';
import { downloadAsExcel } from '@/lib/excelExport';
import {
  fetchDashboardSummary, fetchRevenueByMonth, fetchModulesSold, fetchCompaniesStatus,
  fetchPaidBillings, fetchCompanyModules,
  type DashboardSummary, type CompanyStatusRow, type PaidBillingRow, type CompanyModuleRow,
} from '@/services/ops';

// Mapea un KPI clicable al estado de suscripción que filtra en la tabla.
type StatusFilter = 'todas' | 'activa' | 'pausada' | 'cancelada';

export default function OpsDashboard() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [revenue, setRevenue] = useState<{ period: string; total: number }[]>([]);
  const [modules, setModules] = useState<{ module_id: string; name: string; empresas: number }[]>([]);
  const [companies, setCompanies] = useState<CompanyStatusRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('todas');
  const [modTop, setModTop] = useState<5 | 10 | 0>(0);           // 0 = todos
  const tableRef = useRef<HTMLDivElement>(null);

  // Datos granulares para filtros tipo Power BI.
  const [paid, setPaid] = useState<PaidBillingRow[]>([]);
  const [compMods, setCompMods] = useState<CompanyModuleRow[]>([]);
  // Filtros: empresa y rango de fechas (periodos YYYY-MM).
  const [companyFilter, setCompanyFilter] = useState('');     // '' = todas
  const [fromPeriod, setFromPeriod] = useState('');           // '' = sin límite
  const [toPeriod, setToPeriod] = useState('');
  // Cruce clicable: al tocar un mes o un módulo, se muestra el detalle.
  const [drill, setDrill] = useState<{ kind: 'mes' | 'modulo'; key: string; label: string } | null>(null);

  // Al hacer clic en un KPI de empresas: filtra la tabla y baja hasta ella.
  const applyFilter = (f: StatusFilter) => {
    setStatusFilter(f);
    setTimeout(() => tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const load = async () => {
    setLoading(true); setError(null);
    try {
      const [s, r, m, c, pb, cm] = await Promise.all([
        fetchDashboardSummary(), fetchRevenueByMonth(), fetchModulesSold(), fetchCompaniesStatus(),
        fetchPaidBillings().catch(() => []), fetchCompanyModules().catch(() => []),
      ]);
      setSummary(s); setRevenue([...r].reverse()); setModules(m); setCompanies(c);
      setPaid(pb); setCompMods(cm);
    } catch (e: any) { setError(e?.message || 'No se pudo cargar el dashboard. ¿Aplicaste las migraciones 034 y 035?'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  if (loading) return <div className="page-container flex justify-center py-20"><Spinner size="lg" /></div>;

  // Lista de empresas para el selector (desde la tabla de estado).
  const companyOptions = companies.map((c) => ({ id: c.company_id, name: c.name }));

  // ¿Un periodo (YYYY-MM) cae dentro del rango elegido?
  const inRange = (period: string) =>
    (!fromPeriod || period >= fromPeriod) && (!toPeriod || period <= toPeriod);

  // Pagos filtrados por empresa + rango de fechas.
  const paidFiltered = paid.filter((p) =>
    (!companyFilter || p.company_id === companyFilter) && inRange(p.period));

  // Ingresos por mes derivados de los pagos filtrados (respeta empresa+rango).
  const revenueByPeriod = (() => {
    const map = new Map<string, number>();
    for (const p of paidFiltered) map.set(p.period, (map.get(p.period) ?? 0) + p.total);
    return Array.from(map.entries()).map(([period, total]) => ({ period, total }))
      .sort((a, b) => a.period.localeCompare(b.period));
  })();
  const filteredRevenue = revenueByPeriod.length ? revenueByPeriod : revenue.filter((r) => inRange(r.period));

  // Módulos: si hay empresa seleccionada, cuenta sus módulos; si no, el ranking global.
  const modulesData = companyFilter
    ? (() => {
        const ids = new Set(compMods.filter((m) => m.company_id === companyFilter).map((m) => m.module_id));
        return modules.filter((m) => ids.has(m.module_id));
      })()
    : modules;
  const sortedModules = [...modulesData].sort((a, b) => b.empresas - a.empresas);
  const filteredModules = modTop === 0 ? sortedModules : sortedModules.slice(0, modTop);

  const maxRev = Math.max(1, ...filteredRevenue.map((r) => r.total));
  const maxMod = Math.max(1, ...filteredModules.map((m) => m.empresas));
  const totalRevShown = filteredRevenue.reduce((s, r) => s + r.total, 0);

  // Detalle del cruce (tabla lateral): empresas que pagaron un mes, o empresas con un módulo.
  const drillRows: { empresa: string; valor?: number }[] = (() => {
    if (!drill) return [];
    if (drill.kind === 'mes') {
      return paidFiltered.filter((p) => p.period === drill.key)
        .map((p) => ({ empresa: p.company_name, valor: p.total }));
    }
    return compMods.filter((m) => m.module_id === drill.key)
      .map((m) => ({ empresa: m.company_name }));
  })();

  // Empresas visibles según el filtro de estado activo.
  const filteredCompanies = statusFilter === 'todas'
    ? companies
    : companies.filter((c) => c.sub_status === statusFilter);

  // Exporta a Excel exactamente lo que se ve (respeta el filtro).
  const exportCompanies = () => {
    const rows = filteredCompanies.map((c) => ({
      Empresa: c.name,
      NIT: c.nit,
      Suscripción: c.sub_status,
      'Último pago': c.last_paid_period ?? '—',
      Mensualidad: c.next_amount,
      Pendiente: c.pending,
    }));
    downloadAsExcel(rows, 'SUMA_estado_empresas', 'Estado empresas');
  };

  const filterLabels: Record<StatusFilter, string> = {
    todas: 'Todas', activa: 'Activas', pausada: 'Suspendidas', cancelada: 'Canceladas',
  };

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
            <Kpi icon={<Building2 className="w-5 h-5" />} label="Empresas" value={String(summary.empresas_total)} color="blue" onClick={() => applyFilter('todas')} />
            <Kpi icon={<CheckCircle2 className="w-5 h-5" />} label="Activas" value={String(summary.empresas_activas)} color="green" onClick={() => applyFilter('activa')} />
            <Kpi icon={<PauseCircle className="w-5 h-5" />} label="Suspendidas" value={String(summary.empresas_suspendidas)} color="orange" onClick={() => applyFilter('pausada')} />
            <Kpi icon={<XCircle className="w-5 h-5" />} label="Canceladas" value={String(summary.empresas_canceladas)} color="red" onClick={() => applyFilter('cancelada')} />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <Kpi icon={<DollarSign className="w-5 h-5" />} label={`Ingresos ${summary.mes}`} value={formatCOP(summary.ingreso_mes)} color="green" />
            <Kpi icon={<TrendingUp className="w-5 h-5" />} label={`Ingresos ${summary.anio}`} value={formatCOP(summary.ingreso_anio)} color="blue" />
            <Kpi icon={<AlertTriangle className="w-5 h-5" />} label="Por cobrar + vencido" value={formatCOP(summary.por_cobrar + summary.vencido)} color="orange" />
            <Kpi icon={<LifeBuoy className="w-5 h-5" />} label="PQRS abiertos" value={String(summary.pqrs_abiertos)} color="purple" />
          </div>
        </>
      )}

      {/* Barra de filtros tipo Power BI: empresa + rango de fechas */}
      <Card className="mb-6">
        <CardBody className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Empresa</label>
            <select value={companyFilter} onChange={(e) => { setCompanyFilter(e.target.value); setDrill(null); }}
              className="px-3 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 w-56">
              <option value="">Todas las empresas</option>
              {companyOptions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Desde (mes)</label>
            <input type="month" value={fromPeriod} onChange={(e) => { setFromPeriod(e.target.value); setDrill(null); }}
              className="px-3 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Hasta (mes)</label>
            <input type="month" value={toPeriod} onChange={(e) => { setToPeriod(e.target.value); setDrill(null); }}
              className="px-3 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700" />
          </div>
          {(companyFilter || fromPeriod || toPeriod) && (
            <Button size="sm" variant="ghost" onClick={() => { setCompanyFilter(''); setFromPeriod(''); setToPeriod(''); setDrill(null); }}>Limpiar filtros</Button>
          )}
        </CardBody>
      </Card>

      {/* Tabla lateral de detalle (drill-down) al hacer clic en una barra */}
      {drill && (
        <Card className="mb-6 border-suma-300">
          <CardHeader>
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-gray-900 dark:text-white">
                {drill.kind === 'mes' ? `Empresas que pagaron en ${drill.label}` : `Empresas con el módulo ${drill.label}`}
              </h3>
              <Button size="xs" variant="ghost" onClick={() => setDrill(null)}>Cerrar</Button>
            </div>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="suma-table">
              <thead><tr><th>Empresa</th>{drill.kind === 'mes' && <th>Pagó</th>}</tr></thead>
              <tbody>
                {drillRows.length === 0 ? (
                  <tr><td colSpan={2} className="text-center text-sm text-gray-500 py-4">Sin datos.</td></tr>
                ) : drillRows.map((r, i) => (
                  <tr key={i}><td className="font-medium text-gray-900 dark:text-white">{r.empresa}</td>
                    {drill.kind === 'mes' && <td className="font-mono text-sm">{formatCOP(r.valor ?? 0)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        {/* Ingresos por mes */}
        <Card>
          <CardHeader>
            <h3 className="font-semibold text-gray-900 dark:text-white">Ingresos por mes (pagados)</h3>
            <p className="text-xs text-gray-400 mt-1">
              Total mostrado: <span className="font-mono text-gray-600 dark:text-gray-300">{formatCOP(totalRevShown)}</span>
              <span className="ml-2">· clic en un mes para ver qué empresas pagaron</span>
            </p>
          </CardHeader>
          <CardBody>
            {filteredRevenue.length === 0 ? <p className="text-sm text-gray-500">Aún no hay pagos registrados.</p> : (
              <div className="space-y-2">
                {filteredRevenue.map((r) => (
                  <button key={r.period} onClick={() => setDrill({ kind: 'mes', key: r.period, label: r.period })}
                    className={`w-full flex items-center gap-3 rounded px-1 py-0.5 hover:bg-gray-50 dark:hover:bg-white/5 ${drill?.kind === 'mes' && drill.key === r.period ? 'ring-1 ring-suma-400' : ''}`}>
                    <span className="text-xs text-gray-500 w-16">{r.period}</span>
                    <div className="flex-1 h-5 bg-gray-100 dark:bg-ink-700 rounded overflow-hidden">
                      <div className="h-full bg-suma-500 rounded" style={{ width: `${(r.total / maxRev) * 100}%` }} />
                    </div>
                    <span className="text-xs font-mono text-gray-700 dark:text-gray-300 w-24 text-right">{formatCOP(r.total)}</span>
                  </button>
                ))}
              </div>
            )}
          </CardBody>
        </Card>

        {/* Módulos más vendidos */}
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-gray-900 dark:text-white">Módulos más vendidos</h3>
              <div className="flex items-center gap-1">
                {([5, 10, 0] as const).map((n) => (
                  <button key={n} onClick={() => setModTop(n)}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                      modTop === n ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-ink-700 dark:text-gray-300'
                    }`}>
                    {n === 0 ? 'Todos' : `Top ${n}`}
                  </button>
                ))}
              </div>
            </div>
          </CardHeader>
          <CardBody>
            {filteredModules.length === 0 ? <p className="text-sm text-gray-500">Sin módulos activos.</p> : (
              <div className="space-y-2">
                {filteredModules.map((m) => (
                  <button key={m.module_id} onClick={() => setDrill({ kind: 'modulo', key: m.module_id, label: m.name })}
                    className={`w-full flex items-center gap-3 rounded px-1 py-0.5 hover:bg-gray-50 dark:hover:bg-white/5 ${drill?.kind === 'modulo' && drill.key === m.module_id ? 'ring-1 ring-emerald-400' : ''}`}>
                    <span className="text-xs text-gray-600 dark:text-gray-300 w-28 truncate text-left">{m.name}</span>
                    <div className="flex-1 h-5 bg-gray-100 dark:bg-ink-700 rounded overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded" style={{ width: `${(m.empresas / maxMod) * 100}%` }} />
                    </div>
                    <span className="text-xs font-mono text-gray-700 dark:text-gray-300 w-10 text-right">{m.empresas}</span>
                  </button>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      </div>

      {/* Estado de empresas */}
      <div ref={tableRef}>
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-semibold text-gray-900 dark:text-white">Estado de las empresas</h3>
              <div className="flex flex-wrap items-center gap-2">
                {/* Filtro por estado (Power BI light): también se activa desde los KPIs */}
                <div className="flex items-center gap-1 text-gray-400"><Filter className="w-4 h-4" /></div>
                {(Object.keys(filterLabels) as StatusFilter[]).map((f) => (
                  <button key={f} onClick={() => setStatusFilter(f)}
                    className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                      statusFilter === f
                        ? 'bg-suma-600 text-white'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-ink-700 dark:text-gray-300'
                    }`}>
                    {filterLabels[f]}
                  </button>
                ))}
                <Button size="sm" variant="secondary" onClick={exportCompanies}
                  disabled={filteredCompanies.length === 0}
                  leftIcon={<Download className="w-4 h-4" />}>Excel</Button>
              </div>
            </div>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="suma-table">
              <thead><tr><th>Empresa</th><th>NIT</th><th>Suscripción</th><th>Último pago</th><th>Mensualidad</th><th>Pendiente</th></tr></thead>
              <tbody>
                {filteredCompanies.length === 0 ? (
                  <tr><td colSpan={6} className="text-center text-sm text-gray-500 py-6">No hay empresas {statusFilter !== 'todas' ? filterLabels[statusFilter].toLowerCase() : ''}.</td></tr>
                ) : filteredCompanies.map((c) => (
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
    </div>
  );
}

function Kpi({ icon, label, value, color, onClick }: {
  icon: React.ReactNode; label: string; value: string; color: string; onClick?: () => void;
}) {
  const c: Record<string, string> = {
    blue: 'bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400',
    green: 'bg-green-50 text-green-600 dark:bg-green-900/20 dark:text-green-400',
    orange: 'bg-orange-50 text-orange-600 dark:bg-orange-900/20 dark:text-orange-400',
    red: 'bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-400',
    purple: 'bg-purple-50 text-purple-600 dark:bg-purple-900/20 dark:text-purple-400',
  };
  const base = 'bg-white dark:bg-ink-800 rounded-xl border border-gray-200 dark:border-ink-border p-4 shadow-card text-left w-full';
  const body = (
    <>
      <div className={`inline-flex p-2 rounded-lg ${c[color] ?? c.blue} mb-2`}>{icon}</div>
      <p className="text-xl font-heading font-extrabold text-gray-900 dark:text-white">{value}</p>
      <p className="text-xs text-gray-500">{label}</p>
    </>
  );
  // Si es clicable, lo renderizamos como botón con feedback visual (hover/anillo).
  if (onClick) {
    return (
      <button type="button" onClick={onClick}
        className={`${base} transition-all hover:shadow-lg hover:border-suma-300 hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-suma-500 cursor-pointer`}>
        {body}
      </button>
    );
  }
  return <div className={base}>{body}</div>;
}
