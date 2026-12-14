// ============================================================
// SUMA Platform — Home (landing) · diseño minimalista pro
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, CheckCircle, Users, Package, Calculator,
  CheckSquare, TrendingUp, Shield, Zap, Globe, LogIn,
  RefreshCw, Layers, BarChart3, Wallet, ListChecks,
} from 'lucide-react';
import { Button } from '@/components/ui';
import { MODULES_CONFIG, formatCOP } from '@/config/brand';
import { fetchModulePrices } from '@/services/modules/cobros';

// Beneficios estilo "tecnología propia" (banda oscura, tarjetas sobrias).
const BENEFITS = [
  { icon: <Shield className="w-5 h-5" />, title: 'Aislamiento por empresa', desc: 'Cada empresa ve solo sus datos, garantizado a nivel de base de datos (RLS) y segundo factor.' },
  { icon: <Layers className="w-5 h-5" />, title: 'Módulos independientes', desc: 'Contrata solo lo que necesitas y agrega módulos cuando tu empresa crezca.' },
  { icon: <RefreshCw className="w-5 h-5" />, title: 'Datos conectados', desc: 'Costos, inventario y ventas comparten información en tiempo real, sin recapturar.' },
  { icon: <BarChart3 className="w-5 h-5" />, title: 'Información al día', desc: 'Reportes y tableros claros para decidir rápido. Exporta a Excel cuando lo necesites.' },
  { icon: <Zap className="w-5 h-5" />, title: 'Hecho para operar', desc: 'Pensado para el día a día: rápido, visible y fácil, sin curva de aprendizaje.' },
  { icon: <Globe className="w-5 h-5" />, title: 'Hecho para Colombia', desc: 'Pesos, NIT y español colombiano. Pagos con Wompi.' },
];

const MODULE_ICONS_MAP: Record<string, React.ReactNode> = {
  rrhh: <Users className="w-6 h-6" />,
  nomina: <Wallet className="w-6 h-6" />,
  productividad: <CheckSquare className="w-6 h-6" />,
  tareas: <ListChecks className="w-6 h-6" />,
  inventarios: <Package className="w-6 h-6" />,
  costos: <Calculator className="w-6 h-6" />,
  ventas: <TrendingUp className="w-6 h-6" />,
};

const COLOR_MAP: Record<string, string> = {
  blue: 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400',
  green: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400',
  purple: 'bg-purple-50 text-purple-600 dark:bg-purple-500/15 dark:text-purple-400',
  orange: 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400',
  red: 'bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400',
  teal: 'bg-teal-50 text-teal-600 dark:bg-teal-500/15 dark:text-teal-400',
};

