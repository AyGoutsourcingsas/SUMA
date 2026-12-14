// ============================================================
// SUMA — Seguridad de la Consola (superadmin)
// 2FA, cambio de contraseña y respaldo de datos (export a Excel de las tablas
// clave del SaaS: empresas, suscripciones, cobros). Solo superadmin.
// ============================================================
import { useEffect, useState } from 'react';
import { ShieldCheck, KeyRound, Download, FileSpreadsheet } from 'lucide-react';
import { Card, CardHeader, CardBody, Button, Alert } from '@/components/ui';
import { useAppStore } from '@/store/AppStore';
import { resetPassword } from '@/services/auth';
import { supabase } from '@/services/supabase';
import { downloadMultiSheetExcel } from '@/lib/excelExport';
import TwoFactorSetup from '@/components/security/TwoFactorSetup';

// Módulos que se pueden respaldar por empresa → tablas que los componen.
// Cada entrada genera una hoja en el Excel (filtrada por company_id).
const MODULE_TABLES: { key: string; label: string; tables: string[] }[] = [
  { key: 'costos',        label: 'Costos e Inventario', tables: ['materials', 'material_cost_history', 'item_groups', 'suppliers', 'recipes', 'recipe_ingredients', 'inventory_items', 'inventory_movements', 'depreciable_resources', 'depreciations', 'locations', 'units'] },
  { key: 'nomina',        label: 'Nómina',              tables: ['payroll_runs', 'payslips', 'payroll_params'] },
  { key: 'productividad', label: 'Productividad',       tables: ['time_entries', 'module_sessions'] },
  { key: 'rrhh',          label: 'RRHH',                tables: ['employees', 'hr_requests', 'incapacities', 'novedad_params'] },
  { key: 'tareas',        label: 'Tareas',              tables: ['tasks'] },
  { key: 'ventas',        label: 'Ventas',              tables: ['products', 'product_items', 'sales', 'purchases'] },
  { key: 'general',       label: 'General',             tables: ['company_parameters', 'company_users', 'company_modules', 'subscriptions', 'billings', 'billing_items'] },
];

interface CompanyOpt { id: string; name: string }

