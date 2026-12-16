// ============================================================
// SUMA ERP — Webhook de Wompi (Cloudflare Pages Function)
// Ruta: POST /api/wompi-webhook
// Verifica la firma del evento (Web Crypto) y actualiza cobros/solicitudes.
// ============================================================
import { json, sb, type Env } from './_wompi';

// SHA-256 en hex (Web Crypto).
async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Lee un valor anidado de un objeto por ruta "a.b.c".
function getPath(obj: any, path: string): unknown {
  return path.split('.').reduce((acc, k) => (acc == null ? acc : acc[k]), obj);
}

/**
 * Verifica la firma de un evento de Wompi según su método oficial:
 *   SHA256( valor de cada propiedad en signature.properties (en orden)
 *           + signature.timestamp + secreto_de_eventos )
 * y compara con signature.checksum / header x-event-checksum.
 * (El metodo anterior —HMAC del body crudo— no es el que usa Wompi.)
 */
async function verifyWompiEvent(payload: any, headerChecksum: string, secret: string): Promise<boolean> {
  if (!secret) return false;
  const sig = payload?.signature;
  const props: string[] = Array.isArray(sig?.properties) ? sig.properties : [];
  // Wompi: el timestamp a concatenar es el del EVENTO (payload.timestamp).
  // Lo tomamos tal cual (string), con respaldo en signature.timestamp.
  const timestamp = String(payload?.timestamp ?? sig?.timestamp ?? '');
  if (props.length === 0) return false;

  // Valores de cada propiedad, leídos desde payload.data (ej. transaction.amount_in_cents).
  const concatenated = props.map((p) => String(getPath(payload?.data, p) ?? '')).join('')
    + timestamp + secret;
  const computed = (await sha256Hex(concatenated)).toLowerCase();

  const expected = String(sig?.checksum ?? headerChecksum ?? '').toLowerCase();
  const ok = computed === expected;
  // Log temporal para diagnosticar en los logs de Cloudflare si vuelve a fallar.
  if (!ok) {
    console.log('WOMPI_SIG_FAIL', JSON.stringify({ props, timestamp, computed, expected }));
  }
  return ok;
}

export const onRequestPost = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;
  const body = await request.text();
  const checksum = request.headers.get('x-event-checksum') ?? '';
  const secret = env.WOMPI_EVENTS_SECRET ?? '';

  let payload: any;
  try { payload = JSON.parse(body); } catch { return json(400, { error: 'Body inválido' }); }

  // Verificar la firma del evento con el método oficial de Wompi.
  if (!(await verifyWompiEvent(payload, checksum, secret))) {
    return json(401, { error: 'Firma inválida' });
  }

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
