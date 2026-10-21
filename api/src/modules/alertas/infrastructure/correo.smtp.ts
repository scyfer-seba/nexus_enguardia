import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import type SMTPPool from 'nodemailer/lib/smtp-pool';
import type { EnvioCorreo } from '../domain/puertos';
import type { Aviso } from '../application/evaluar-vencimientos.use-case';

/**
 * Envío real por SMTP. Sirve igual para SES, Resend, Postmark o cualquier
 * proveedor con endpoint SMTP: se configura por URL y no hay SDK propietario
 * atado al código.
 *
 *   SMTP_URL=smtps://usuario:clave@email-smtp.us-east-1.amazonaws.com:465
 *   CORREO_DESDE="ENGUARDIA SPA <alertas@ejemplo.cl>"
 *
 * Sobre entregabilidad, que es donde muere este tipo de correo:
 *
 *   · El dominio del remitente debe tener SPF, DKIM y DMARC publicados. Sin
 *     DKIM, Gmail y Outlook mandan el digesto a spam y el sistema deja de
 *     cumplir su única función. La firma DKIM la pone el proveedor.
 *   · El remitente NO puede ser un Gmail o Outlook gratuito: DMARC de esos
 *     dominios rechaza el envío desde terceros.
 *   · `List-Unsubscribe` no se incluye a propósito: esto es correo
 *     transaccional obligatorio para el trabajo de quien lo recibe, no
 *     marketing. Incluirlo invitaría a que RR.HH. se dé de baja de la única
 *     alerta que impide una multa.
 */
@Injectable()
export class CorreoSmtp implements EnvioCorreo, OnModuleDestroy {
  private readonly log = new Logger('CorreoSmtp');
  private readonly desde = process.env.CORREO_DESDE ?? 'ENGUARDIA SPA <alertas@ejemplo.cl>';
  private readonly transporte: Transporter = createTransport(opcionesSmtp(process.env.SMTP_URL));

  async enviarDigesto(aviso: Aviso): Promise<void> {
    const criticos = aviso.documentos.filter((d) => d.critico).length;
    const asunto = criticos
      ? `${criticos} documento(s) crítico(s) por vencer · ${aviso.documentos.length} en total`
      : `${aviso.documentos.length} documento(s) por vencer`;

    try {
      await this.transporte.sendMail({
        from: this.desde,
        to: `${aviso.responsableNombre} <${aviso.responsableEmail}>`,
        subject: asunto,
        // Se manda texto y HTML. El texto no es un adorno: los filtros
        // antispam penalizan el correo que solo trae HTML.
        text: enTexto(aviso),
        html: enHtml(aviso, asunto),
        headers: { 'X-Entity-Ref-ID': `enguardia-digesto-${new Date().toISOString().slice(0, 10)}` },
      });
    } catch (e: any) {
      // Se relanza: el caso de uso solo marca las alertas como enviadas si el
      // envío terminó bien. Un fallo aquí deja la alerta PENDIENTE y el
      // siguiente ciclo lo reintenta, que es lo correcto.
      this.log.error(`No se pudo enviar el digesto a ${aviso.responsableEmail}: ${e?.message ?? e}`);
      throw e;
    }
  }

  async onModuleDestroy() {
    this.transporte.close();
  }
}

/**
 * Traduce `SMTP_URL` a opciones de transporte.
 *
 * `createTransport` acepta una URL suelta, pero esa sobrecarga espera
 * `SMTPTransport.Options`, que no incluye `pool`; el pool vive en
 * `SMTPPool.Options`, cuya sobrecarga no admite cadenas. Mezclarlas no
 * compila. Parsear aquí evita esa ambigüedad y, de paso, permite fallar al
 * arrancar con un mensaje útil en vez de en el primer envío.
 */
