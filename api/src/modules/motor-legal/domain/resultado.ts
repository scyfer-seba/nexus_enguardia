/**
 * Result mínimo para el dominio del motor legal: distingue "resolvió" de
 * "no resolvió, y por qué" sin recurrir a excepciones para el flujo normal
 * (que aquí incluye "la regla existe pero aún no está aprobada").
 *
 * El proyecto no traía un tipo así; se mantiene local a este módulo y en
 * español, sin librería.
 */
export type Resultado<T, E> = { ok: true; valor: T } | { ok: false; error: E };

export const exito = <T>(valor: T): Resultado<T, never> => ({ ok: true, valor });
export const fallo = <E>(error: E): Resultado<never, E> => ({ ok: false, error });
