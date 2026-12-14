// ============================================================
// SUMA — Archivo de "Finalizadas" tras N días (migración 039)
// ------------------------------------------------------------
// Un ítem cerrado (PQRS resuelto/cerrado, tarea hecha, solicitud finalizada,
// alta activa/rechazada) permanece en la bandeja ACTIVA unos días y luego
// pasa al filtro "Finalizadas" (archivo), donde se puede buscar y revisar.
// Se calcula por fecha de cierre (closed_at / resolved_at), sin cron.
// ============================================================

/** Días tras el cierre antes de archivar. Debe coincidir con archive_after_days() en BD. */
export const ARCHIVE_AFTER_DAYS = 5;

/** ¿El ítem ya debe estar archivado? (cerrado hace >= ARCHIVE_AFTER_DAYS días). */
export function isArchived(closedAt: string | null | undefined): boolean {
  if (!closedAt) return false;
  const closed = new Date(closedAt).getTime();
  if (Number.isNaN(closed)) return false;
  const ms = ARCHIVE_AFTER_DAYS * 24 * 60 * 60 * 1000;
  return Date.now() - closed >= ms;
}

/** Días que faltan para que un ítem cerrado se archive (0 si ya está archivado o abierto). */
export function daysUntilArchive(closedAt: string | null | undefined): number {
  if (!closedAt) return 0;
  const closed = new Date(closedAt).getTime();
  if (Number.isNaN(closed)) return 0;
  const ms = ARCHIVE_AFTER_DAYS * 24 * 60 * 60 * 1000;
  const remaining = Math.ceil((closed + ms - Date.now()) / (24 * 60 * 60 * 1000));
  return Math.max(0, remaining);
}

/** Vista actual de una bandeja: activas (sin archivar) o finalizadas (archivo). */
export type ArchiveView = 'activas' | 'finalizadas';
