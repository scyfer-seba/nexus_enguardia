import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import type SMTPPool from 'nodemailer/lib/smtp-pool';
import type { EnvioCorreo } from '../domain/puertos';
import type { AvisoDocumento } from '../application/evaluar-vencimientos.use-case';
import { asuntoLicencia, type AvisoLicencia } from '../application/avisar-licencias.use-case';

/**
 * Envío real por SMTP (Titan Mail, Google Workspace, SES, Resend…): se
 * configura por URL y no hay SDK propietario atado al código.
 *
 *   SMTP_URL=smtps://usuario%40ejemplo.cl:CLAVE@smtp.titan.email:465
 *   CORREO_DESDE="Nexus Core · ENGUARDIA <alertas@ejemplo.cl>"
 *
 * El remitente debe ser el mismo buzón con el que se inicia sesión (o un
 * alias suyo): Titan rechaza o reescribe un remitente ajeno. La `@` del usuario
 * va como %40 en la URL.
 *
 * Entregabilidad: el dominio del remitente tiene que tener SPF y DKIM
 * publicados (Titan lo hace al conectar el dominio). Sin `List-Unsubscribe` a
 * propósito: es correo operativo, no marketing.
 */
@Injectable()
export class CorreoSmtp implements EnvioCorreo, OnModuleDestroy {
  private readonly log = new Logger('CorreoSmtp');
  private readonly desde = process.env.CORREO_DESDE ?? 'Nexus Core <alertas@ejemplo.cl>';
  private readonly transporte: Transporter = createTransport(opcionesSmtp(process.env.SMTP_URL));

  async enviarAviso(a: AvisoDocumento): Promise<void> {
    const dias = a.diasRestantes === 0 ? 'vence hoy' : a.diasRestantes === 1 ? 'vence mañana' : `vence en ${a.diasRestantes} días`;
    const asunto = `${a.prueba ? '[PRUEBA] ' : ''}Documento por vencer: ${a.tipo} · ${a.trabajador} (${dias})`;
    await this.enviar({ to: a.para, subject: asunto, text: avisoEnTexto(a, dias), html: avisoEnHtml(a, dias, asunto) }, `aviso de ${a.tipo} (${a.trabajador})`);
  }

  async enviarLicencia(a: AvisoLicencia): Promise<void> {
    const asunto = asuntoLicencia(a);
    const filas: [string, string][] = [['Trabajador', a.trabajador], ['RUT', a.rut], ['Instalación', a.instalacion ?? '—'], ['Folio', a.folio ?? '—'],
      ['Reposo', `${a.dias} día(s), desde el ${fecha(a.inicio)}`], ['Último día de licencia', fecha(a.termino)]];
    const cierre = 'Revisa si se reintegra, presenta otra licencia o hay que cubrir el turno.';
    const texto = `${asunto}\n\n${filas.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${cierre}\n${a.enlace}`;
    const celda = 'padding:9px 0;border-bottom:1px solid #F0F0F2;';
    const tabla = filas.map(([k, v]) => `<tr><td style="${celda}color:#67676F;font-size:13px;width:170px;">${escapar(k)}</td><td style="${celda}font-size:14px;">${escapar(v)}</td></tr>`).join('');
    const cuerpo = `<p style="margin:0 0 12px;font-size:15px;">La licencia médica de <b>${escapar(a.trabajador)}</b> termina el <b>${escapar(fecha(a.termino))}</b>.</p>
<table style="width:100%;border-collapse:collapse;">${tabla}</table>
<p style="margin:14px 0 0;font-size:13px;color:#67676F;">${cierre}</p>
<p style="margin:14px 0 0;"><a href="${escapar(a.enlace)}" style="color:#C8102E;">Abrir licencias en la plataforma</a></p>`;
    await this.enviar({ to: a.para, subject: asunto, text: texto, html: marco(asunto, cuerpo) }, `aviso de licencia (${a.trabajador})`);
  }