export default function Home() {
  // Precios reales desde la BD (lo que edita el superadmin en Tarifas).
  const [dbPrices, setDbPrices] = useState<Record<string, { price: number; active: boolean }>>({});
  useEffect(() => {
    fetchModulePrices()
      .then((rows) => {
        const map: Record<string, { price: number; active: boolean }> = {};
        rows.forEach((r) => { map[r.module_id] = { price: r.price_monthly, active: r.is_active }; });
        setDbPrices(map);
      })
      .catch(() => setDbPrices({}));
  }, []);

  const modules = useMemo(() =>
    MODULES_CONFIG
      .filter((m) => dbPrices[m.id]?.active !== false)
      .map((m) => ({ ...m, price_monthly: dbPrices[m.id]?.price ?? m.price_monthly })),
  [dbPrices]);

  return (
    <div>
      {/* ── Hero ── */}
      <section className="hero-gradient text-white py-24 px-4">
        <div className="max-w-4xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 bg-white/15 backdrop-blur-sm rounded-full px-4 py-1.5 text-sm font-medium mb-6">
            <Zap className="w-4 h-4" />
            Plataforma SaaS empresarial modular
          </div>
          <h1 className="font-heading text-4xl md:text-5xl font-extrabold leading-[1.1] tracking-tight mb-6">
            Gestiona tu empresa con <span className="text-white/85">SUMA</span>
          </h1>
          <p className="text-base md:text-lg text-white/75 mb-8 max-w-2xl mx-auto leading-relaxed">
            Todo en un solo lugar: Tareas, Productividad, Nómina, RRHH, Costos e Inventario y Ventas.
            Contrata solo lo que necesitas, desde <strong className="text-white">{formatCOP(69000)}/mes</strong> por módulo.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link to="/precios">
              {/* Botón sólido blanco con texto de marca: legible sobre el hero
                  en claro y oscuro (no depende de variant ghost). */}
              <span className="inline-flex items-center justify-center gap-2 bg-white !text-suma-700 hover:bg-white/90 shadow-pop font-semibold px-6 py-2.5 rounded-xl text-[15px] transition-colors cursor-pointer">
                Ver planes y precios <ArrowRight className="w-4 h-4" />
              </span>
            </Link>
            <Link to="/login">
              <span className="inline-flex items-center justify-center gap-2 bg-white/10 !text-white hover:bg-white/20 border border-white/40 font-semibold px-6 py-2.5 rounded-xl text-[15px] transition-colors cursor-pointer">
                <LogIn className="w-4 h-4" /> ¿Ya eres cliente? Ingresa
              </span>
            </Link>
          </div>
        </div>
      </section>

      {/* ── Banda de beneficios (estilo "tecnología propia") ── */}
      <section className="bg-ink text-white py-20 px-4">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-12">
            <p className="text-suma-400 font-semibold tracking-widest text-xs uppercase mb-2">Plataforma SUMA</p>
            <h2 className="font-heading text-3xl md:text-4xl font-extrabold tracking-tight">
              Tecnología al servicio de tu operación
            </h2>
            <p className="mt-3 text-white/60 max-w-xl mx-auto">
              Una base sólida, segura y conectada para que tu equipo trabaje más rápido y con menos errores.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {BENEFITS.map((b) => (
              <div key={b.title} className="bg-ink-800 border border-ink-border rounded-xl p-6 hover:border-suma-700 transition-colors">
                <div className="w-10 h-10 rounded-lg bg-suma-500/15 text-suma-400 flex items-center justify-center mb-4">
                  {b.icon}
                </div>
                <h3 className="font-heading font-bold text-white mb-1.5">{b.title}</h3>
                <p className="text-sm text-white/60 leading-relaxed">{b.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Módulos ── */}
      <section className="py-20 px-4 bg-gray-50 dark:bg-ink">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="font-heading text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white">Módulos disponibles</h2>
            <p className="mt-3 text-gray-600 dark:text-gray-400">
              Activa los que necesitas, agrega el resto cuando crezcas.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {modules.map((mod) => (
              <div
                key={mod.id}
                className="bg-white dark:bg-ink-800 rounded-xl border border-gray-200 dark:border-ink-border p-6 hover:border-suma-400 dark:hover:border-suma-700 hover:shadow-card-hover transition-all shadow-card"
              >
                <div className={`w-12 h-12 rounded-xl flex items-center justify-center mb-4 ${COLOR_MAP[mod.color]}`}>
                  {MODULE_ICONS_MAP[mod.id]}
                </div>
                <h3 className="font-heading font-bold text-gray-900 dark:text-white mb-1">{mod.fullName}</h3>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">{mod.description}</p>
                <ul className="space-y-1.5 mb-4">
                  {mod.features.slice(0, 3).map((f) => (
                    <li key={f} className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                      {f}
                    </li>
                  ))}
                </ul>
                <p className="text-suma-600 dark:text-suma-400 font-semibold text-sm">
                  Desde {formatCOP(mod.price_monthly)}/mes
                </p>
              </div>
            ))}
          </div>
          <div className="text-center mt-10">
            <Link to="/precios">
              <Button size="lg" rightIcon={<ArrowRight className="w-4 h-4" />}>Ver todos los precios</Button>
            </Link>
          </div>
        </div>
      </section>

      {/* ── CTA final ── */}
      <section className="bg-suma-600 py-20 px-4 text-white text-center">
        <div className="max-w-2xl mx-auto">
          <h2 className="font-heading text-3xl font-extrabold tracking-tight mb-4">¿Listo para digitalizar tu empresa?</h2>
          <p className="text-white/80 mb-8">
            Empieza con el módulo que más necesitas. Sin contratos largos ni costos ocultos.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link to="/precios">
              <span className="inline-flex items-center justify-center gap-2 bg-white !text-suma-700 hover:bg-white/90 shadow-pop font-semibold px-6 py-2.5 rounded-xl text-[15px] transition-colors cursor-pointer">Contratar ahora</span>
            </Link>
            <Link to="/login">
              <span className="inline-flex items-center justify-center gap-2 bg-white/10 !text-white hover:bg-white/20 border border-white/40 font-semibold px-6 py-2.5 rounded-xl text-[15px] transition-colors cursor-pointer">
                <LogIn className="w-4 h-4" /> Ingresar a la plataforma
              </span>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
