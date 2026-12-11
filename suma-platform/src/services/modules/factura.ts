// ============================================================
// SUMA — Recibo de pago / factura (estilo operador, SIN DIAN por ahora)
// Genera el HTML del recibo detallado de una empresa para un cobro (billing):
// datos de la empresa, periodo, detalle de módulos/extras y total. Se usa
// para imprimir a PDF y para enviar por correo cuando el cliente paga.
// ============================================================
import { supabase } from '@/services/supabase';
import { formatCOP } from '@/config/brand';

export interface InvoiceItem {
  description: string;
  kind: string;        // 'modulo' | 'extra'
  qty: number;
  unit_price: number;
  amount: number;
}

export interface InvoiceDetail {
  billing_id: string;
  company: { id: string; name: string; nit: string; city: string | null; commercial_name: string | null };
  period: string;
  period_start: string | null;
  period_end: string | null;
  cutoff_date: string | null;
  pay_to: string | null;
  due_date: string | null;
  total: number;
  status: string;
  paid_at: string | null;
  has_reconnect: boolean;
  items: InvoiceItem[];
}

/** Trae el detalle de un cobro para armar el recibo. */
export async function fetchInvoiceDetail(billingId: string): Promise<InvoiceDetail> {
  const { data, error } = await supabase.rpc('invoice_detail', { p_billing: billingId });
  if (error) throw error;
  return data as InvoiceDetail;
}

const fmtDate = (d: string | null) => d ? new Date(d + 'T00:00:00').toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

/** HTML del recibo de pago (estilo operador). Compartido por impresión y correo. */
export function invoiceHtml(inv: InvoiceDetail): string {
  const rows = (inv.items || []).map((it) => `
    <tr>
      <td style="padding:8px 6px;border-bottom:1px solid #eee;font-size:13px">${it.description}</td>
      <td style="padding:8px 6px;border-bottom:1px solid #eee;font-size:13px;text-align:center">${it.qty}</td>
      <td style="padding:8px 6px;border-bottom:1px solid #eee;font-size:13px;text-align:right">${formatCOP(it.unit_price)}</td>
      <td style="padding:8px 6px;border-bottom:1px solid #eee;font-size:13px;text-align:right">${formatCOP(it.amount)}</td>
    </tr>`).join('');

  const estado = inv.status === 'pagado'
    ? `<span style="background:#dcfce7;color:#166534;padding:3px 10px;border-radius:6px;font-size:12px;font-weight:600">PAGADO</span>`
    : `<span style="background:#fef9c3;color:#854d0e;padding:3px 10px;border-radius:6px;font-size:12px;font-weight:600">POR PAGAR</span>`;

  return `
  <!DOCTYPE html><html><head><meta charset="utf-8"><title>Recibo ${inv.company.name} ${inv.period}</title></head>
  <body style="font-family:system-ui,Arial,sans-serif;color:#0f172a;background:#f1f5f9;margin:0;padding:24px">
    <div style="max-width:620px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
      <!-- Encabezado -->
      <div style="background:#255391;color:#fff;padding:20px 24px;display:flex;justify-content:space-between;align-items:center">
        <div>
          <div style="font-size:22px;font-weight:800;letter-spacing:-0.5px">SUMA</div>
          <div style="font-size:11px;opacity:.85">Plataforma empresarial · Colombia</div>
        </div>
        <div style="text-align:right;font-size:12px;opacity:.9">
          Recibo de pago<br>${estado}
        </div>
      </div>

      <!-- Datos -->
      <div style="padding:20px 24px;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap">
        <div style="font-size:13px;line-height:1.6">
          <strong style="font-size:15px">${inv.company.commercial_name || inv.company.name}</strong><br>
          NIT: ${inv.company.nit}<br>
          ${inv.company.city ? inv.company.city + '<br>' : ''}
        </div>
        <div style="font-size:12px;line-height:1.7;text-align:right;color:#475569">
          Cuenta: ${inv.company.id.slice(0, 8).toUpperCase()}<br>
          Periodo: ${fmtDate(inv.period_start)} — ${fmtDate(inv.period_end)}<br>
          ${inv.paid_at ? 'Fecha de pago: ' + new Date(inv.paid_at).toLocaleDateString('es-CO') : 'Pagar antes de: ' + fmtDate(inv.pay_to || inv.due_date)}
        </div>
      </div>

      <!-- Detalle -->
      <div style="padding:0 24px 8px">
        <h3 style="font-size:14px;margin:0 0 6px">Detalle de conceptos</h3>
        <table style="width:100%;border-collapse:collapse">
          <thead>
            <tr style="border-bottom:2px solid #e2e8f0">
              <th style="padding:6px;text-align:left;font-size:11px;text-transform:uppercase;color:#64748b">Concepto</th>
              <th style="padding:6px;text-align:center;font-size:11px;text-transform:uppercase;color:#64748b">Cant.</th>
              <th style="padding:6px;text-align:right;font-size:11px;text-transform:uppercase;color:#64748b">V. unitario</th>
              <th style="padding:6px;text-align:right;font-size:11px;text-transform:uppercase;color:#64748b">V. total</th>
            </tr>
          </thead>
          <tbody>${rows || '<tr><td colspan="4" style="padding:12px;font-size:13px;color:#94a3b8">Sin conceptos.</td></tr>'}</tbody>
        </table>
      </div>

      <!-- Total -->
      <div style="padding:12px 24px;background:#f8fafc;display:flex;justify-content:space-between;align-items:center;border-top:1px solid #e2e8f0">
        <span style="font-size:15px;font-weight:700">Total a pagar</span>
        <span style="font-size:20px;font-weight:800;color:#255391">${formatCOP(inv.total)}</span>
      </div>

      <!-- Nota legal -->
      <div style="padding:16px 24px;font-size:10px;color:#94a3b8;line-height:1.5;border-top:1px solid #eee">
        Este documento es un <strong>recibo de pago</strong> emitido por SUMA como soporte de la transacción.
        No constituye factura electrónica de venta ante la DIAN. El pago se procesa de forma segura a través de Wompi.
        ${inv.has_reconnect ? '<br>Incluye recargo por reconexión del servicio.' : ''}
      </div>
    </div>
  </body></html>`;
}

/** Abre el recibo para imprimir / guardar como PDF. */
export function printInvoice(inv: InvoiceDetail) {
  const w = window.open('', '_blank');
  if (w) { w.document.write(invoiceHtml(inv)); w.document.close(); w.focus(); w.print(); }
}
