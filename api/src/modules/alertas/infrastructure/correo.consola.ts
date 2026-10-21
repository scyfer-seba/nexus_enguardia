import { Injectable, Logger } from '@nestjs/common';
import type { EnvioCorreo } from '../domain/puertos';
import type { Aviso } from '../application/evaluar-vencimientos.use-case';

/**
 * Adaptador de correo para desarrollo: imprime el digesto en la consola con
 * el mismo formato que tendrá el correo real. Permite probar el worker sin
 * configurar un proveedor ni ensuciar bandejas de entrada.
 */
@Injectable()
export class CorreoConsola implements EnvioCorreo {
  private readonly log = new Logger('Digesto');

  async enviarDigesto(aviso: Aviso): Promise<void> {
    const lineas = aviso.documentos.map(
      (d) =>
        `   ${d.critico ? '●' : '○'} ${d.nombre} · ${d.trabajador} · ${d.instalacion} · vence ${d.vence.toLocaleDateString('es-CL')} (aviso ${d.diasAntes} d)`,
    );
    this.log.log(
      [
        '',
        `Para: ${aviso.responsableNombre} <${aviso.responsableEmail}>`,
        `Asunto: ${aviso.documentos.length} documento(s) por vencer`,
        ...lineas,
        '',
      ].join('\n'),
    );
  }
}
