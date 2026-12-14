# SUMA — Pendientes y hoja de ruta

Lista viva de ajustes, bugs y mejoras detectados en las pruebas. Se trabaja por
**tandas pequeñas** (PRs cortos que el usuario revisa y mergea), de lo más
crítico a lo más elaborado. Marcar `[x]` al completar.

---

## 🔴 TANDA 1 — Bugs que rompen (rápidos, alto impacto)

- [ ] **Ventas falla al guardar** con `invalid input syntax for type uuid: ""`.
  Causa: `VentasModule` usa `state.company?.id` directo (cae a `''`); debe usar
  `useActiveCompanyId()` como los demás módulos. (`src/pages/portal/modules/VentasModule.tsx`)
- [ ] **Tema claro borra texto/iconos.** Clases `text-white` / `dark:text-...`
  sin color base claro. Barrido de componentes y fix de contraste.
- [ ] **Campana 🔔 no hace nada** y **menú de usuario no despliega** (solo muestra
  nombre y cargo). Implementar o retirar hasta tener contenido. (`src/components/layout/index.tsx`)
- [ ] **Tareas: no aparece nadie para asignar.** El selector "Responsable" lee de
  `company_users` (usuarios con login), no de `employees` (colaboradores de RRHH).
  Decidido: poder asignar a empleados de RRHH. (`TareasModule.tsx` + `tareas.ts`)

## 🎨 TANDA 1b — Rediseño de la página pública (landing)

- [ ] Colores actuales no gustan: se quiere algo **más profesional, minimalista**.
- [ ] Las letras se ven "estiradas hacia los lados" (revisar `letter-spacing` /
  fuente display con `tracking` ancho; probablemente la tipografía heading).
- [ ] Revisar paleta, tipografía y espaciados de la landing (Home + layout público).

## 🟠 TANDA 2 — Consola SUMA (superadmin)

- [ ] **Eliminar empresa** (no existe función ni botón).
- [ ] **Editar usuario**: resetear contraseña, bloquear/activar, cambiar rol
  (hoy solo se puede crear). Útil ante renuncias, bloqueos, olvido de clave.
- [ ] **Resumen 360 → botones que abren listas** (no solo números): módulos
  activos, usuarios, solicitudes RRHH, cobros. Ver detalle como lista, no resumen.
- [ ] **Último cobro → historial de cobros** con fechas de suscripción.
- [ ] **Módulos duplicados**: la lista muestra entradas repetidas/solapadas
  (Costos x2, Nómina x3, RRHH x3…). Causa: catálogo BD (7 ids) vs `MODULES_CONFIG`
  del front (5 ids, `name`≠`fullName`). Alinear catálogos.
- [ ] **Separar `/ops` del portal de empresa** (arquitectura). Hoy el enlace a la
  consola está dentro del menú de la app; debe ser un acceso aparte solo del
  superadmin. (El usuario lo pidió: "¿no es mejor dejar el enlace de ops aparte?")
- [ ] **Cobros debe salir también en la consola para el admin** con botones:
  ejecutar pago, modificar método de pago, cancelar suscripción.
- [ ] Botones de solicitudes pendientes, recaudación, quién ha pagado, pagos
  pendientes. (No se pudo crear una solicitud aún para probarlo.)

## 🟡 TANDA 3 — RRHH: "Novedades" (reemplaza "Incapacidades")

- [ ] Renombrar **"Incapacidades" → "Novedades"**; botón **"Subir novedad"**.
- [ ] Ampliar tipos según **ley colombiana vigente** (investigar y parametrizar):
  incapacidad enfermedad general, incapacidad laboral (ARL), licencia de
  maternidad, licencia de paternidad, licencia de luto, licencia no remunerada,
  licencia remunerada, calamidad doméstica, etc.
- [ ] **Cálculo automático de días** entre fecha inicio y fecha fin.
- [ ] **Días legales por tipo** (ej. paternidad ≈ 14 días, maternidad ≈ 18 semanas):
  autocompletar/validar según la ley. **Dejar editable por el superadmin** (parámetros).
- [ ] **Subir PDF de soporte** (certificados). Falta campo de archivo en el schema
  y storage.

## 🟢 TANDA 4 — Nómina, Empleados, Cobros, Ventas (mejoras)

- [ ] **Código de empleado automático**: EMP-001, EMP-002… autogenerado (hoy es
  campo manual).
- [ ] **Filtros por día / mes** en estados de trabajo (fichaje de Productividad).
- [ ] **Explicar "liquidar nómina"** en la UI (qué hace el botón).
- [ ] **Ventas por código** (no por nombre; alinear con Costos e Inventario) y
  **subir ventas por foto** (para quien tenga otro sistema de ventas).
