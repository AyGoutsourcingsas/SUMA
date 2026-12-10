// ============================================================
// SUMA Platform — Copiar parametrización entre empresas
// Como World Office: copia CONFIGURACIÓN (no datos) de otra empresa
// a la empresa activa. Visible para admin/superadmin.
// ============================================================
import { useEffect, useState } from 'react';
import { Copy, RefreshCw } from 'lucide-react';
import { Card, CardHeader, CardBody, Button, Alert, SelectField } from '@/components/ui';
import { listCompanies } from '@/services/auth';
import { copyCompanyConfig, PART_LABELS, type ConfigPart, type CopyResult } from '@/services/parametrizacion';
import type { Company } from '@/types/domain';

export default function CopyConfigPanel({ destCompanyId }: { destCompanyId: string }) {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [originId, setOriginId] = useState('');
  const [parts, setParts] = useState<Record<ConfigPart, boolean>>({
    unidades: true, grupos: true, parametros: true, sedes: true,
  });
  const [replace, setReplace] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CopyResult | null>(null);

  useEffect(() => {
    listCompanies().then((cs) => setCompanies(cs.filter((c) => c.id !== destCompanyId)));
  }, [destCompanyId]);

  const run = async () => {
    setError(null); setResult(null);
    if (!originId) { setError('Elige la empresa de origen.'); return; }
    const selected = (Object.keys(parts) as ConfigPart[]).filter((p) => parts[p]);
    if (selected.length === 0) { setError('Selecciona al menos una parte a copiar.'); return; }
    setLoading(true);
    try {
      setResult(await copyCompanyConfig(originId, destCompanyId, selected, replace));
    } catch (e: any) {
      setError(e?.message || 'No se pudo copiar la parametrización.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Copy className="w-5 h-5 text-suma-600" />
          <h2 className="font-semibold text-gray-900 dark:text-white">Copiar parametrización de otra empresa</h2>
        </div>
      </CardHeader>
      <CardBody>
        <div className="space-y-4">
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Copia la <strong>configuración</strong> (no los datos) de otra empresa a esta: unidades, grupos,
            parámetros y la estructura de sedes. No se copian insumos, recetas, ventas ni movimientos.
          </p>

          {error && <Alert type="error">{error}</Alert>}
          {result && (
            <Alert type="success">
              Copiado:{' '}
              {Object.entries(result).map(([part, r], i) => (
                <span key={part}>
                  {i > 0 ? ' · ' : ''}{PART_LABELS[part as ConfigPart] ?? part}: {r.creados} nuevos
                  {r.actualizados ? `, ${r.actualizados} actualizados` : ''}
                </span>
              ))}
              {Object.keys(result).length === 0 && 'nada nuevo (ya estaba todo).'}
            </Alert>
          )}

          {companies.length === 0 ? (
            <Alert type="info">
              No hay otras empresas disponibles como origen. (El superadmin puede copiar desde cualquier
              empresa; un administrador de empresa solo ve la suya.)
            </Alert>
          ) : (
            <SelectField label="Empresa de origen" value={originId} onChange={(e) => setOriginId(e.target.value)}>
              <option value="">— Selecciona —</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </SelectField>
          )}

          <div>
            <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">¿Qué copiar?</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(Object.keys(PART_LABELS) as ConfigPart[]).map((p) => (
                <label key={p} className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                  <input type="checkbox" checked={parts[p]} onChange={(e) => setParts((s) => ({ ...s, [p]: e.target.checked }))} />
                  {PART_LABELS[p]}
                </label>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
            Reemplazar lo que ya exista (por defecto solo agrega lo que falta)
          </label>

          <div className="flex justify-end">
            <Button onClick={run} loading={loading} leftIcon={<RefreshCw className="w-4 h-4" />}>Copiar configuración</Button>
          </div>
        </div>
      </CardBody>
    </Card>
  );
}
