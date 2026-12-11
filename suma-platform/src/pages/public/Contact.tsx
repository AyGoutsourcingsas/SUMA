// ============================================================
// SUMA Platform — Contacto
// El formulario envía el mensaje por correo (función /api/send-email, Resend)
// a la bandeja de contacto configurada en BRAND.contactInbox.
// ============================================================
import { useState } from 'react';
import { Button, Field, Alert } from '@/components/ui';
import { BRAND } from '@/config/brand';
import { sendEmail } from '@/services/email';

export default function Contact() {
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', company: '', email: '', message: '' });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!form.name.trim() || !form.email.trim() || !form.message.trim()) {
      setError('Nombre, correo y mensaje son obligatorios.'); return;
    }
    setSending(true);
    try {
      const html = `
        <div style="font-family:system-ui,Arial,sans-serif;color:#111">
          <h2>Nuevo mensaje de contacto — SUMA</h2>
          <p><strong>Nombre:</strong> ${form.name}</p>
          <p><strong>Empresa:</strong> ${form.company || '—'}</p>
          <p><strong>Correo:</strong> ${form.email}</p>
          <p><strong>Mensaje:</strong></p>
          <p>${form.message.replace(/\n/g, '<br>')}</p>
        </div>`;
      const r = await sendEmail({
        to: BRAND.contactInbox,
        subject: `Contacto SUMA — ${form.name}`,
        html,
      });
      if (!r.success) throw new Error('No se pudo enviar el mensaje.');
      setSent(true);
    } catch (err: any) {
      setError(
        (err?.message || 'No se pudo enviar el mensaje.') +
        ' Si persiste, escríbenos directamente a ' + BRAND.contactInbox + '.'
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="page-container max-w-2xl">
      <h1 className="text-4xl font-bold text-gray-900 dark:text-white mb-4">Contacto</h1>
      <p className="text-gray-600 dark:text-gray-400 mb-8">
        ¿Tienes preguntas sobre SUMA? Escríbenos y te respondemos en menos de 24 horas.
      </p>
      {sent ? (
        <div className="bg-green-50 dark:bg-green-900/20 rounded-xl p-8 text-center">
          <p className="text-2xl mb-2">✅</p>
          <h3 className="font-bold text-green-800 dark:text-green-300">¡Mensaje enviado!</h3>
          <p className="text-sm text-green-700 dark:text-green-400 mt-1">Te responderemos pronto a tu correo.</p>
        </div>
      ) : (
        <form className="space-y-5" onSubmit={submit}>
          {error && <Alert type="error">{error}</Alert>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Nombre" required placeholder="Tu nombre" value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <Field label="Empresa" placeholder="Nombre de tu empresa" value={form.company}
              onChange={(e) => setForm({ ...form, company: e.target.value })} />
          </div>
          <Field label="Correo electrónico" type="email" required placeholder="tu@empresa.com" value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Mensaje <span className="text-red-500">*</span></label>
            <textarea required rows={5} placeholder="¿En qué te podemos ayudar?" value={form.message}
              onChange={(e) => setForm({ ...form, message: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-suma-500 transition-colors" />
          </div>
          <Button type="submit" size="lg" className="w-full" loading={sending}>Enviar mensaje</Button>
        </form>
      )}
      <div className="mt-10 pt-8 border-t border-gray-200 dark:border-gray-700">
        <p className="text-sm text-gray-500">También puedes escribirnos a <strong>{BRAND.email}</strong></p>
      </div>
    </div>
  );
}