- [ ] Quitar/ajustar placeholder "Pokewax" en Ventas (es solo placeholder, pero
  confunde).
- [ ] **Correo Resend**: configurar `RESEND_API_KEY` en Netlify (lo hace el
  usuario). Verificar dominio al comprar dominio propio. Mejorar el mensaje de
  error para mostrar la causa real de Resend.

## 🧪 TANDA 5 — Probar módulos con distintos perfiles

- [ ] Ver Inventario, Costos, Ventas y demás **como admin de Melté** y como
  **visualizador/empleado**, no solo como superadmin, para validar permisos y UX.
- [ ] Opción: "ver como…" en la consola, o crear usuario admin de prueba de Melté.

---

## 📌 BACKLOG a futuro (no ahora — anotado para no olvidar)

Objetivo general: hacer **más visible y fácil** la administración de empresas
(remates, restaurantes, pinturerías, tiendas de ropa, etc.).

### Branding y contenido legal (transparencia)
- [ ] Páginas legales completas: **política de cookies, política de tratamiento de
  datos (habeas data / Ley 1581), términos y condiciones, política de contratos**.
- [ ] Sello/alineación con **ISO, normas y calidad** donde aplique.
- [ ] Contáctanos y servicio al cliente bien presentados.

### Blog + SEO
- [ ] **Blog** enlazado a la web (página unida) para SEO y para que las IA puedan
  citar contenido de SUMA. Temas: cómo se hace un proceso de nómina, qué se tiene
  en cuenta en una incapacidad, cuántos días de licencia hay, etc.

### Capacitación
- [ ] Sección de **capacitación** con videos explicando cada módulo.

### Bot de soporte
- [ ] **Chatbot** con conocimiento de toda la plataforma; que responda dudas y
  **escale a soporte humano** cuando no identifique el error o la pregunta.

### Moodia — IA para tareas
- [ ] Integrar el servicio de IA **Moodia** para las tareas (según lo explicado
  antes). Mantenerlo en el radar.

---

## 🔵 Ajustes de la ronda de pruebas en Cloudflare (dic 2026)

### Hecho
- [x] Migración a **Cloudflare Pages** (builds ilimitados; functions en `functions/api/`).
- [x] **Superadmin entra directo a `/ops`** (consola) y NO ve el portal de empresa
  (PrivateRoute redirige superadmin → /ops; login y post-2FA llevan a /ops).
- [x] Botones del hero/CTA que se perdían en **tema oscuro** (texto blanco): fijados.
- [x] "¿Ya eres cliente?" ahora va a `/login` (antes a página equivocada).
- [x] **Nosotros**: nuevo texto (12 años de experiencia, propuesta de valor).
- [x] **Contacto**: correo a `alcarhumansresources@gmail.com`; el formulario envía
  por `send-email` (Resend) a esa bandeja.

### Pendiente
- [ ] **Recalcular precios de módulos**, en especial **RRHH y Productividad por
  persona** (precio por usuario/empleado activo, no plano). Definir tarifa por
  rango de usuarios (5-10, 10-15…) alineada con el tope del plan.
- [ ] El formulario de Contacto requiere `RESEND_API_KEY` en Cloudflare para
  enviar de verdad (pendiente del dominio).
- [ ] Code-splitting del bundle (warning de chunk > 500 kB) — optimización.

---

## 🟣 Ajustes consola (ronda 2 - dic 2026)

### Hecho
- [x] **Ciudad con autocompletar** (principales ciudades de Colombia + texto libre).
- [x] **Buscador de empresas** + orden alfabético en la consola.
- [x] **NIT editable** en Editar empresa (valida unicidad).
- [x] **Eliminar usuario** (papelera) junto a bloquear/resetear.
- [x] **Suscripción rediseñada**: sin "agregar tarjeta" (el cliente paga por
  Wompi). Suspender/reactivar, días de gracia (default 5) para suspensión
  automática, último/próximo pago estimado, generar cobro extra
  (independiente o sumado al mes), historial + exportar a Excel (CSV).

### Decisiones aplicadas (valores por defecto, ajustables)
- Tope de usuarios: si se baja por debajo de los existentes, NO borra usuarios;
  solo impide crear nuevos hasta estar por debajo.
- Días de gracia: 5 por defecto, configurable por empresa.
- Cobro extra: puede ser independiente o sumarse al cobro del mes.

