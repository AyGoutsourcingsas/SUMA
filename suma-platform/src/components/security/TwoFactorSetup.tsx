// ============================================================
// SUMA Platform — Configuración de segundo factor (2FA / TOTP)
// Vive en "Configuración → Seguridad". Permite activar o quitar
// el 2FA escaneando un QR con la app de autenticación.
// ============================================================
import { useEffect, useState } from 'react';
import { ShieldCheck, ShieldOff, QrCode, Loader2 } from 'lucide-react';
import { Card, CardHeader, CardBody, Button, Alert, Badge } from '@/components/ui';
import {
  listTotpFactors, startTotpEnrollment, activateTotp, disableTotp,
  type TotpFactor, type EnrollResult,
} from '@/services/mfa';

export default function TwoFactorSetup({ required = false }: { required?: boolean }) {
  const [loading, setLoading] = useState(true);
  const [factors, setFactors] = useState<TotpFactor[]>([]);
  const [enroll, setEnroll] = useState<EnrollResult | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const verified = factors.find((f) => f.status === 'verified');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      setFactors(await listTotpFactors());
    } catch (e: any) {
      setError(e?.message || 'No se pudo leer el estado del segundo factor.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const begin = async () => {
    setError(''); setOk(''); setBusy(true);
    try {
      setEnroll(await startTotpEnrollment());
    } catch (e: any) {
      setError(e?.message || 'No se pudo iniciar la configuración del segundo factor.');
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!enroll) return;
    setError(''); setBusy(true);
    try {
      await activateTotp(enroll.factorId, code);
      setEnroll(null);
      setCode('');
      setOk('Segundo factor activado. A partir de ahora te pediremos el código al ingresar.');
      await load();
    } catch {
      setError('Código incorrecto o vencido. Revisa el código vigente en tu app e inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!verified) return;
    if (required) {
      setError('Tu rol exige el segundo factor: no se puede desactivar.');
      return;
    }
    setError(''); setBusy(true);
    try {
      await disableTotp(verified.id);
      setOk('Segundo factor desactivado.');
      await load();
    } catch (e: any) {
      setError(e?.message || 'No se pudo desactivar el segundo factor.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-suma-600" />
          <h2 className="font-semibold text-gray-900 dark:text-white">Seguridad — Verificación en dos pasos (2FA)</h2>
          {verified
            ? <Badge variant="green">Activo</Badge>
            : <Badge variant={required ? 'red' : 'gray'}>{required ? 'Requerido' : 'Inactivo'}</Badge>}
        </div>
      </CardHeader>
      <CardBody>
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="w-4 h-4 animate-spin" /> Cargando…</div>
        ) : (
          <div className="space-y-4">
            {error && <Alert type="error">{error}</Alert>}
            {ok && <Alert type="success">{ok}</Alert>}

            <p className="text-sm text-gray-600 dark:text-gray-400">
              Añade una segunda capa al ingreso: además de tu contraseña, pediremos un código temporal
              de una app como <strong>Google Authenticator</strong> o <strong>Authy</strong>.
            </p>

            {/* Caso 1: ya está activo */}
            {verified && !enroll && (
              <div className="flex items-center justify-between rounded-lg border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950 px-4 py-3">
                <span className="text-sm text-green-800 dark:text-green-300">
                  El segundo factor está activo en esta cuenta.
                </span>
                {!required && (
                  <Button variant="secondary" size="sm" onClick={remove} loading={busy} leftIcon={<ShieldOff className="w-4 h-4" />}>
                    Desactivar
                  </Button>
                )}
              </div>
            )}

            {/* Caso 2: no activo y sin enrolamiento en curso */}
            {!verified && !enroll && (
              <Button onClick={begin} loading={busy} leftIcon={<QrCode className="w-4 h-4" />}>
                Activar segundo factor
              </Button>
            )}

            {/* Caso 3: enrolamiento en curso (mostrar QR + confirmar) */}
            {enroll && (
              <div className="space-y-4">
                <ol className="text-sm text-gray-600 dark:text-gray-400 list-decimal list-inside space-y-1">
                  <li>Abre tu app de autenticación y escanea este código QR.</li>
                  <li>Escribe abajo el código de 6 dígitos que muestra la app.</li>
                </ol>

                <div className="flex flex-col sm:flex-row gap-4 items-start">
                  {/* El QR viene como SVG (data URI) desde Supabase */}
                  <img
                    src={enroll.qrSvg}
                    alt="Código QR para el segundo factor"
                    className="w-44 h-44 rounded-lg border border-gray-200 dark:border-gray-700 bg-white p-2"
                  />
                  <div className="flex-1 space-y-2">
                    <p className="text-xs text-gray-500">¿No puedes escanear? Escribe esta clave en tu app:</p>
                    <code className="block break-all text-xs bg-gray-100 dark:bg-gray-800 rounded px-2 py-1.5 font-mono">
                      {enroll.secret}
                    </code>
                    <input
                      inputMode="numeric"
                      maxLength={6}
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="000000"
                      className="w-full text-center tracking-[0.4em] text-xl font-mono px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-suma-500"
                    />
                    <div className="flex gap-2">
                      <Button onClick={confirm} loading={busy} disabled={code.length !== 6}>Confirmar y activar</Button>
                      <Button variant="secondary" onClick={() => { setEnroll(null); setCode(''); setError(''); }}>Cancelar</Button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {required && !verified && (
              <Alert type="warning">Tu rol requiere activar el segundo factor para proteger la cuenta.</Alert>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}
