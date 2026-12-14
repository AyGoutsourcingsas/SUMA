# Manual de la Consola SUMA (Superadmin)

Guía de uso de la consola de operaciones (`/ops`), reservada al superadmin.
Última actualización: diciembre 2026.

---

## Acceso

- Entra con tu cuenta de superadmin (`alcarhumansresources@gmail.com`). Al iniciar sesión, el superadmin va directo a la consola `/ops` (no ve el portal de empresa).
- La consola es **solo para ti**: ningún usuario cliente puede entrar (lo bloquea el guard de ruta y la seguridad de la base de datos).
- Tienes **2FA obligatorio**. Si pierdes el 2FA: entra a Supabase → Authentication → Users → tu usuario → borra el factor MFA; al siguiente login lo configuras de nuevo.

---

## Menú lateral (orden A-Z)

| Sección | Para qué sirve |
|---------|----------------|
| **Calendario** | Reuniones, eventos y vencimientos (tareas/PQRS/RRHH). Vistas Mes y Semana. |
| **Dashboard** | Visión del negocio: empresas, ingresos, módulos vendidos, estado de pagos. |
| **Empresas y usuarios** | El panel central: crear/editar empresas, módulos, usuarios, suscripción y cobros. |
| **Mis tareas** | Tus pendientes (manuales + automáticos). Cada tarea tiene código TAR-0001. |
| **PQRS / Soporte** | Tickets de soporte de las empresas. |
| **Seguridad** | 2FA, cambiar contraseña, respaldos en Excel. |
| **Solicitudes de alta** | Empresas nuevas que se registran desde la web pública. |
| **Solicitudes RRHH** | Solicitudes de RRHH de las empresas (entrevistas, afiliaciones) con su checklist. |
| **Tarifas y precios** | Precios de módulos, conceptos de cobro extra y **generación de cobros del mes**. |

---

## 1. Empresas y usuarios

**Crear empresa:** botón "Nueva empresa" → nombre, NIT, plan, topes de usuarios.
**Editar empresa:** lápiz → puedes corregir NIT, nombre, plan y topes.
**Eliminar empresa:** papelera (acción irreversible, pide confirmación).

**Módulos de la empresa:** "Activar todos" o encender/apagar módulos uno a uno. Lo que esté activo se cobra en la mensualidad.

**Usuarios:**
- "Crear usuario": correo, contraseña temporal y rol (admin / editor / consulta).
- Cambiar rol o bloquear/activar un usuario desde la fila.
- Llave: enviar reseteo de contraseña.
- Papelera: eliminar usuario.

**Suscripción y cobros** (botón en cada empresa):
- Estado de la suscripción, último y próximo pago, días de gracia.
- **Suspender / reactivar** la suscripción.
- **Cortesía**: marca empresas (ej. Melté, Alma Raíz) como exentas de cobro para pruebas.
- **Generar cobro extra**: elige concepto, cantidad y valor. Modo:
  - *Cobro independiente*: lo paga aparte.
  - *Sumar al periodo seleccionado*: eliges el mes; si ese cobro aún no existe, el cargo queda **en espera** y se suma cuando lo generes.
- **Simular pago** (solo cortesía): marca un cobro como pagado sin Wompi, para probar el flujo.
- **Marcar/Desmarcar pago** y ver/enviar recibo.

---

## 2. Tarifas y precios

**Precio por módulo:** define cuánto paga cada empresa por módulo. Se usa para los cobros y la página pública.

**Conceptos de cobro extra:** define servicios (afiliación, entrevista, etc.) con su precio base.

**Generar cobros del mes** (el corazón del cobro):
1. Elige el **mes** en el calendario.
2. Pulsa **"Cargar cobros del mes"**: prepara los cobros en **Borrador** (el cliente NO los ve) y muestra la tabla con el detalle por empresa.
3. Revisa cada cobro. Con el **lápiz** editas: puedes agregar/quitar **cargos extra** (los módulos van fijos, no se tocan).
4. **Aprobar**: tu visto bueno. Solo se habilita **desde 1 día antes de la fecha de envío** de cada empresa (antes muestra "Aprobar desde DD/MM").
5. El cobro se **emite automáticamente a las 8:00 a.m.** de su fecha de envío (lo hace el sistema). Si no lo aprobaste, se envía igual esa mañana.
6. Mientras no llegue esa hora, puedes **Retractar** (vuelve a Borrador).