export default function OpsSeguridad() {
  const { state } = useAppStore();
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [backing, setBacking] = useState(false);

  // Backup por empresa: lista de empresas + empresa y módulos seleccionados.
  const [companies, setCompanies] = useState<CompanyOpt[]>([]);
  const [selCompany, setSelCompany] = useState('');
  const [selModules, setSelModules] = useState<string[]>(MODULE_TABLES.map((m) => m.key));
  const [backingCompany, setBackingCompany] = useState(false);

  useEffect(() => {
    supabase.from('companies').select('id,name').order('name')
      .then(({ data }) => setCompanies((data as CompanyOpt[]) ?? []));
  }, []);

  const sendReset = async () => {
    setErr(null);
    try { if (state.user?.email) { await resetPassword(state.user.email); setSent(true); } }
    catch (e) { setErr((e as Error).message || 'No se pudo enviar el correo.'); }
  };

  const toggleModule = (key: string) =>
    setSelModules((prev) => prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]);

  // Respaldo global del SaaS: una hoja por tabla clave. Excel, no JSON.
  const backup = async () => {
    setBacking(true); setErr(null);
    try {
      const [companiesRes, subs, billings, modules] = await Promise.all([
        supabase.from('companies').select('*'),
        supabase.from('subscriptions').select('*'),
        supabase.from('billings').select('*'),
        supabase.from('company_modules').select('*'),
      ]);
      downloadMultiSheetExcel([
        { name: 'Empresas', rows: companiesRes.data ?? [] },
        { name: 'Suscripciones', rows: subs.data ?? [] },
        { name: 'Cobros', rows: billings.data ?? [] },
        { name: 'Modulos', rows: modules.data ?? [] },
      ], 'SUMA_respaldo_general');
    } catch (e: any) { setErr(e?.message || 'No se pudo generar el respaldo.'); }
    finally { setBacking(false); }
  };

  // Respaldo de UNA empresa: una hoja por módulo seleccionado (filtrado por
  // company_id). Útil para entregar su información a un cliente.
  const backupCompany = async () => {
    if (!selCompany) { setErr('Elige una empresa para respaldar.'); return; }
    if (selModules.length === 0) { setErr('Selecciona al menos un módulo.'); return; }
    setBackingCompany(true); setErr(null);
    try {
      const chosen = MODULE_TABLES.filter((m) => selModules.includes(m.key));
      const sheets: { name: string; rows: Record<string, unknown>[] }[] = [];
      for (const mod of chosen) {
        const merged: Record<string, unknown>[] = [];
        for (const table of mod.tables) {
          const { data, error } = await supabase.from(table).select('*').eq('company_id', selCompany);
          // Ignoramos tablas que no tengan company_id o no existan en este entorno.
          if (error) continue;
          for (const row of (data ?? [])) merged.push({ _tabla: table, ...(row as Record<string, unknown>) });
        }
        sheets.push({ name: mod.label, rows: merged.length ? merged : [{ _info: 'Sin datos' }] });
      }
      const companyName = companies.find((c) => c.id === selCompany)?.name ?? 'empresa';
      const safe = companyName.replace(/[^a-z0-9]+/gi, '_').slice(0, 40);
      downloadMultiSheetExcel(sheets, `SUMA_respaldo_${safe}`);
    } catch (e: any) { setErr(e?.message || 'No se pudo generar el respaldo de la empresa.'); }
    finally { setBackingCompany(false); }
  };

  return (
    <div className="page-container max-w-3xl">
      <div className="flex items-center gap-3 mb-6">
        <ShieldCheck className="w-7 h-7 text-suma-600" />
        <h1 className="text-2xl font-heading font-bold text-gray-900 dark:text-white">Seguridad</h1>
      </div>

      {err && <Alert type="error" className="mb-4">{err}</Alert>}

      {/* 2FA obligatorio para el superadmin */}
      <div className="mb-6"><TwoFactorSetup required /></div>

      {/* Cambio de contraseña */}
      <Card className="mb-6">
        <CardHeader><div className="flex items-center gap-2"><KeyRound className="w-5 h-5 text-suma-600" /><h2 className="font-semibold text-gray-900 dark:text-white">Contraseña</h2></div></CardHeader>
        <CardBody>
          {sent ? (
            <Alert type="success">Te enviamos un correo a <strong>{state.user?.email}</strong> para cambiar tu contraseña.</Alert>
          ) : (
            <div className="flex items-center justify-between gap-4">
              <p className="text-sm text-gray-600 dark:text-gray-400">Enviaremos un enlace seguro a tu correo para restablecer la contraseña.</p>
              <Button variant="secondary" onClick={sendReset}>Cambiar contraseña</Button>
            </div>
          )}
        </CardBody>
      </Card>

      {/* Respaldo global del SaaS */}
      <Card className="mb-6">
        <CardHeader><div className="flex items-center gap-2"><FileSpreadsheet className="w-5 h-5 text-suma-600" /><h2 className="font-semibold text-gray-900 dark:text-white">Respaldo general (Excel)</h2></div></CardHeader>
        <CardBody>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
            Descarga un archivo <strong>Excel (.xlsx)</strong> con la información clave del SaaS: cada hoja es una
            tabla (empresas, suscripciones, cobros y módulos). Fácil de leer y guardar.
          </p>
          <Button onClick={backup} loading={backing} leftIcon={<Download className="w-4 h-4" />}>Descargar respaldo general</Button>
        </CardBody>
      </Card>

      {/* Respaldo por empresa (por módulos, en hojas separadas) */}
      <Card>
        <CardHeader><div className="flex items-center gap-2"><FileSpreadsheet className="w-5 h-5 text-suma-600" /><h2 className="font-semibold text-gray-900 dark:text-white">Respaldo por empresa (Excel)</h2></div></CardHeader>
        <CardBody>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
            Respalda la información de <strong>una empresa</strong> en un Excel con una <strong>hoja por módulo</strong>.
            Ideal para entregarle sus datos a un cliente. Elige la empresa y qué módulos incluir.
          </p>

          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Empresa</label>
          <select value={selCompany} onChange={(e) => setSelCompany(e.target.value)}
            className="w-full mb-4 px-3 py-2 rounded-lg border border-gray-300 dark:border-ink-border bg-white dark:bg-ink-700 text-sm">
            <option value="">— Elige una empresa —</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>

          <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Módulos a respaldar</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-4">
            {MODULE_TABLES.map((m) => (
              <label key={m.key} className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
                <input type="checkbox" checked={selModules.includes(m.key)} onChange={() => toggleModule(m.key)}
                  className="rounded border-gray-300 text-suma-600 focus:ring-suma-500" />
                {m.label}
              </label>
            ))}
          </div>

          <Button onClick={backupCompany} loading={backingCompany} disabled={!selCompany}
            leftIcon={<Download className="w-4 h-4" />}>Descargar respaldo de la empresa</Button>
        </CardBody>
      </Card>
    </div>
  );
}
