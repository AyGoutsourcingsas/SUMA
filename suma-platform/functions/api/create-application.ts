// ============================================================
// SUMA ERP — Crear solicitud de contratación + link de pago Wompi firmado
// Ruta: POST /api/create-application
// ------------------------------------------------------------
// SEGURIDAD: el monto se calcula EN EL SERVIDOR desde module_prices (no se
// confía en el total que manda el navegador) y se genera la FIRMA DE INTEGRIDAD
// de Wompi (SHA-256 de: referencia + monto_centavos + moneda + secreto).
// El secreto de integridad NUNCA sale al frontend. Devolvemos el checkout_url
// ya firmado para que el navegador solo redirija.
// ============================================================
import { json, sb, type Env } from './_wompi';

// Descuentos por periodo (mismos que Pricing/Checkout: trimestral 94%, anual 80%).
function priceFor(monthly: number, period: string): number {
  if (period === 'trimestral') return Math.round(monthly * 0.94);
  if (period === 'anual') return Math.round(monthly * 0.80);
  return monthly;
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const onRequestPost = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;
  const db = sb(env);
  try {
    const body = await request.json().catch(() => ({})) as Record<string, any>;
    const modules: string[] = Array.isArray(body.modules) ? body.modules : [];
    const period: string = typeof body.period === 'string' ? body.period : 'mensual';

    if (modules.length === 0) return json(400, { error: 'No se seleccionaron módulos.' });

    // 1) Calcular el total REAL desde la BD (no desde el navegador).
    const prices = await db.select('module_prices', `module_id=in.(${modules.map(encodeURIComponent).join(',')})&select=module_id,price_monthly,is_active`);
    if (!Array.isArray(prices) || prices.length === 0) return json(400, { error: 'No se pudieron leer los precios.' });
    let totalCop = 0;
    for (const row of prices) {
      if (row.is_active === false) continue;
      totalCop += priceFor(Number(row.price_monthly) || 0, period);
    }
    if (totalCop <= 0) return json(400, { error: 'El total calculado es 0.' });

    // 2) Crear la solicitud con el total calculado en servidor.
    const id = `SUMA-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const insertBody: Record<string, unknown> = {
      id,
      company_name: body.company_name, commercial_name: body.commercial_name, nit: body.nit,
      city: body.city, contact_name: body.contact_name, contact_email: body.contact_email,
      contact_phone: body.contact_phone, modules, period,
      total_cop: totalCop, payment_gateway: 'wompi',
      status: 'enviada', payment_status: 'pendiente', submitted_at: new Date().toISOString(),
    };
    const res = await db.insert('applications', insertBody, 'return=representation');
    if (!res.ok) { const e = await res.text(); return json(500, { error: e }); }
    const data = await res.json().catch(() => null);
    const application = Array.isArray(data) ? data[0] : data;

    // 3) Generar la firma de integridad y el link de pago firmado.
    const amountInCents = totalCop * 100;
    const currency = 'COP';
    const integrity = (env.WOMPI_INTEGRITY_SECRET || '').trim();
    const publicKey = (env.WOMPI_PUBLIC_KEY || '').trim();
    if (!integrity || !publicKey) {
      // Sin secreto de integridad no se puede firmar: no exponemos un link inválido.
      return json(500, { error: 'Falta configurar WOMPI_INTEGRITY_SECRET o WOMPI_PUBLIC_KEY.' });
    }
    const signature = await sha256Hex(`${id}${amountInCents}${currency}${integrity}`);

    const origin = new URL(request.url).origin;
    const redirect = `${origin}/checkout/exito`;
    const checkoutUrl =
      `https://checkout.wompi.co/p/?public-key=${encodeURIComponent(publicKey)}` +
      `&currency=${currency}&amount-in-cents=${amountInCents}` +
      `&reference=${encodeURIComponent(id)}` +
      `&redirect-url=${encodeURIComponent(redirect)}` +
      `&signature:integrity=${signature}`;

    return json(200, { application, checkout_url: checkoutUrl, total_cop: totalCop });
  } catch (err: any) {
    return json(500, { error: err?.message || 'Error interno.' });
  }
};

export const onRequest = async (context: { request: Request; env: Env }) => {
  if (context.request.method !== 'POST') return json(405, { error: 'Use POST.' });
  return onRequestPost(context);
};
