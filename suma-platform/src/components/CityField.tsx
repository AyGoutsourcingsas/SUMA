// ============================================================
// SUMA — Campo de Ciudad con autocompletar (Colombia)
// Muestra sugerencias de las principales ciudades al escribir, pero permite
// escribir una ciudad libre si no está en la lista. Así guardamos los nombres
// de forma consistente (ej. "Bogotá") para futuros reportes/dashboards.
// ============================================================
import { useMemo, useRef, useState } from 'react';
import { CIUDADES_COLOMBIA } from '@/config/ciudades';

export function CityField({
  value, onChange, label = 'Ciudad', required = false,
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  required?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const matches = useMemo(() => {
    const q = (value || '').trim().toLowerCase();
    if (!q) return CIUDADES_COLOMBIA.slice(0, 8);
    return CIUDADES_COLOMBIA.filter((c) => c.toLowerCase().includes(q)).slice(0, 8);
  }, [value]);

  // Cerrar al hacer clic fuera.
  const onBlur = () => setTimeout(() => setOpen(false), 120);

  return (
    <div className="relative" ref={ref}>
      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
        {label}{required && <span className="text-red-500 ml-1">*</span>}
      </label>
      <input
        value={value}
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={onBlur}
        placeholder="Escribe y elige (ej. Bogotá)"
        className="w-full px-3.5 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 focus:outline-none focus:border-suma-500 focus:ring-1 focus:ring-suma-500 transition-colors"
      />
      {open && matches.length > 0 && (
        <ul className="absolute z-50 mt-1 w-full max-h-52 overflow-y-auto bg-white dark:bg-ink-800 border border-gray-200 dark:border-ink-border rounded-lg shadow-pop">
          {matches.map((c) => (
            <li key={c}>
              <button type="button"
                onMouseDown={(e) => { e.preventDefault(); onChange(c); setOpen(false); }}
                className="w-full text-left px-3 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-suma-50 dark:hover:bg-suma-950">
                {c}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
