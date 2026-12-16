# Auditoría de la Consola del Superadmin — Calidad y Seguridad

Fecha: diciembre 2026. Alcance: consola `/ops` (primera entrega).

---

## Veredicto

La consola está **funcional y las 9 secciones operan**. Todos los botones del menú
llevan a rutas reales y cada acción invoca su servicio/RPC correcto. Se encontró
**1 hallazgo crítico de seguridad (ya corregido)** y varios puntos medios/menores,
listados abajo con su estado.

La **defensa de datos (RLS de Supabase) es sólida**: las tablas sensibles de la
consola (`ops_tasks`, `ops_events`, `ops_notifications`, `billings`, `subscriptions`,
`module_prices`, `charge_concepts`, `pqrs_*`) tienen Row Level Security con política
`is_superadmin()` o por empresa. Aunque la consola se mostrara a quien no debe, no
expondría datos de otras empresas.

---

## Hallazgos

### CRÍTICO — Guard de `/ops` no validaba rol  ✅ CORREGIDO (PR #79)
`OpsRoute` solo exigía sesión, no superadmin. Un cliente autenticado podía abrir
la consola escribiendo la URL. Corregido: `OpsRoute` y `OpsLayout` ahora exigen
superadmin y redirigen a `/portal` si no lo es. (La RLS ya evitaba fuga de datos;
esto cierra la exposición de la interfaz.)

### MEDIO — Endpoints sin verificación de superadmin  ⏳ PENDIENTE
- `charge-billing` y `save-payment-method`: validan sesión pero no que seas
  superadmin ni dueño de la empresa. Riesgo bajo hoy (Wompi exige fuente de pago),
  pero conviene endurecer antes de abrir el portal de clientes.
- `send-email`: sin autenticación (cualquiera que alcance la ruta puede enviar
  correos vía Resend). Recomendado: exigir token o secreto.
- Endpoints cron (`run-billing-cycle`, `run-autopay`, `send-billing-reminders`):
  protegidos **solo si `CRON_SECRET` está definido**. Acción: **definir siempre
  `CRON_SECRET`** en el entorno (va en la configuración del dominio).

### MEDIO — Escrituras directas que dependen solo de RLS  ✅ MITIGADO
`setBillingStatusAdmin`, `updateModulePrice`, PQRS, tareas, eventos y el backup
usan `supabase.from(...)` directo (no RPC). Es seguro **porque las tablas tienen
RLS `is_superadmin()`**. Mantener esa RLS es lo que los protege; no quitarla.

### MENOR — Calidad / UX
- `OpsConsole` muestra datos de ejemplo ("MELTÉ WAX") si falla la consulta a
  `applications`. En producción puede confundir. Recomendado: mostrar error en vez de mock.
- Errores silenciados en `ensureAutoTasks` y backups (`.catch(()=>...)`, `if(error) continue`).
  Dificulta diagnosticar fallos; aceptable para idempotencia pero conviene loguear.
- Mensajes de error que mencionan "¿Aplicaste la migración NNN?": útiles en
  desarrollo, conviene suavizarlos para el usuario final.
- Botón "Cómo importar" del calendario es informativo (no sincroniza): ya aclarado
  en su texto.

---

## Checklist de verificación funcional (por sección)

- [x] Menú A-Z, 9 entradas, todas con ruta real (sin 404).
- [x] Empresas: crear/editar/eliminar, módulos, usuarios, roles, estado, reset.
- [x] Suscripción: suspender/reactivar, cortesía, cobro extra con periodo, simular pago, marcar/desmarcar pago, recibo.
- [x] Tarifas: precios, conceptos, generar cobros (borrador), editar extras, aprobar/retractar con ventana, emisión 8am.
- [x] Dashboard: KPIs clicables, filtros empresa/fecha, drill-down, export Excel.
- [x] PQRS: crear, responder, resolver + correo, filtro Finalizadas, buscador.
- [x] Mis tareas: código TAR, filtros, "Ir", tareas automáticas.
- [x] RRHH: ver todas, checklist por proceso, notificación al cliente, finalización.
- [x] Calendario: Mes/Semana, colores, deadlines, agendar, exportar .ics.
- [x] Seguridad: 2FA, cambio de contraseña, backup Excel general y por empresa.
- [x] Solicitudes de alta: ver, convertir en empresa, cambiar estado.

---

## Acciones recomendadas antes de abrir el portal de clientes

1. **Definir `CRON_SECRET`** en el entorno (Cloudflare) y conectar el cron de las 8am.
2. **Endurecer `charge-billing`, `save-payment-method` y `send-email`** con verificación de identidad/pertenencia.
3. Confirmar en Supabase que la RLS sigue activa en todas las tablas (es el muro real).
4. Reemplazar el mock de `OpsConsole` por un mensaje de error limpio.
