// ============================================================
// SUMA Platform — Costos e Inventario (unión VISUAL)
// Un solo ítem del menú con dos pestañas. Cada módulo conserva
// su propio código intacto (CostosModule / InventariosModule).
// ============================================================
import { useState } from 'react';
import { Calculator, Boxes } from 'lucide-react';
import CostosModule from './CostosModule';
import InventariosModule from './InventariosModule';

type Sub = 'costos' | 'inventario';

export default function CostosInventarioWorkspace() {
  const [sub, setSub] = useState<Sub>('costos');

  return (
    <div>
      {/* Selector de sub-módulo */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        <div className="inline-flex p-1 rounded-xl bg-gray-100 dark:bg-ink-700 gap-1">
          <button
            onClick={() => setSub('costos')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
              sub === 'costos'
                ? 'bg-white dark:bg-ink-800 text-suma-700 dark:text-suma-300 shadow-card'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
            }`}
          >
            <Calculator className="w-4 h-4" /> Costos
          </button>
          <button
            onClick={() => setSub('inventario')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
              sub === 'inventario'
                ? 'bg-white dark:bg-ink-800 text-suma-700 dark:text-suma-300 shadow-card'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
            }`}
          >
            <Boxes className="w-4 h-4" /> Inventario
          </button>
        </div>
      </div>

      {/* Contenido del sub-módulo elegido (cada uno trae su propio page-container) */}
      {sub === 'costos' ? <CostosModule /> : <InventariosModule />}
    </div>
  );
}
