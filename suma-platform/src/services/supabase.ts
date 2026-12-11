// ============================================================
// SUMA Platform — Supabase client
// ============================================================
import { createClient } from '@supabase/supabase-js';

// Proyecto Supabase de SUMA (valor fijo; el ref del proyecto no cambia).
// Se usa como respaldo si la variable de entorno llega vacía o mal formada
// (p. ej. con saltos de línea/espacios que meten los campos de Cloudflare).
const DEFAULT_URL = 'https://muawnpbdpnyobifycmec.supabase.co';
const DEFAULT_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.placeholder_key';

// Limpia el valor: quita espacios, saltos de línea, comillas y una barra final.
function clean(v: string | undefined): string {
  return (v || '')
    .replace(/[\r\n\t]/g, '')      // saltos de línea / tabs
    .trim()
    .replace(/^["']|["']$/g, '')   // comillas accidentales al pegar
    .trim();
}

// Normaliza la URL de Supabase: debe ser https://<ref>.supabase.co, sin
// /rest/v1 ni barra final. Si el valor no es una URL http(s) válida, cae al
// valor por defecto (así la app nunca se queda en blanco por una var mal pegada).
function normalizeUrl(v: string): string {
  let url = clean(v).replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '');
  try {
    const u = new URL(url);
    if (u.protocol === 'http:' || u.protocol === 'https:') return url;
  } catch {
    /* no es URL válida */
  }
  return DEFAULT_URL;
}

const supabaseUrl = normalizeUrl(import.meta.env.VITE_SUPABASE_URL as string);
const supabaseAnonKey = clean(import.meta.env.VITE_SUPABASE_ANON_KEY as string);

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
  supabaseAnonKey &&
  supabaseAnonKey !== DEFAULT_ANON
);

if (!isSupabaseConfigured) {
  console.info(
    '[SUMA] Supabase corriendo con configuración básica/demo. ' +
    'Configura VITE_SUPABASE_ANON_KEY en tu .env para conectar con tu proyecto en producción.'
  );
}

export const supabase = createClient(
  supabaseUrl,                      // ya normalizado (válido o DEFAULT_URL)
  supabaseAnonKey || DEFAULT_ANON,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
    },
  }
);

export default supabase;
