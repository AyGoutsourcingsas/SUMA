# Desplegar SUMA en Cloudflare Pages

Cloudflare Pages tiene **builds ilimitados gratis** (a diferencia de los 300
min/mes de Netlify). El proyecto ya está adaptado: las funciones de backend
viven en `functions/api/*` y responden en rutas `/api/<nombre>`. El frontend
ya apunta a esas rutas.

## 1. Conectar el repositorio

1. Entra a <https://dash.cloudflare.com> → **Workers & Pages** → **Create** →
   pestaña **Pages** → **Connect to Git**.
2. Autoriza GitHub y elige el repo **AyGoutsourcingsas/SUMA**.
3. Configura el build:
   - **Production branch:** `main`
   - **Framework preset:** `Vite` (o "None")
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
   - **Root directory (Advanced):** `suma-platform`
4. **Save and Deploy.**

## 2. Variables de entorno

En el proyecto de Pages → **Settings → Environment variables** (tanto en
*Production* como en *Preview*), agrega:

| Variable | Para qué |
|----------|----------|
| `VITE_SUPABASE_URL` | URL del proyecto Supabase (SIN `/rest/v1/`) |
| `VITE_SUPABASE_ANON_KEY` | Clave pública del frontend |
| `VITE_WOMPI_PUBLIC_KEY` | (frontend) checkout público |
| `SUPABASE_SERVICE_ROLE_KEY` | Functions (crear usuarios, cobros…) |
| `WOMPI_PUBLIC_KEY` | Functions Wompi (tokenizar) |
| `WOMPI_PRIVATE_KEY` | Functions Wompi (fuentes/transacciones) |
| `WOMPI_EVENTS_SECRET` | Verificar firma del webhook |
| `RESEND_API_KEY` | Envío de correos (cuando tengas dominio) |
| `RESEND_FROM_EMAIL` | (opcional) remitente verificado |
| `CRON_SECRET` | (opcional) proteger los endpoints de cron |

> Las `VITE_*` se inyectan en el build del frontend; las demás solo las leen
> las Functions en el servidor.

## 3. Webhook de Wompi

En el panel de Wompi, configura el webhook de eventos apuntando a:

```
https://<tu-sitio>.pages.dev/api/wompi-webhook
```

## 4. Cron (autopago y recordatorios) — opcional, cuando uses Wompi en prod

Cloudflare Pages no agenda crons como Netlify. Dos opciones:

- **Cron externo** (rápido): en <https://cron-job.org> crea 2 jobs diarios que
  hagan `POST` a:
  - `https://<tu-sitio>.pages.dev/api/run-autopay`
  - `https://<tu-sitio>.pages.dev/api/send-billing-reminders`
  Añade el header `Authorization: Bearer <CRON_SECRET>` en cada job.
- **Cloudflare Worker con Cron Trigger**: un Worker mínimo con
  `scheduled()` que haga el mismo `POST` a esas rutas.

Horario sugerido: 8:00 a.m. (autopago) y 9:00 a.m. (recordatorios), hora Colombia.

## 5. Dominio propio (cuando lo compres)

En Pages → **Custom domains** → agrega tu dominio y sigue los pasos de DNS
(Cloudflare los automatiza si tu DNS está en Cloudflare). Luego actualiza
`BRAND.appUrl` en `src/config/brand.ts` y el webhook de Wompi.

## Nota sobre Netlify
La carpeta `netlify/functions/` y `netlify.toml` se dejan en el repo por
compatibilidad/historial, pero Cloudflare los ignora. Si abandonas Netlify del
todo, se pueden borrar más adelante.