### Pendiente de confirmar/активar
- [ ] Suspensión automática real: requiere el **cron** de Cloudflare activo
  (hoy el estado se cambia manual; la lógica de "billings_due/suspend" está
  lista para cuando se active el cron con Wompi en producción).
- [ ] Envío de la factura/cobro extra por correo: requiere RESEND_API_KEY.
- [ ] Ciudades: por ahora ~55 principales; ampliar a municipios si se requiere
  para dashboards.
- [ ] **Tema oscuro / más ameno para la consola** (pedido del usuario, tras el check).

---

## 🧾 Facturación / recibos del SaaS (pedido dic 2026)

Flujo que quiere el usuario:
- **Día 11 de cada mes**: se genera/envía la **cuenta de cobro** (lo que el
  cliente debe, con sus módulos contratados).
- El cliente paga hasta el **día 20** (por Wompi).
- **Al pagar** → se envía automáticamente la **factura/recibo DETALLADO** al
  cliente (estilo "factura de operador": módulos al detalle, valores, periodo,
  fechas), como comprobante del pago.

### Hecho (opción A — recibo de pago, sin DIAN)
- [x] **Recibo de pago detallado** estilo operador (ref: factura Tigo/Movistar):
  encabezado SUMA + datos de la empresa + tabla de conceptos (módulos y extras)
  + total + periodo + fecha de pago. En `src/services/modules/factura.ts`
  (invoiceHtml + printInvoice) y RPC `invoice_detail` (migración 032).
- [x] En Suscripción y cobros: por cada cobro, botón **Ver/imprimir recibo** (PDF)
  y **Enviar recibo por correo** (Resend, al admin de la empresa).
- [x] **Ciclo de facturación** configurable por empresa (migración 032):
  `cutoff_day` (corte, def 11), `invoice_lead_days` (emite factura N días antes
  del corte, def 8), `pay_offset_days` (pago N días tras el corte, def 3),
  `dias_gracia` (suspende N días tras el pago, def 5), `reconnect_fee` (recargo
  por reconexión). RPC `billing_cycle_for` calcula corte/emisión/pago/suspensión.
- [x] Decisión: es **recibo de pago**, NO factura electrónica DIAN (por ahora).

### Pendiente
- [ ] **Automatizar** el ciclo real con el cron (emitir factura 8 días antes,
  recordatorios hasta el pago, suspender a los 5 días, recargo por reconexión
  en la siguiente). La lógica/fechas ya están; falta el cron activo + Wompi prod.
- [ ] Enviar recibo automático al marcar 'pagado' (hoy es con botón; cuando el
  webhook de Wompi confirme el pago, dispararlo solo).
- [ ] **Factura electrónica DIAN** (legal): integrar proveedor (Alegra/Siigo/
  Factus). Proyecto aparte, a futuro.
- [ ] Carrito/tabla de tarifas para cobros extra (cuando se definan precios).

---

## 🟢 Consola completa (dic 2026) — HECHO

Menú lateral en /ops con: Empresas, Dashboard, Tarifas, PQRS, Mis tareas,
Calendario, Solicitudes, Seguridad + campana de notificaciones.

- [x] **Dashboard** tipo Power BI (KPIs, ingresos por mes, módulos más
  vendidos, estado de empresas, por cobrar, PQRS abiertos).
- [x] **Tarifas**: precios de módulos (volvió) + conceptos de cobro editables.
- [x] **PQRS** (tickets IT/Salesforce): abrir → en progreso → resuelto, hilo de
  comentarios, evidencia (bucket storage), al resolver envía respuesta al
  usuario por correo (Resend).
- [x] **Campana de notificaciones** (PQRS nuevos; badge no leídas).
- [x] **Mis tareas**: propias + PQRS por atender + solicitudes RRHH pendientes.
- [x] **Calendario**: reuniones con clientes + reenvío a mi correo (Resend).
- [x] **Seguridad** (volvió): 2FA, cambiar clave, respaldo de datos (export JSON).
- Migraciones 034 (PQRS/tareas/calendario/notificaciones) y 035 (dashboard).

### Pendiente / siguiente
- [ ] **Tareas automáticas**: generar sola la tarea "actualizar SMLV y
  parámetros de ley" al iniciar el año (y recordatorios de corte). Requiere cron.
- [ ] PQRS desde el **perfil de empresa** (que el admin cree tickets) — se hará
  cuando revisemos permisos por perfil.
- [ ] Correos reales: falta RESEND_API_KEY (dominio).
- [ ] Notificaciones por pagos/vencimientos: cablear cuando el cron esté activo.
- [ ] Dashboard: filtros avanzados (rango de fechas) y más gráficas si se desea.
