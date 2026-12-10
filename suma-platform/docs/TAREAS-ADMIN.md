# SUMA — Tareas del administrador (tú)

Guía operativa de lo que TÚ (superadmin / dueño de SUMA) debes hacer para mantener la
plataforma funcionando y al día con la ley. Organizado por frecuencia.

---

## 🔑 Acceso y roles

- **Superadmin:** `alcarhumansresources@gmail.com` (está en la tabla `superadmins`). Ve y
  administra todas las empresas desde la **Consola SUMA** (menú → *Empresas y usuarios*).
- Para agregar otro superadmin: Supabase → SQL Editor →
  `insert into public.superadmins (email) values ('otro@correo.com') on conflict do nothing;`

---

## 📅 Diarias / cuando ocurra

- **Alta de clientes (híbrido):** cuando una empresa contrata/paga en la web, llega una
  **solicitud** a *Empresas y usuarios → /ops/solicitudes*. Revísala y pulsa
  **"Crear empresa desde esta solicitud"**: crea la empresa, siembra sus catálogos y activa
  los módulos contratados. (Los usuarios con login se crean aparte, ver abajo.)
- **Crear usuarios de una empresa:** por ahora, en Supabase → *Authentication → Users →
  Add user* (marca **Auto Confirm**). Luego asócialo a su empresa/rol en `company_users`.
  *(En el futuro esto se hará desde la app con una función serverless segura.)*
- **Aprobar solicitudes de RRHH** (vacaciones, certificados, afiliación a seguridad social)
  de cada empresa, si te corresponde tramitarlas.
- **Incapacidades:** el admin de cada empresa las aprueba; tú solo si operas su nómina.

## 📆 Mensuales

- **Generar los cobros del mes:** módulo **Cobros → Mensualidades → "Generar cobros del mes"**.
  Crea la mensualidad de cada empresa según sus módulos activos. Marca "Pagado" cuando paguen.
- **Afiliaciones a seguridad social (RRHH):** las que tramitaste en el mes, factúralas desde
  RRHH (fijas el costo y "Facturar") → se suman al cobro de esa empresa.
- **Liquidar nómina** (si operas la nómina de alguna empresa): módulo **Nómina y Productividad
  → Nómina → "Liquidar nómina"** del periodo. Revisa los recibos y envíalos.
- **Revisar módulos activos por empresa** en la consola (apagar los que no pagaron, etc.).

## 🗓️ Anuales (clave para la legalidad de la nómina)

> Estos valores cambian cada año por decreto. **Actualízalos en enero** en
> *Nómina y Productividad → Nómina → Parámetros del año* (y/o por empresa). Mientras no
> los actualices, el motor usa los del año anterior.

Parámetros a revisar/actualizar cada año:
- **SMLV** (salario mínimo mensual legal vigente).
- **Auxilio de transporte.**
- **UVT** (unidad de valor tributario).
- Verificar si cambian **porcentajes**: salud/pensión del trabajador, aportes del empleador,
  parafiscales (SENA/ICBF/caja), prestaciones (cesantías, intereses, prima, vacaciones),
  factores de horas extra/recargos, % de pago de incapacidad.
- **Topes** (FSP, base de cotización) si hay reforma.

También anual:
- **Prima** (junio y diciembre), **cesantías** (consignar antes del 14 de febrero),
  **intereses de cesantías** (antes del 31 de enero), **vacaciones** según cada empleado.
  El módulo provisiona estos valores; tú ejecutas el pago/consignación según el calendario legal.

---

## 🔌 Integraciones que tú conectas

- **Correos (Resend):** para que lleguen los correos de recuperación de contraseña y el
  envío de recibos de nómina. Se configura en Supabase → *Authentication → SMTP* (custom SMTP
  con Resend) y, para los recibos, en la función de envío cuando se habilite.
- **Pagos (Wompi):** llaves en las variables de entorno de Netlify (`VITE_WOMPI_PUBLIC_KEY`,
  y las privadas en la función). El checkout de la web crea la solicitud.

## ⚙️ Variables de entorno (Netlify)

- `VITE_SUPABASE_URL` = `https://muawnpbdpnyobifycmec.supabase.co` **(sin `/rest/v1/` al final)**
- `VITE_SUPABASE_ANON_KEY` = anon public key del proyecto
- `VITE_WOMPI_PUBLIC_KEY` = llave pública de Wompi
- Tras cambiar variables, **redesplegar** (Deploys → Trigger deploy → Clear cache and deploy).

## 🗃️ Migraciones de base de datos

Cuando mergees PRs que traen archivos nuevos en `supabase/migrations/`, aplícalos en
**orden numérico** en Supabase → SQL Editor. Hasta hoy: 001 → 024.

---

## 📌 Pendientes de producto (para el futuro)

- Crear usuarios con login **desde la app** (requiere función serverless con service_role).
- Alta de clientes **100% automática** (pago → empresa + usuarios sin intervención).
- Desbloqueo de usuarios por intentos fallidos (hoy lo maneja Supabase Auth; el 2FA ya protege).
- Envío automático de recibos de nómina por correo (depende de Resend conectado).
