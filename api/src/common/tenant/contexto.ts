import { AsyncLocalStorage } from 'node:async_hooks';

export interface ContextoPeticion {
  tenantId: string;
  usuarioId: string;
  permisos: Set<string>;
  ip?: string;
  userAgent?: string;
  requestId: string;
}

/**
 * El contexto viaja por AsyncLocalStorage en lugar de pasarse como parámetro
 * a cada método. Evita que un repositorio "olvide" el tenant y permite que el
 * interceptor de auditoría sepa quién actúa sin ensuciar la firma de todos
 * los casos de uso.
 */
export const contextoPeticion = new AsyncLocalStorage<ContextoPeticion>();

export function contextoActual(): ContextoPeticion {
  const ctx = contextoPeticion.getStore();
  if (!ctx) throw new Error('Sin contexto de petición: revisa el orden de los middlewares');
  return ctx;
}