function opcionesSmtp(url?: string): SMTPPool.Options {
  if (!url) {
    throw new Error('CorreoSmtp se instanció sin SMTP_URL. Revisa la fábrica de AlertasModule.');
  }

  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error('SMTP_URL no es una URL válida. Formato: smtps://usuario:clave@servidor:465');
  }

  const seguro = u.protocol === 'smtps:';
  if (!seguro && u.protocol !== 'smtp:') {
    throw new Error(`Protocolo no admitido en SMTP_URL: ${u.protocol}. Usa smtp:// o smtps://`);
  }

  return {
    host: u.hostname,
    port: Number(u.port) || (seguro ? 465 : 587),
    // smtps = TLS desde el saludo. smtp:587 = STARTTLS, que nodemailer
    // negocia solo cuando `secure` es false.
    secure: seguro,
    // El usuario y la clave viajan percent-encoded en la URL: una clave con
    // '@' o '/' —habitual en las credenciales que genera SES— rompería el
    // parseo si no se codificara, y aquí hay que devolverla a su forma real.
    auth: u.username
      ? { user: decodeURIComponent(u.username), pass: decodeURIComponent(u.password) }
      : undefined,
    // Un digesto por responsable: son pocos correos y grandes, así que no
    // hace falta un pool agresivo, pero sí resistir un corte de red.
    pool: true,
    maxConnections: 2,
    connectionTimeout: 15_000,
  };
}

const fecha = (d: Date) => new Date(d).toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' });

const enTexto = (a: Aviso) =>
  [
    `Hola ${a.responsableNombre}:`,
    '',
    `Tienes ${a.documentos.length} documento(s) por vencer bajo tu responsabilidad.`,
    '',
    ...a.documentos.map(
      (d) =>
        `${d.critico ? '[CRITICO] ' : ''}${d.nombre} - ${d.trabajador} (${d.instalacion}) - vence ${fecha(d.vence)}, en ${d.diasAntes} dia(s)`,
    ),
    '',
    'Un trabajador con documentacion vencida no deberia entrar a turno.',
    '',
    'ENGUARDIA SPA - Plataforma de control documental',
  ].join('\n');

/**
 * HTML deliberadamente simple: tablas, estilos en línea y sin imágenes
 * externas. Los clientes de correo corporativos ignoran hojas de estilo y
 * bloquean imágenes remotas por omisión; un diseño más elaborado se vería
 * roto justo donde importa.
 */
const enHtml = (a: Aviso, asunto: string) => `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>${escapar(asunto)}</title></head>
<body style="margin:0;padding:24px;background:#F4F4F5;font-family:Arial,Helvetica,sans-serif;color:#161618;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;margin:0 auto;background:#fff;border:1px solid #E6E6E9;border-radius:12px;">
    <tr><td style="background:#0B0B0C;padding:18px 22px;border-radius:12px 12px 0 0;">
      <span style="color:#fff;font-size:19px;font-weight:bold;letter-spacing:.02em;">EN</span><span style="background:#D8232A;color:#fff;font-size:19px;font-weight:bold;padding:2px 6px;">GUARDIA</span>
    </td></tr>
    <tr><td style="padding:22px;">
      <p style="margin:0 0 6px;font-size:15px;">Hola ${escapar(a.responsableNombre)}:</p>
      <p style="margin:0 0 18px;font-size:14px;color:#67676F;">
        Tienes <strong>${a.documentos.length} documento(s)</strong> por vencer bajo tu responsabilidad.
      </p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px;">
        ${a.documentos
          .map(
            (d) => `<tr>
          <td style="padding:10px 0;border-bottom:1px solid #F0F0F2;">
            <strong>${escapar(d.nombre)}</strong>${d.critico ? ' <span style="background:#D8232A;color:#fff;padding:1px 6px;border-radius:4px;font-size:11px;">CRÍTICO</span>' : ''}<br>
            <span style="color:#67676F;">${escapar(d.trabajador)} · ${escapar(d.instalacion)}</span>
          </td>
          <td align="right" style="padding:10px 0;border-bottom:1px solid #F0F0F2;white-space:nowrap;">
            <strong style="color:${d.diasAntes <= 7 ? '#D8232A' : '#161618'};">${fecha(d.vence)}</strong><br>
            <span style="color:#9C9CA5;font-size:12px;">en ${d.diasAntes} día(s)</span>
          </td></tr>`,
          )
          .join('')}
      </table>
      <p style="margin:20px 0 0;font-size:13px;color:#67676F;">
        Un trabajador con documentación vencida no debería entrar a turno.
      </p>
    </td></tr>
    <tr><td style="padding:14px 22px;border-top:1px solid #E6E6E9;font-size:11px;color:#9C9CA5;">
      ENGUARDIA SPA · Plataforma de control documental. Este es un aviso automático del sistema.
    </td></tr>
  </table>
</body></html>`;

/** Los nombres vienen de la base y acaban dentro del HTML: se escapan. */
const escapar = (s: string) =>
  String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
