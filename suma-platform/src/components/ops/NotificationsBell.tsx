// ============================================================
// SUMA — Campana de notificaciones de la consola
// Muestra PQRS nuevos, pagos y tareas. Badge con el conteo de no leídas.
// ============================================================
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, LifeBuoy, CreditCard, ListChecks, Info } from 'lucide-react';
import {
  fetchNotifications, markNotificationRead, markAllNotificationsRead,
  type OpsNotification,
} from '@/services/ops';

const ICON: Record<string, React.ReactNode> = {
  pqrs: <LifeBuoy className="w-4 h-4 text-suma-600" />,
  pago: <CreditCard className="w-4 h-4 text-emerald-600" />,
  tarea: <ListChecks className="w-4 h-4 text-amber-600" />,
  info: <Info className="w-4 h-4 text-gray-400" />,
};

export function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<OpsNotification[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const load = async () => { try { setItems(await fetchNotifications()); } catch { /* ignore */ } };
  useEffect(() => {
    load();
    const t = setInterval(load, 60000); // refresca cada minuto
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const unread = items.filter((n) => !n.read).length;

  const openItem = async (n: OpsNotification) => {
    if (!n.read) { await markNotificationRead(n.id); }
    setOpen(false);
    await load();
    if (n.link) navigate(n.link);
  };

  const readAll = async () => { await markAllNotificationsRead(); await load(); };

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} title="Notificaciones"
        className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-gray-800 dark:hover:text-white transition-colors relative">
        <Bell className="w-4 h-4" />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-ink-800 border border-gray-200 dark:border-ink-border rounded-xl shadow-pop z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 dark:border-ink-border flex items-center justify-between">
            <p className="text-sm font-semibold text-gray-900 dark:text-white">Notificaciones</p>
            {unread > 0 && <button onClick={readAll} className="text-xs text-suma-600 hover:underline">Marcar todas leídas</button>}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {items.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-gray-500">Sin notificaciones.</div>
            ) : items.map((n) => (
              <button key={n.id} onClick={() => openItem(n)}
                className={`w-full text-left px-4 py-3 flex gap-3 border-b border-gray-50 dark:border-ink-border/50 hover:bg-gray-50 dark:hover:bg-white/5 ${!n.read ? 'bg-suma-50/40 dark:bg-suma-950/30' : ''}`}>
                <span className="mt-0.5">{ICON[n.kind] ?? ICON.info}</span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-gray-900 dark:text-white truncate">{n.title}</span>
                  {n.body && <span className="block text-xs text-gray-500 truncate">{n.body}</span>}
                  <span className="block text-[11px] text-gray-400 mt-0.5">{new Date(n.created_at).toLocaleString('es-CO')}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