**Estados de un cobro:** Borrador (solo tú) → Aprobado (tu visto bueno) → Emitido (lo ve el cliente).

> Las empresas de **cortesía** se omiten en la generación.

---

## 3. Dashboard

- **KPIs clicables**: clic en Activas/Suspendidas/Canceladas filtra la tabla de empresas.
- **Filtros tipo Power BI**: por empresa y por rango de meses.
- **Drill-down**: clic en un mes → empresas que pagaron; clic en un módulo → empresas que lo tienen.
- **Exportar Excel** del estado de empresas.

---

## 4. PQRS / Soporte

- Tickets con código PQR-0001. Filtros: Activos, Resueltos, **Finalizadas** (archivo), Todos + buscador.
- Abre un ticket para ver el hilo, responder y cambiar el estado.
- Al **Resolver**, puedes enviar la respuesta al cliente por correo.
- Los tickets cerrados pasan al filtro **Finalizadas** a los 5 días.

---

## 5. Mis tareas

- Tareas con código **TAR-0001**, buscables. Filtros Activas / Finalizadas.
- Tareas automáticas: generar cobro por empresa, aprobar cobro (según el ciclo de cada una).
- Botón **"Ir"** lleva al lugar de la acción (ej. Tarifas).
- No se pueden eliminar (son información importante); se completan o reabren.

---

## 6. Solicitudes RRHH

- Ves TODAS las solicitudes de las empresas (código RH-0001), **sin entrar a su portal**.
- "Ver proceso": checklist del servicio (ej. Proceso de entrevista, 6 pasos). Tú marcas cada paso; al cerrarlo se notifica al cliente.
- Al completar todos los pasos, la solicitud queda **Finalizada** y, si era "a la siguiente factura", el cargo entra automático en el próximo cobro.

---

## 7. Calendario

- Vistas **Mes** y **Semana** (por horas). Colores por tipo: reunión, evento, tarea, PQRS, RRHH.
- Muestra los **vencimientos** de tareas, PQRS y solicitudes.
- "Agendar": crea un evento (con sala/link). Recordatorio 10 min antes.
- **Exportar .ics** para importar en Outlook/Gmail (importación manual; el botón "Cómo importar" explica los pasos).

---

## 8. Seguridad

- **2FA** (obligatorio) y cambio de contraseña.
- **Respaldo general** (Excel): empresas, suscripciones, cobros, módulos.
- **Respaldo por empresa** (Excel): eliges empresa y módulos; una hoja por módulo.

---

## 9. Solicitudes de alta

- Bandeja de empresas nuevas registradas desde la web pública.
- "Crear empresa desde esta solicitud" convierte la solicitud en empresa activa.
- Cambia el estado del proceso de alta.

---

## Flujo completo de cobro (resumen)

```
Generar cobros del mes (Borrador)
   → revisar / editar extras (lápiz)
   → [1 día antes del envío] Aprobar  +  llega tarea/recordatorio por empresa
   → 8:00 a.m. del día de envío: Emitido (lo ve el cliente)   [o auto-envío si no aprobaste]
```

## Notas operativas

- El **envío automático a las 8 a.m.** requiere el cron conectado (cron-job.org → `POST /api/run-billing-cycle` con `CRON_SECRET`). Mientras no esté, al abrir Tarifas se emiten los vencidos como respaldo.
- Los **cargos extra "a la siguiente factura"** que no tienen aún un cobro quedan **en espera** hasta que generes ese mes.
- Un cargo extra **no** se puede agregar a un cobro ya **emitido** (el sistema lo impide y te pide elegir otro periodo).
