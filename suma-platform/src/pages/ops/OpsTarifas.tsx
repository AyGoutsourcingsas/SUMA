// ============================================================
// SUMA — Tarifas y precios (consola)
// Edita los precios de los módulos (lo que paga cada empresa por módulo) y
// los conceptos de cobro extra (afiliaciones, contratos…). Solo superadmin.
// ============================================================
import { useEffect, useState } from 'react';
import { Tag, Plus, Trash2, Save, RefreshCw, Receipt } from 'lucide-react';
import { Card, CardHeader, CardBody, Button, Alert, Spinner, Field, Badge } from '@/components/ui';
import {
  fetchModulePrices, updateModulePrice,
  fetchAllChargeConcepts, upsertChargeConcept, deleteChargeConcept, generateBillings,
  fetchBillingPreview, emitBilling, emitPeriod, autoEmitDueBillings,
  type ModulePrice, type ChargeConcept, type BillingPreviewRow,
} from '@/services/modules/cobros';
import { formatCOP } from '@/config/brand';

function currentPeriod(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function OpsTarifas() {
  const [prices, setPrices] = useState<ModulePrice[]>([]);
  const [concepts, setConcepts] = useState<ChargeConcept[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const load = async () => {
    setLoading(true); setError(null);
    try {
      const [p, c] = await Promise.all([fetchModulePrices(), fetchAllChargeConcepts()]);
      setPrices(p); setConcepts(c);
    } catch (e: any) { setError(e?.message || 'No se pudo cargar. ¿Aplicaste las migraciones 018 y 033?'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  if (loading) return <div className="page-container flex justify-center py-20"><Spinner size="lg" /></div>;

  return (
    <div className="page-container">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <Tag className="w-7 h-7 text-suma-600" />
          <h1 className="text-2xl font-heading font-bold text-gray-900 dark:text-white">Tarifas y precios</h1>
        </div>
        <Button variant="ghost" onClick={load} leftIcon={<RefreshCw className="w-4 h-4" />}>Actualizar</Button>
      </div>

      {error && <Alert type="error" className="mb-4">{error}</Alert>}
      {info && <Alert type="success" className="mb-4">{info}</Alert>}

      {/* Precios de módulos */}
      <Card className="mb-6">
        <CardHeader><h3 className="font-semibold text-gray-900 dark:text-white">Precio por módulo (mensual)</h3></CardHeader>
        <CardBody>
          <p className="text-sm text-gray-500 mb-4">Es lo que paga cada empresa por módulo contratado. Se usa para generar los cobros y se muestra en la página de precios.</p>
          <div className="space-y-2">
            {prices.map((p) => (
              <PriceRow key={p.module_id} price={p}
                onSave={async (v) => { try { await updateModulePrice(p.module_id, { price_monthly: v }); setInfo(`Precio de ${p.name} actualizado.`); await load(); } catch (e: any) { setError(e?.message); } }}
                onToggle={async (a) => { try { await updateModulePrice(p.module_id, { is_active: a }); await load(); } catch (e: any) { setError(e?.message); } }} />
            ))}
          </div>
        </CardBody>
      </Card>

      {/* Generar cobros del mes */}
      <GenerateBillingsCard setError={setError} setInfo={setInfo} />

      {/* Conceptos de cobro extra */}
      <ConceptsCard concepts={concepts} onChange={load} setError={setError} setInfo={setInfo} />
    </div>
  );
}

// Genera las mensualidades (borrador) y muestra una PREVISUALIZACIÓN editable.
// El cliente NO ve el cobro hasta que lo EMITES (clic) o hasta el auto-envío
// del día siguiente a su fecha de emisión. Salta empresas de cortesía.
function GenerateBillingsCard({ setError, setInfo }: {
  setError: (s: string | null) => void; setInfo: (s: string | null) => void;
}) {
  const [period, setPeriod] = useState(currentPeriod());
  const [busy, setBusy] = useState(false);
  const [loadingPrev, setLoadingPrev] = useState(false);
  const [rows, setRows] = useState<BillingPreviewRow[]>([]);
  const [loadedPeriod, setLoadedPeriod] = useState('');

  // Al montar: respaldo de auto-emisión (por si pasó la fecha y no hubo clic).
  useEffect(() => { autoEmitDueBillings().catch(() => 0); }, []);

  const loadPreview = async (p: string) => {
    if (!/^\d{4}-\d{2}$/.test(p)) { setError('Elige un mes válido.'); return; }
    setLoadingPrev(true); setError(null);
    try {
      const data = await fetchBillingPreview(p);
      setRows(data); setLoadedPeriod(p);
      if (data.length === 0) setInfo(`No hay cobros del periodo ${p}. Usa "Preparar cobros" para generarlos.`);
    } catch (e: any) {
      setError('No se pudo cargar la previsualización. Verifica que aplicaste la migración 041 en Supabase. Detalle: ' + (e?.message || e));
    } finally { setLoadingPrev(false); }
  };

  const generate = async () => {
    if (!/^\d{4}-\d{2}$/.test(period)) { setError('Elige un mes válido.'); return; }
    setBusy(true); setError(null); setInfo(null);
    try {
      const res = await generateBillings(period);
      setInfo(`Periodo ${res.periodo}: ${res.creados} cobros preparados (borrador), ${res.omitidos} ya existían o eran cortesía. Revísalos abajo y emítelos.`);
      await loadPreview(period);
    } catch (e: any) { setError('No se pudieron generar los cobros. ¿Aplicaste la migración 041? Detalle: ' + (e?.message || e)); }
    finally { setBusy(false); }
  };

  const emitOne = async (id: string) => {
    try { await emitBilling(id); setInfo('Cobro emitido. Ya es visible para el cliente.'); await loadPreview(loadedPeriod); }
    catch (e: any) { setError(e?.message); }
  };
  const emitAll = async () => {
    if (!confirm(`¿Emitir TODOS los cobros en borrador de ${loadedPeriod}? Quedarán visibles para los clientes.`)) return;
    try { const n = await emitPeriod(loadedPeriod); setInfo(`${n} cobros emitidos.`); await loadPreview(loadedPeriod); }
    catch (e: any) { setError(e?.message); }
  };

  const borradores = rows.filter((r) => !r.emitted).length;

  return (
    <Card className="mb-6">
      <CardHeader>
        <div className="flex items-center gap-2"><Receipt className="w-5 h-5 text-suma-600" /><h3 className="font-semibold text-gray-900 dark:text-white">Generar cobros del mes</h3></div>
      </CardHeader>
      <CardBody>
        <p className="text-sm text-gray-500 mb-4">
          Prepara las cuentas de cobro del periodo en <strong>borrador</strong> (el cliente NO las ve aún). Revísalas y
          <strong> emítelas</strong> para que el cliente las reciba. Si no las emites, se envían solas el día siguiente a su
          fecha de emisión. Las empresas de <strong>cortesía</strong> se omiten.
        </p>
        <div className="flex items-end gap-2 flex-wrap mb-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Mes a cobrar</label>
            <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)}
              className="px-3 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700" />
          </div>
          <Button onClick={generate} loading={busy} leftIcon={<Receipt className="w-4 h-4" />}>Preparar cobros</Button>
          <Button variant="secondary" onClick={() => loadPreview(period)} loading={loadingPrev}>Ver previsualización</Button>
        </div>

        {/* Previsualización: aparece tras preparar o ver. Muestra mensaje si está vacía. */}
        {loadedPeriod && (
          <>
            <div className="flex items-center justify-between mb-2">
              <p className="text-sm font-semibold text-gray-900 dark:text-white">Previsualización · {loadedPeriod}</p>
              {borradores > 0 && <Button size="sm" onClick={emitAll}>Emitir todos ({borradores})</Button>}
            </div>
            {rows.length === 0 ? (
              <p className="text-sm text-gray-500 py-4 border-t border-gray-100 dark:border-ink-border">
                No hay cobros preparados para {loadedPeriod}. Pulsa <strong>Preparar cobros</strong> para generarlos.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="suma-table">
                  <thead><tr><th>Empresa</th><th>Detalle</th><th>Total</th><th>Estado</th><th></th></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.billing_id}>
                        <td className="font-semibold text-gray-900 dark:text-white">{r.company_name}</td>
                        <td className="text-xs text-gray-500">
                          {r.items.length === 0 ? '—' : r.items.map((it, i) => (
                            <span key={i} className="block">{it.desc}: {formatCOP(it.amount)}{it.kind === 'extra' ? ' (extra)' : ''}</span>
                          ))}
                        </td>
                        <td className="font-mono text-sm">{formatCOP(r.total)}</td>
                        <td><Badge variant={r.emitted ? 'green' : 'yellow'}>{r.emitted ? 'Emitido' : 'Borrador'}</Badge></td>
                        <td>{!r.emitted && <Button size="xs" onClick={() => emitOne(r.billing_id)}>Emitir</Button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-xs text-gray-400 mt-2">Para ajustar montos usa el panel de cada empresa (cobro extra / desmarcar). Aquí emites cuando esté todo correcto.</p>
          </>
        )}
      </CardBody>
    </Card>
  );
}

function PriceRow({ price, onSave, onToggle }: {
  price: ModulePrice; onSave: (v: number) => void; onToggle: (a: boolean) => void;
}) {
  const [value, setValue] = useState(String(price.price_monthly));
  const dirty = Number(value) !== price.price_monthly;
  return (
    <div className="flex items-center justify-between gap-3 py-2 border-b border-gray-100 dark:border-ink-border last:border-0">
      <span className="font-medium text-gray-900 dark:text-white text-sm w-40">{price.name}</span>
      <div className="flex items-center gap-2 flex-1 justify-end">
        <input type="number" value={value} onChange={(e) => setValue(e.target.value)}
          className="w-36 px-2 py-1.5 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 font-mono" />
        {dirty && <Button size="xs" onClick={() => onSave(Number(value))} leftIcon={<Save className="w-3.5 h-3.5" />}>Guardar</Button>}
        <label className="inline-flex items-center gap-1.5 text-xs text-gray-500">
          <input type="checkbox" checked={price.is_active} onChange={(e) => onToggle(e.target.checked)} /> activo
        </label>
      </div>
    </div>
  );
}

function ConceptsCard({ concepts, onChange, setError, setInfo }: {
  concepts: ChargeConcept[]; onChange: () => void; setError: (s: string | null) => void; setInfo: (s: string | null) => void;
}) {
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState(0);

  const add = async () => {
    if (!newName.trim()) { setError('Escribe el nombre del concepto.'); return; }
    try { await upsertChargeConcept({ name: newName.trim(), unit_price: newPrice }); setNewName(''); setNewPrice(0); setInfo('Concepto agregado.'); onChange(); }
    catch (e: any) { setError(e?.message); }
  };

  return (
    <Card>
      <CardHeader><h3 className="font-semibold text-gray-900 dark:text-white">Conceptos de cobro extra (afiliaciones, contratos…)</h3></CardHeader>
      <CardBody>
        <p className="text-sm text-gray-500 mb-4">Define los conceptos y su precio base. Al generar un cobro extra se eligen de aquí (precio × cantidad).</p>
        <div className="space-y-2 mb-4">
          {concepts.map((c) => (
            <ConceptRow key={c.id} concept={c}
              onSave={async (name, price) => { try { await upsertChargeConcept({ id: c.id, name, unit_price: price, sort_order: c.sort_order, is_active: c.is_active }); setInfo('Concepto actualizado.'); onChange(); } catch (e: any) { setError(e?.message); } }}
              onDelete={async () => { try { await deleteChargeConcept(c.id); onChange(); } catch (e: any) { setError(e?.message); } }} />
          ))}
        </div>
        <div className="flex items-end gap-2 border-t border-gray-100 dark:border-ink-border pt-4">
          <Field label="Nuevo concepto" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Ej. Visita técnica" className="flex-1" />
          <Field label="Precio" type="number" value={newPrice} onChange={(e) => setNewPrice(Number(e.target.value))} className="w-36" />
          <Button onClick={add} leftIcon={<Plus className="w-4 h-4" />}>Agregar</Button>
        </div>
      </CardBody>
    </Card>
  );
}

function ConceptRow({ concept, onSave, onDelete }: {
  concept: ChargeConcept; onSave: (name: string, price: number) => void; onDelete: () => void;
}) {
  const [name, setName] = useState(concept.name);
  const [price, setPrice] = useState(String(concept.unit_price));
  const dirty = name !== concept.name || Number(price) !== concept.unit_price;
  return (
    <div className="flex items-center gap-2 py-2 border-b border-gray-100 dark:border-ink-border last:border-0">
      <input value={name} onChange={(e) => setName(e.target.value)}
        className="flex-1 px-2 py-1.5 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700" />
      <input type="number" value={price} onChange={(e) => setPrice(e.target.value)}
        className="w-32 px-2 py-1.5 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 font-mono" />
      {dirty && <Button size="xs" onClick={() => onSave(name.trim(), Number(price))} leftIcon={<Save className="w-3.5 h-3.5" />}>Guardar</Button>}
      <button onClick={onDelete} className="p-1.5 text-gray-400 hover:text-red-600 rounded" title="Eliminar"><Trash2 className="w-4 h-4" /></button>
    </div>
  );
}
