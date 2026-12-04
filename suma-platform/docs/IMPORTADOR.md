# Importador de plantilla — robustez

Cómo funciona hoy el importador de la plantilla de Costos (`workbookImporter.ts`)
y qué decisiones de ingeniería hay detrás.

## Validación previa (dry-run) — "si algo falla grave, no entra nada"

Antes de escribir en la base, `validateWorkbook(wb)` revisa el archivo:

- **Errores bloqueantes** (abortan la importación, no se escribe nada):
  - El archivo no tiene ninguna hoja reconocible (Base Madre, Depreciación, Recetas N1/N2, Productos).
  - No hay ninguna fila de datos para importar.
- **Avisos** (no bloquean, pero se muestran para revisar):
  - Insumo sin grupo (queda en "(Sin grupo)").
  - Costo no numérico (entra en 0).
  - Línea de receta que no referencia a un insumo/receta conocido (entra como MANUAL).

El resultado (`MultiSheetSummary`) incluye `avisos[]` y `abortado`. El modal
muestra errores en rojo y avisos en ámbar; si `abortado`, no reporta éxito.

Este patrón (leer/validar separado de escribir) viene del importador de Kaizen.

## Límite conocido y mejora futura (atomicidad real)

SUMA habla con Supabase (PostgREST) **desde el navegador**, y PostgREST **no
permite transacciones multi-tabla desde el cliente**. Por eso la validación
previa cubre los fallos estructurales, pero si una fila concreta falla a mitad
de la escritura (p. ej. un choque de índice único inesperado), las filas
anteriores ya quedaron escritas.

**Mejora futura (cuando se justifique):** mover la importación a una función
**RPC en PostgreSQL** (`SECURITY DEFINER`) que reciba todo el libro como JSON y
lo inserte dentro de una sola transacción `BEGIN/COMMIT`. Eso da el verdadero
"todo o nada" a nivel de base de datos. Se deja documentado y no se implementa
ahora para no reescribir el importador que ya funciona.
