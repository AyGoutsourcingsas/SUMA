// ============================================================
// SUMA ERP — Enviar correo con Resend (Cloudflare Pages Function)
// Ruta: POST /api/send-email
// ============================================================
import { json, type Env } from './_wompi';

export const onRequestPost = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;
  const apiKey = env.RESEND_API_KEY;
  if (!apiKey) return json(500, { error: 'RESEND_API_KEY no está configurada en Cloudflare.' });

  try {
    const payload = await request.json().catch(() => ({})) as any;
    const { to, subject, html, text, from } = payload;
    if (!to || !subject || (!html && !text)) return json(400, { error: 'Faltan campos: to, subject, y html/text.' });

    const defaultFrom = env.RESEND_FROM_EMAIL || 'SUMA SaaS <onboarding@resend.dev>';
    const recipients = Array.isArray(to) ? to : [to];

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: from || defaultFrom, to: recipients, subject, html: html || undefined, text: text || undefined }),
    });
    const data = await res.json();
    if (!res.ok) return json(res.status, { error: 'Error de la API de Resend', details: data });
    return json(200, { success: true, id: data.id });
  } catch (err: any) {
    return json(500, { error: err?.message || 'Error interno procesando envío de correo.' });
  }
};

export const onRequest = async (context: { request: Request; env: Env }) => {
  if (context.request.method !== 'POST') return json(405, { error: 'Use POST.' });
  return onRequestPost(context);
};