  async enviarPrueba(destinatarios: string[]): Promise<void> {
    const asunto = 'Correo de prueba · Alertas por documentación en período de vencimiento';
    const texto = 'Este es un correo de prueba para las alertas por documentación en período de vencimiento.';
    await this.enviar(
      { to: destinatarios, subject: asunto, text: texto, html: marco(asunto, `<p style="margin:0 0 8px;font-size:15px;">Correo de prueba</p><p style="margin:0;font-size:14px;color:#67676F;">${escapar(texto)}</p>`) },
      'correo de prueba',
    );
  }

  private async enviar(msg: { to: string[]; subject: string; text: string; html: string }, que: string) {
    try {
      // Texto y HTML: los filtros antispam penalizan el correo que solo trae HTML.
      await this.transporte.sendMail({ from: this.desde, ...msg, to: msg.to.join(', ') });
    } catch (e: any) {
      // Se relanza: el caso de uso deja la alerta PENDIENTE y reintenta en la siguiente corrida.
      this.log.error(`No se pudo enviar el ${que}: ${e?.message ?? e}`);
      throw e;
    }
  }

  async onModuleDestroy() {
    this.transporte.close();
  }
}

/**
 * Traduce `SMTP_URL` a opciones de transporte. Se parsea aquí (y no se pasa la
 * URL suelta a nodemailer) porque la sobrecarga con cadena no admite `pool`, y
 * así un error de configuración falla al arrancar con un mensaje útil.
 */
function opcionesSmtp(url?: string): SMTPPool.Options {
  if (!url) {
    throw new Error('CorreoSmtp se instanció sin SMTP_URL. Revisa la fábrica de AlertasModule.');
  }

  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error('SMTP_URL no es una URL válida. Formato: smtps://usuario%40dominio.cl:clave@servidor:465');
  }

  const seguro = u.protocol === 'smtps:';
  if (!seguro && u.protocol !== 'smtp:') {
    throw new Error(`Protocolo no admitido en SMTP_URL: ${u.protocol}. Usa smtp:// o smtps://`);
  }

  return {
    host: u.hostname,
    port: Number(u.port) || (seguro ? 465 : 587),
    // smtps = TLS desde el saludo. smtp:587 = STARTTLS, que nodemailer negocia solo.
    secure: seguro,
    // Usuario y clave viajan percent-encoded en la URL: se devuelven a su forma real.
    auth: u.username ? { user: decodeURIComponent(u.username), pass: decodeURIComponent(u.password) } : undefined,
    // Pocos correos al día: un pool chico basta, pero que resista un corte de red.
    pool: true,
    maxConnections: 2,
    connectionTimeout: 15_000,
  };
}

