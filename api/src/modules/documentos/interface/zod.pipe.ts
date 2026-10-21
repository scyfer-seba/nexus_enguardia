import { BadRequestException, PipeTransform } from '@nestjs/common';
import type { ZodSchema } from 'zod';

/** Convierte un fallo de Zod en un 400 con errores por campo, listo para el formulario. */
export class ZodPipe implements PipeTransform {
  constructor(private readonly schema: ZodSchema) {}

  transform(valor: unknown) {
    const r = this.schema.safeParse(valor);
    if (r.success) return r.data;
    throw new BadRequestException({
      code: 'datos_invalidos',
      detail: 'Revisa los campos marcados.',
      errores: r.error.issues.map((i) => ({ campo: i.path.join('.'), mensaje: i.message })),
    });
  }
}
