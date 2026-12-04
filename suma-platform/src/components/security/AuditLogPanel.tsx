// ============================================================
// SUMA Platform — Panel de Bitácora / Historial de cambios
// Muestra la auditoría (audit_log) con filtros y descarga a Excel.
// Reutilizable: sin props = toda la empresa; con recordId = un registro.
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import { History, Download, RefreshCw, Filter } from 'lucide-react';
import { Card, CardHeader, CardBody, Button, Badge, Alert, Spinner } from '@/components/ui';
import { downloadAsExcel } from '@/lib/excelExport';
import {
  fetchAuditLog, describeChange, TABLE_LABELS, ACTION_LABELS,
  type AuditEntry,
} from '@/services/audit';

export default function AuditLogPanel({
  recordId,
  table,
  title = 'Historial de cambios',
}: {
  recordId?: string;
  table?: string;
  title?: string;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [filterTable, setFilterTable] = useState(table ?? '');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setEntries(await fetchAuditLog({ recordId, table: filterTable || undefined, limit: 200 }));
    } catch (e: any) {
      setError(e?.message || 'No se pudo cargar la bitácora. Verifica que aplicaste la migración 016 en Supabase.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [filterTable, recordId]);

  const tablesInData = useMemo(() => {
    const set = new Set(entries.map((e) => e.table_name));
    return Array.from(set).sort();
  }, [entries]);

  const download = () => {
    downloadAsExcel(
      entries.map((e) => ({
        Fecha: new Date(e.created_at).toLocaleString('es-CO'),
        Usuario: e.actor_email ?? '—',
        Tabla: TABLE_LABELS[e.table_name] ?? e.table_name,
        Acción: ACTION_LABELS[e.action] ?? e.action,
        Detalle: describeChange(e),
      })),
      'bitacora_cambios', 'Bitácora',
    );
  };

  const actionBadge = (a: AuditEntry['action']) =>
    a === 'INSERT' ? 'green' : a === 'DELETE' ? 'red' : 'blue';

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-suma-600" />
            <h2 className="font-semibold text-gray-900 dark:text-white">{title}</h2>
            <Badge variant="gray">{entries.length}</Badge>
          </div>
          <div className="flex items-center gap-2">
            {!recordId && (
              <div className="flex items-center gap-1">
                <Filter className="w-4 h-4 text-gray-400" />
                <select
                  value={filterTable}
                  onChange={(e) => setFilterTable(e.target.value)}
                  className="px-2 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 text-xs bg-white dark:bg-gray-900"
                >
                  <option value="">Todo</option>
                  {Object.entries(TABLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
            )}
            <Button variant="ghost" size="sm" onClick={load} leftIcon={<RefreshCw className="w-4 h-4" />}>Actualizar</Button>
            <Button variant="secondary" size="sm" onClick={download} disabled={entries.length === 0} leftIcon={<Download className="w-4 h-4" />}>Excel</Button>
          </div>
        </div>
      </CardHeader>
      <CardBody>
        {loading ? (
          <div className="flex justify-center py-8"><Spinner /></div>
        ) : error ? (
          <Alert type="error">{error}</Alert>
        ) : entries.length === 0 ? (
          <p className="text-sm text-gray-500 py-6 text-center">Aún no hay cambios registrados en la bitácora.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="suma-table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Usuario</th>
                  {!recordId && !table && <th>Módulo</th>}
                  <th>Acción</th>
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id}>
                    <td className="text-xs text-gray-500 whitespace-nowrap">
                      {new Date(e.created_at).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' })}
                    </td>
                    <td className="text-sm">{e.actor_email ?? <span className="text-gray-400">sistema</span>}</td>
                    {!recordId && !table && (
                      <td className="text-sm">{TABLE_LABELS[e.table_name] ?? e.table_name}</td>
                    )}
                    <td><Badge variant={actionBadge(e.action)}>{ACTION_LABELS[e.action] ?? e.action}</Badge></td>
                    <td className="text-sm text-gray-600 dark:text-gray-400">{describeChange(e)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {tablesInData.length > 0 && !recordId && !table && filterTable === '' && (
              <p className="text-xs text-gray-400 mt-2">Mostrando los últimos {entries.length} cambios de la empresa.</p>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}