const fecha = (d: Date) => new Date(d).toLocaleDateString('es-CL', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' });

const avisoEnTexto = (a: AvisoDocumento, dias: string) =>
  [
    a.prueba ? '[PRUEBA] Correo de prueba con datos de ejemplo.' : 'Aviso preventivo de vencimiento',
    '',
    `Documento: ${a.tipo}${a.critico ? ' (CRITICO)' : ''}`,
    `Trabajador: ${a.trabajador} - ${a.cargo}${a.instalacion ? ` - ${a.instalacion}` : ''}`,
    `Vence: ${fecha(a.vence)} (${dias})`,
    '',
    'Conviene gestionar la renovacion antes de la fecha: un trabajador con documentacion vencida no deberia entrar a turno.',
    '',
    a.enlace ? `Ver en la plataforma: ${a.enlace}` : '',
    '',
    'Este es el unico aviso automatico de este documento. Nexus Core - ENGUARDIA',
  ].join('\n');

/**
 * HTML deliberadamente simple: tablas y estilos en línea, sin imágenes
 * remotas (los clientes de correo las bloquean y las hojas de estilo se
 * ignoran). Colores de la plataforma: tinta, rojo de marca y grises.
 */
const marco = (titulo: string, cuerpo: string) => `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>${escapar(titulo)}</title></head>
<body style="margin:0;padding:24px;background:#F4F4F5;font-family:Arial,Helvetica,sans-serif;color:#161618;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#fff;border:1px solid #E6E6E9;border-radius:12px;">
    <tr><td style="background:#D1142B;height:4px;line-height:4px;font-size:0;border-radius:12px 12px 0 0;">&nbsp;</td></tr>
    <tr><td style="background:#050506;padding:18px 24px;">
      <span style="color:#fff;font-size:17px;font-weight:bold;letter-spacing:.14em;">NEXUS <span style="color:#D1142B;">CORE</span></span>
      <span style="color:#9C9CA5;font-size:12px;margin-left:10px;">Gestión documental · ENGUARDIA</span>
    </td></tr>
    <tr><td style="padding:24px;">${cuerpo}</td></tr>
    <tr><td style="padding:14px 24px;border-top:1px solid #E6E6E9;font-size:11px;color:#9C9CA5;">
      Aviso automático de la plataforma. No respondas a este correo.
    </td></tr>
  </table>
</body></html>`;

const avisoEnHtml = (a: AvisoDocumento, dias: string, asunto: string) => {
  const urgente = a.diasRestantes <= 7;
  const fila = (k: string, v: string) =>
    `<tr><td style="padding:11px 0;border-bottom:1px solid #F0F0F2;color:#67676F;font-size:13px;width:120px;">${k}</td>
         <td style="padding:11px 0;border-bottom:1px solid #F0F0F2;font-size:14px;">${v}</td></tr>`;
  return marco(
    asunto,
    `${a.prueba ? '<div style="background:#F4F4F5;border:1px dashed #D6D6DA;border-radius:8px;padding:8px 12px;margin-bottom:18px;font-size:12px;color:#67676F;">Correo de prueba con datos de ejemplo. No hay ningún documento real por vencer.</div>' : ''}
     <div style="font-size:11px;font-weight:bold;letter-spacing:.16em;text-transform:uppercase;color:#D1142B;margin-bottom:10px;">Aviso preventivo</div>
     <div style="font-size:22px;font-weight:bold;line-height:1.25;margin-bottom:4px;">${escapar(a.tipo)}</div>
     <div style="font-size:15px;color:#67676F;margin-bottom:20px;">${escapar(a.trabajador)}${a.critico ? ' &nbsp;<span style="background:#050506;color:#fff;padding:2px 8px;border-radius:4px;font-size:10px;font-weight:bold;letter-spacing:.1em;vertical-align:middle;">CRÍTICO</span>' : ''}</div>
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:22px;"><tr>
       <td style="background:#FCEEF0;border:1px solid #F0C4CB;border-radius:10px;padding:16px 20px;">
         <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
           <td style="width:96px;vertical-align:middle;">
             <div style="font-size:48px;font-weight:bold;line-height:1;color:${urgente ? '#D1142B' : '#050506'};">${a.diasRestantes}</div>
             <div style="font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#67676F;margin-top:2px;">${a.diasRestantes === 1 ? 'día' : 'días'}</div>
           </td>
           <td style="vertical-align:middle;padding-left:18px;border-left:1px solid #F0C4CB;">
             <div style="font-size:12px;color:#67676F;margin-bottom:3px;">Fecha de vencimiento</div>
             <div style="font-size:17px;font-weight:bold;">${escapar(fecha(a.vence))}</div>
           </td>
         </tr></table>
       </td></tr></table>
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:22px;">
       ${fila('Cargo', escapar(a.cargo))}
       ${a.instalacion ? fila('Instalación', escapar(a.instalacion)) : ''}
     </table>
     <p style="margin:0 0 20px;font-size:14px;line-height:1.55;">Conviene gestionar la renovación antes de la fecha: un trabajador con documentación vencida no debería entrar a turno.</p>
     ${a.enlace ? `<a href="${escapar(a.enlace)}" style="display:inline-block;background:#D1142B;color:#fff;text-decoration:none;padding:11px 20px;border-radius:8px;font-size:14px;font-weight:bold;">Ver en la plataforma</a>` : ''}
     <p style="margin:20px 0 0;font-size:12px;color:#9C9CA5;">Este es el único aviso automático de este documento.</p>`,
  );
};

/** Los nombres vienen de la base y acaban dentro del HTML: se escapan. */
const escapar = (s: string) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
