// ============================================================
// SUMA ERP — Webhook de Wompi (Cloudflare Pages Function)
// Ruta: POST /api/wompi-webhook
// Verifica la firma del evento (Web Crypto) y actualiza cobros/solicitudes.
// ============================================================
import { json, sb, type Env } from './_wompi';

async function verifySignature(body: string, checksum: string, secret: string): Promise<boolean> {
  if (!secret || !checksum) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(body));
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex === checksum;
}

export const onRequestPost = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;
  const body = await request.text();
  const checksum = request.headers.get('x-event-checksum') ?? '';
  const secret = env.WOMPI_EVENTS_SECRET ?? '';

  if (!(await verifySignature(body, checksum, secret))) return json(401, { error: 'Firma inválida' });

  let payload: any;
  try { payload = JSON.parse(body); } catch { return json(400, { error: 'Body inválido' }); }

  const eventType = payload?.event;
  const tx = payload?.data?.transaction ?? {};
  const reference: string = tx.reference ?? '';
  const status: string = tx.status ?? '';
  const txId = tx.id ? String(tx.id) : null;

  if (eventType === 'transaction.updated') {
    const db = sb(env);
    const billingMatch = /^(?:billing|autopay)_([0-9a-f-]{36})/i.exec(reference);
    if (billingMatch) {
      const billingId = billingMatch[1];
      if (status === 'APPROVED') {
        await db.patch('billings', `id=eq.${billingId}`, { status: 'pagado', paid_at: new Date().toISOString(), wompi_transaction_id: txId });
      } else if (status === 'DECLINED' || status === 'ERROR') {
        await db.patch('billings', `id=eq.${billingId}`, { wompi_transaction_id: txId });
      }
      return json(200, { received: true, kind: 'billing' });
    }

    // Solicitudes de alta (applications)
    const paymentStatus = status === 'APPROVED' ? 'aprobado' : status === 'DECLINED' ? 'rechazado' : 'pendiente';
    const appStatus = status === 'APPROVED' ? 'pago_recibido' : 'pago_pendiente';
    await db.patch('applications', `id=eq.${encodeURIComponent(reference)}`, { payment_status: paymentStatus, status: appStatus });
  }

  return json(200, { received: true });
};

export const onRequest = async (context: { request: Request; env: Env }) => {
  if (context.request.method !== 'POST') return json(405, { error: 'Use POST.' });
  return onRequestPost(context);
};
