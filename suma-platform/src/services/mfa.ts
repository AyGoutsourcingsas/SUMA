// ============================================================
// SUMA Platform — Servicio de Segundo Factor (2FA / MFA TOTP)
// ------------------------------------------------------------
// Usa el MFA NATIVO de Supabase Auth (TOTP, RFC 6238). Supabase
// guarda el secreto cifrado y verifica los códigos; aquí solo
// orquestamos el flujo y la UX (enrolar con QR, verificar, quitar).
//
// Conceptos de Supabase:
//  - "factor": un método 2FA enrolado (aquí, TOTP).
//  - AAL (Assurance Level): aal1 = solo contraseña; aal2 = contraseña + 2FA.
//    Si el usuario tiene un factor verificado, su sesión debe subir a aal2
//    escribiendo un código (step-up) antes de entrar.
// ============================================================
import { supabase } from './supabase';

export interface TotpFactor {
  id: string;
  friendlyName: string | null;
  status: 'verified' | 'unverified';
}

/** Enrolamiento recién creado: datos para mostrar el QR y confirmar. */
export interface EnrollResult {
  factorId: string;
  qrSvg: string;      // imagen SVG del QR (data URI) para escanear
  secret: string;     // secreto en texto, por si no pueden escanear
  uri: string;        // otpauth:// por si quieren pegarlo
}

/** Lista los factores TOTP del usuario (verificados y pendientes). */
export async function listTotpFactors(): Promise<TotpFactor[]> {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw error;
  const totp = (data?.totp ?? []) as Array<{ id: string; friendly_name?: string | null; status: string }>;
  return totp.map((f) => ({
    id: f.id,
    friendlyName: f.friendly_name ?? null,
    status: (f.status as 'verified' | 'unverified') ?? 'unverified',
  }));
}

/** ¿El usuario ya tiene un segundo factor TOTP verificado y activo? */
export async function hasVerifiedTotp(): Promise<boolean> {
  const factors = await listTotpFactors();
  return factors.some((f) => f.status === 'verified');
}

/**
 * Nivel de aseguramiento de la sesión.
 * - needsStepUp: true cuando el usuario tiene 2FA pero su sesión aún es aal1
 *   (debe escribir el código para completar el ingreso).
 */
export async function getAssuranceStatus(): Promise<{
  current: string | null;
  next: string | null;
  needsStepUp: boolean;
}> {
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) throw error;
  const current = data?.currentLevel ?? null;
  const next = data?.nextLevel ?? null;
  return { current, next, needsStepUp: current === 'aal1' && next === 'aal2' };
}

/**
 * Inicia el enrolamiento de un nuevo TOTP. Devuelve el QR para escanear
 * con Google Authenticator / Authy. El factor queda "unverified" hasta
 * confirmar con el primer código en activateTotp().
 */
export async function startTotpEnrollment(friendlyName = 'App de autenticación'): Promise<EnrollResult> {
  // Si quedó un factor sin verificar de un intento anterior, lo limpiamos
  // para no acumular enrolamientos a medias.
  const existing = await listTotpFactors();
  for (const f of existing) {
    if (f.status === 'unverified') {
      await supabase.auth.mfa.unenroll({ factorId: f.id }).catch(() => undefined);
    }
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName,
  });
  if (error) throw error;
  return {
    factorId: data.id,
    qrSvg: data.totp.qr_code,
    secret: data.totp.secret,
    uri: data.totp.uri,
  };
}

/**
 * Confirma el enrolamiento con el primer código de 6 dígitos de la app.
 * Tras esto, el factor queda verificado y la sesión sube a aal2.
 */
export async function activateTotp(factorId: string, code: string): Promise<void> {
  const challenge = await supabase.auth.mfa.challenge({ factorId });
  if (challenge.error) throw challenge.error;
  const verify = await supabase.auth.mfa.verify({
    factorId,
    challengeId: challenge.data.id,
    code: code.replace(/\s+/g, ''),
  });
  if (verify.error) throw verify.error;
}

/**
 * Step-up: completa el ingreso escribiendo el código cuando la sesión
 * está en aal1 y el usuario ya tiene un factor verificado.
 */
export async function verifyStepUp(code: string): Promise<void> {
  const factors = await listTotpFactors();
  const factor = factors.find((f) => f.status === 'verified');
  if (!factor) throw new Error('No hay un segundo factor activo para verificar.');
  const challenge = await supabase.auth.mfa.challenge({ factorId: factor.id });
  if (challenge.error) throw challenge.error;
  const verify = await supabase.auth.mfa.verify({
    factorId: factor.id,
    challengeId: challenge.data.id,
    code: code.replace(/\s+/g, ''),
  });
  if (verify.error) throw verify.error;
}

/** Desactiva un factor TOTP (quita el 2FA). Requiere pasar el id del factor. */
export async function disableTotp(factorId: string): Promise<void> {
  const { error } = await supabase.auth.mfa.unenroll({ factorId });
  if (error) throw error;
}
