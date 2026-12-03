# Seguridad de SUMA — Cloudflare + cabeceras + 2FA

Esta guía resume la postura de seguridad de SUMA y cómo activar Cloudflare
cuando compres el dominio. Está pensada para hacerse por **paneles** (sin código),
salvo lo ya incluido en el repo.

---

## Qué ya quedó en el repo (no requiere acción tuya)

- **Cabeceras de seguridad** en `netlify.toml` (HSTS, CSP, X-Frame-Options,
  X-Content-Type-Options, Referrer-Policy, Permissions-Policy, COOP).
  Se aplican solas en cada deploy de Netlify.
- **RLS endurecido** en Supabase (migraciones 014 y 015): se cerró el hueco que
  dejaba ver datos a usuarios sin empresa. Aplica las migraciones en Supabase.

---

## Decisión de arquitectura (por qué Cloudflare delante de Netlify)

Como ingeniería, la opción elegida es **Cloudflare como DNS + WAF + CDN por delante
de Netlify** (plan **gratis**). Razones:

- No cambiamos el hosting (Netlify ya funciona): menos riesgo.
- Sumamos una capa de red: firewall (WAF), mitigación DDoS, rate limiting y TLS
  gestionado por Cloudflare.
- Cloudflare **Turnstile** (gratis) protege el login y formularios públicos de bots
  sin molestar al usuario (alternativa a reCAPTCHA).

> No migramos a Cloudflare Pages por ahora: cambiar el hosting no aporta hoy y añade riesgo.

---

## Requisito previo

Comprar un **dominio** (ej. `sumaplataforma.co`). Mientras uses la URL
`*.netlify.app` no se puede poner Cloudflare delante.

---

## Paso a paso (cuando tengas el dominio)

### 1. Añadir el dominio a Cloudflare
1. Crea cuenta en Cloudflare (plan Free).
2. **Add a site** → escribe tu dominio → elige plan **Free**.
3. Cloudflare te dará **2 nameservers**. Entra al panel de donde compraste el
   dominio y reemplaza los nameservers por los de Cloudflare. (Propaga en minutos/horas.)

### 2. Apuntar el dominio a Netlify
En Cloudflare → **DNS** → agrega los registros que Netlify indique en
*Site settings → Domain management*. Normalmente:
- `CNAME` `www` → `<tu-sitio>.netlify.app` (Proxy **activado**, nube naranja).
- Registro raíz (`@`) → según lo que pida Netlify (ALIAS/ANAME o la IP que den).
- En Netlify agrega el dominio personalizado para que emita su certificado.

### 3. TLS/SSL
Cloudflare → **SSL/TLS** → modo **Full (strict)**. (Netlify sirve HTTPS válido,
así que "strict" es correcto y más seguro que "Flexible".)

### 4. Reglas de seguridad (WAF)
Cloudflare → **Security**:
- **Managed rules / WAF**: deja activadas las reglas gestionadas del plan Free.
- **Bots**: activa *Bot Fight Mode*.
- **Rate limiting**: una regla básica para `/` y endpoints sensibles (p. ej.
  limitar intentos repetidos de login desde una misma IP).

### 5. Turnstile en el login (requiere un poco de código — PR aparte)
1. Cloudflare → **Turnstile** → crea un widget para tu dominio.
2. Te da un **site key** (público, va en el frontend) y un **secret** (va en el
   backend / función de Netlify, nunca en el frontend).
3. Se integra en `Login.tsx`, `Checkout.tsx` y `Contact.tsx`, validando el token
   en una función de Netlify antes de continuar. (Lo implementamos en un PR
   dedicado para probarlo bien.)

### 6. Ajuste de la CSP
Cuando el dominio final esté activo, revisa la `Content-Security-Policy` de
`netlify.toml`. Si agregas Turnstile, hay que permitir sus orígenes:
- `script-src ... https://challenges.cloudflare.com`
- `frame-src https://challenges.cloudflare.com`

---

## Segundo factor (2FA / MFA)

SUMA usará el **MFA nativo de Supabase (TOTP)**: el usuario escanea un QR con
Google Authenticator/Authy y escribe un código de 6 dígitos al entrar.

- Supabase guarda el secreto cifrado y verifica el código (no reimplementamos
  criptografía propia).
- **Obligatorio** para el superadmin; **opcional/forzable por empresa** para el resto.
- Se implementa en su propio PR (toca la pantalla de Login y el flujo de sesión).

---

## Checklist de verificación tras aplicar todo

- [ ] Migraciones 014 y 015 aplicadas en Supabase sin error.
- [ ] Como **superadmin**: ves todas las empresas y sus datos.
- [ ] Como **usuario de una empresa**: ves SOLO tu empresa.
- [ ] Como **usuario sin empresa**: no ves datos de módulos (el hueco quedó cerrado).
- [ ] El sitio responde por HTTPS con el dominio propio.
- [ ] Cabeceras presentes (revisa en https://securityheaders.com con tu dominio).
- [ ] `SSL/TLS` en **Full (strict)**.
- [ ] WAF y Bot Fight Mode activos.
