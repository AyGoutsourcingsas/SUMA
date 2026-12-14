// ============================================================
// SUMA — Tarifas y precios (consola)
// Edita los precios de los módulos (lo que paga cada empresa por módulo) y
// los conceptos de cobro extra (afiliaciones, contratos…). Solo superadmin.
// ============================================================
import { useEffect, useState } from 'react';
import { Tag, Plus, Trash2, Save, RefreshCw, Receipt, Pencil } from 'lucide-react';
import { Card, CardHeader, CardBody, Button, Alert, Spinner, Field, Badge, Modal } from '@/components/ui';
import {
  fetchModulePrices, updateModulePrice,
  fetchAllChargeConcepts, upsertChargeConcept, deleteChargeConcept, generateBillings,
  fetchBillingPreview, approveBilling, autoEmitDueBillings,
  upsertBillingItem, deleteBillingItem,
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
  const [rows, setRows] = useState<BillingPreviewRow[]>([]);
  const [loadedPeriod, setLoadedPeriod] = useState('');

  // Al montar: respaldo de auto-emisión (por si pasó la fecha y no hubo clic).
  useEffect(() => { autoEmitDueBillings().catch(() => 0); }, []);

  const loadPreview = async (p: string) => {
    const data = await fetchBillingPreview(p);
    setRows(data); setLoadedPeriod(p);
    return data;
  };

  // Un solo botón: si no hay cobros del mes, los prepara; si ya existen, los
  // muestra. Así no hay dos botones confusos (preparar vs ver).
  const loadOrGenerate = async () => {
    if (!/^\d{4}-\d{2}$/.test(period)) { setError('Elige un mes válido.'); return; }
    setBusy(true); setError(null); setInfo(null);
    try {
      let data = await loadPreview(period);
      if (data.length === 0) {
        const res = await generateBillings(period);
        data = await loadPreview(period);
        setInfo(`Cobros de ${res.periodo} preparados: ${res.creados} creados, ${res.omitidos} omitidos (ya existían o cortesía).`);
      } else {
        setInfo(`Mostrando ${data.length} cobros de ${period}.`);
      }
    } catch (e: any) {
      setError('No se pudieron cargar/generar los cobros. ¿Aplicaste las migraciones 041 y 042? Detalle: ' + (e?.message || e));
    } finally { setBusy(false); }
  };

  const [editing, setEditing] = useState<BillingPreviewRow | null>(null);

  const approve = async (r: BillingPreviewRow, value: boolean) => {
    try {
      await approveBilling(r.billing_id, value);
      setInfo(value
        ? `Cobro de ${r.company_name} APROBADO. Se enviará automáticamente a las 8am de su fecha de envío.`
        : `Aprobación retirada: ${r.company_name} vuelve a borrador.`);
      await loadPreview(loadedPeriod);
    } catch (e: any) { setError(e?.message); }
  };

  const estado = (r: BillingPreviewRow) =>
    r.emitted ? { label: 'Emitido', variant: 'green' as const }
    : r.approved ? { label: 'Aprobado', variant: 'blue' as const }
    : { label: 'Borrador', variant: 'yellow' as const };

  // Solo se puede aprobar desde 1 día antes de la fecha de envío (send_date).
  // Antes de eso, el botón queda bloqueado para no aprobar por error algo lejano.
  const approvalInfo = (r: BillingPreviewRow): { can: boolean; from: string | null } => {
    if (!r.send_date) return { can: true, from: null };
    const from = new Date(r.send_date); from.setDate(from.getDate() - 1); from.setHours(0, 0, 0, 0);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return { can: today.getTime() >= from.getTime(), from: from.toLocaleDateString('es-CO') };
  };

  return (
    <Card className="mb-6">
      <CardHeader>
        <div className="flex items-center gap-2"><Receipt className="w-5 h-5 text-suma-600" /><h3 className="font-semibold text-gray-900 dark:text-white">Generar cobros del mes</h3></div>
      </CardHeader>
      <CardBody>
        <p className="text-sm text-gray-500 mb-4">
          Prepara las cuentas de cobro del periodo en <strong>borrador</strong> (el cliente NO las ve). Puedes <strong>editar</strong>
          cada una y luego <strong>aprobarla</strong>. El envío al cliente ocurre <strong>a las 8:00 a.m. de su fecha de envío</strong>
          (lo hace el sistema). Si no apruebas, igual se envía esa mañana. Mientras no llegue esa hora, puedes retractar. Las de <strong>cortesía</strong> se omiten.
        </p>
        <div className="flex items-end gap-2 flex-wrap mb-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Mes a cobrar</label>
            <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)}
              className="px-3 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700" />
          </div>
          <Button onClick={loadOrGenerate} loading={busy} leftIcon={<Receipt className="w-4 h-4" />}>Cargar cobros del mes</Button>
        </div>

        {loadedPeriod && (
          <>
            <p className="text-sm font-semibold text-gray-900 dark:text-white mb-2">Cobros de {loadedPeriod}</p>
            {rows.length === 0 ? (
              <p className="text-sm text-gray-500 py-4 border-t border-gray-100 dark:border-ink-border">
                No hay cobros para {loadedPeriod}.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="suma-table">
                  <thead><tr><th>Empresa</th><th>Detalle</th><th>Total</th><th>Envío</th><th>Estado</th><th>Acción</th></tr></thead>
                  <tbody>
                    {rows.map((r) => {
                      const st = estado(r);
                      return (
                        <tr key={r.billing_id}>
                          <td className="font-semibold text-gray-900 dark:text-white">{r.company_name}</td>
                          <td className="text-xs text-gray-500">
                            {r.items.length === 0 ? '—' : r.items.map((it) => (
                              <span key={it.id} className="block">{it.desc}: {formatCOP(it.amount)}{it.kind === 'extra' ? ' (extra)' : ''}</span>
                            ))}
                          </td>
                          <td className="font-mono text-sm">{formatCOP(r.total)}</td>
                          <td className="text-xs text-gray-500">{r.send_date ? `${r.send_date} 8am` : '—'}</td>
                          <td><Badge variant={st.variant}>{st.label}</Badge></td>
                          <td>
                            <div className="flex items-center gap-1.5">
                              {!r.emitted && (
                                <button onClick={() => setEditing(r)} className="p-1.5 text-gray-400 hover:text-suma-600 rounded" title="Editar cobro"><Pencil className="w-4 h-4" /></button>
                              )}
                              {!r.emitted && !r.approved && (() => {
                                const a = approvalInfo(r);
                                return a.can
                                  ? <Button size="xs" onClick={() => approve(r, true)}>Aprobar</Button>
                                  : <span className="text-[11px] text-gray-400" title={`Podrás aprobar desde el ${a.from}`}>Aprobar desde {a.from}</span>;
                              })()}
                              {!r.emitted && r.approved && <Button size="xs" variant="ghost" onClick={() => approve(r, false)}>Retractar</Button>}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-xs text-gray-400 mt-2">
              <strong>Borrador:</strong> solo tú lo ves. <strong>Aprobado:</strong> tu visto bueno; se envía a las 8am de su fecha.
              <strong> Emitido:</strong> ya visible para el cliente. Editar solo está disponible antes de emitir.
            </p>
          </>
        )}
      </CardBody>

      {editing && (
        <EditBillingModal row={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => { setEditing(null); await loadPreview(loadedPeriod); }}
          setError={setError} />
      )}
    </Card>
  );
}

// Editor de líneas de un cobro (en Tarifas, sin salir). Agrega/edita/borra
// conceptos y recalcula el total. Solo sobre cobros no emitidos.
function EditBillingModal({ row, onClose, onSaved, setError }: {
  row: BillingPreviewRow; onClose: () => void; onSaved: () => void; setError: (s: string | null) => void;
}) {
  const [items, setItems] = useState(row.items);
  const [newDesc, setNewDesc] = useState('');
  const [newAmount, setNewAmount] = useState(0);
  const [saving, setSaving] = useState(false);

  const addItem = async () => {
    if (!newDesc.trim()) { setError('Escribe la descripción del concepto.'); return; }
    setSaving(true); setError(null);
    try {
      await upsertBillingItem({ billingId: row.billing_id, desc: newDesc.trim(), qty: 1, unitPrice: newAmount });
      setNewDesc(''); setNewAmount(0);
      // Recarga local: volvemos a pedir la previsualización del periodo via onSaved al cerrar;
      // aquí actualizamos optimista agregando la línea.
      setItems((prev) => [...prev, { id: 'tmp-' + Date.now(), desc: newDesc.trim(), kind: 'extra', amount: newAmount }]);
    } catch (e: any) { setError(e?.message); } finally { setSaving(false); }
  };

  const removeItem = async (id: string) => {
    if (id.startsWith('tmp-')) { setItems((p) => p.filter((x) => x.id !== id)); return; }
    setSaving(true); setError(null);
    try { await deleteBillingItem(id); setItems((p) => p.filter((x) => x.id !== id)); }
    catch (e: any) { setError(e?.message); } finally { setSaving(false); }
  };

  const total = items.reduce((s, it) => s + (it.amount || 0), 0);

  return (
    <Modal isOpen onClose={onClose} title={`Editar cobro · ${row.company_name}`} size="lg">
      <div className="p-6 space-y-4">
        <p className="text-sm text-gray-500">
          Las líneas de <strong>módulo</strong> van fijas (son la mensualidad contratada). Aquí puedes <strong>agregar</strong> o
          <strong> quitar</strong> cargos <strong>extra</strong> (recargos, descuentos, servicios). El total se recalcula solo.
        </p>
        <div className="divide-y divide-gray-100 dark:divide-ink-border">
          {items.length === 0 ? <p className="text-sm text-gray-500 py-2">Sin líneas.</p> : items.map((it) => (
            <div key={it.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="text-gray-800 dark:text-gray-200">{it.desc} {it.kind === 'extra' ? <span className="text-xs text-gray-400">(extra)</span> : <span className="text-xs text-gray-400">(módulo)</span>}</span>
              <div className="flex items-center gap-2">
                <span className="font-mono">{formatCOP(it.amount)}</span>
                {it.kind === 'extra' && (
                  <button onClick={() => removeItem(it.id)} className="p-1 text-gray-400 hover:text-red-600 rounded"><Trash2 className="w-4 h-4" /></button>
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="flex items-end gap-2 border-t border-gray-100 dark:border-ink-border pt-4">
          <Field label="Nuevo concepto" value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Ej. Ajuste / descuento" className="flex-1" />
          <Field label="Valor (COP)" type="number" value={newAmount} onChange={(e) => setNewAmount(Number(e.target.value))} className="w-36" />
          <Button onClick={addItem} loading={saving} leftIcon={<Plus className="w-4 h-4" />}>Agregar</Button>
        </div>
        <div className="flex justify-between items-center bg-gray-50 dark:bg-ink-700 rounded-lg px-4 py-2">
          <span className="text-sm text-gray-500">Total</span>
          <span className="font-bold text-suma-700 dark:text-suma-300">{formatCOP(total)}</span>
        </div>
        <div className="flex justify-end"><Button onClick={onSaved}>Listo</Button></div>
      </div>
    </Modal>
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
