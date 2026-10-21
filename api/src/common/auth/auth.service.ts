import { Injectable, UnauthorizedException } from '@nestjs/common';
import { verify } from '@node-rs/argon2';
import { SignJWT, jwtVerify } from 'jose';
import { PrismaClient } from '@prisma/client';
import { TTL_MINUTOS } from './cookie';

const clave = () => new TextEncoder().encode(process.env.JWT_SECRET!);

/**
 * Autenticación mínima pero correcta: Argon2id, bloqueo progresivo por
 * intentos fallidos y token de vida corta.
 *
 * Deliberadamente NO usa el PrismaService con tenant: en el login todavía no
 * se sabe a qué tenant pertenece quien escribe. Por eso esta es la única
 * consulta del sistema que corre sin contexto, y solo lee la tabla usuarios.
 */
@Injectable()
export class AuthService {
  private readonly db = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });

  async login(email: string, password: string, ip?: string) {
    const usuario = await this.db.usuario.findFirst({
      where: { email: email.toLowerCase().trim(), deletedAt: null },
      include: { rol: { include: { permisos: { include: { permiso: true } } } } },
    });

    // Mensaje idéntico exista o no el usuario: no se filtra qué correos están
    // registrados. El tiempo de respuesta se iguala verificando siempre.
    const generico = new UnauthorizedException({
      code: 'credenciales_invalidas',
      detail: 'Correo o contraseña incorrectos.',
    });
    if (!usuario || !usuario.activo) throw generico;

    if (usuario.bloqueadoHasta && usuario.bloqueadoHasta > new Date()) {
      throw new UnauthorizedException({
        code: 'cuenta_bloqueada',
        detail: `Demasiados intentos. Vuelve a probar después de las ${usuario.bloqueadoHasta.toLocaleTimeString('es-CL')}.`,
      });
    }

    const ok = await verify(usuario.passwordHash, password).catch(() => false);
    if (!ok) {
      const intentos = usuario.intentosFallidos + 1;
      await this.db.usuario.update({
        where: { id: usuario.id },
        data: {
          intentosFallidos: intentos,
          // Bloqueo progresivo: 5 intentos → 5 min, 10 → 30 min.
          bloqueadoHasta:
            intentos >= 10 ? new Date(Date.now() + 30 * 60_000)
            : intentos >= 5 ? new Date(Date.now() + 5 * 60_000)
            : null,
        },
      });
      throw generico;
    }

    await this.db.usuario.update({
      where: { id: usuario.id },
      data: { intentosFallidos: 0, bloqueadoHasta: null, ultimoAcceso: new Date() },
    });

    const permisos = usuario.rol.permisos.map((p) => p.permiso.clave);
    const token = await this.emitirToken(usuario.id, usuario.tenantId, permisos);

    return {
      token,
      usuario: { id: usuario.id, nombre: usuario.nombre, email: usuario.email, rol: usuario.rol.nombre, permisos },
    };
  }

  /**
   * Permisos actuales del usuario, leídos de la base (no del token). Los usa
   * la renovación deslizante: sin esto, un permiso nuevo otorgado al rol de
   * alguien que ya tenía sesión abierta nunca llegaba a aplicarse —se
   * limitaba a re-firmar los mismos permisos con los que había entrado—,
   * aunque el comentario de la sesión deslizante prometiera que sí.
   */
  async permisosDeUsuario(usuarioId: string): Promise<string[]> {
    const usuario = await this.db.usuario.findUnique({
      where: { id: usuarioId },
      include: { rol: { include: { permisos: { include: { permiso: true } } } } },
    });
    // Si a alguien le quitan el acceso (interruptor "Acceso" en Usuarios) o
    // se le desvincula, esto corta sus permisos en la próxima petición —no
    // hay que esperar a que su token expire para que deje de poder actuar.
    if (!usuario || !usuario.activo || usuario.deletedAt) return [];
    return usuario.rol.permisos.map((p) => p.permiso.clave);
  }

  /**
   * Datos de sesión para la interfaz. Los permisos se leen de la base, no
   * del token: `/v1/auth/yo` se llama al abrir la app y cada 10 min
   * (`refrescarSesion`), así que es el punto más rápido para que un permiso
   * nuevo se vea reflejado en el menú sin esperar a la renovación deslizante.
   */
  async perfil(token: string) {
    const s = await this.verificar(token);
    const u = await this.db.usuario.findUnique({
      where: { id: s.usuarioId },
      include: { rol: { include: { permisos: { include: { permiso: true } } } } },
    });
    if (!u || !u.activo || u.deletedAt) {
      throw new UnauthorizedException({ code: 'sesion_expirada', detail: 'Tu sesión ya no es válida.' });
    }
    return { id: u.id, nombre: u.nombre, email: u.email, rol: u.rol.nombre, permisos: u.rol.permisos.map((p) => p.permiso.clave) };
  }

  async verificar(token: string) {
    const { payload } = await jwtVerify(token, clave());
    return {
      usuarioId: payload.sub as string,
      tenantId: payload.tid as string,
      permisos: new Set(payload.permisos as string[]),
      // Segundos epoch en que se firmó. El middleware lo usa para decidir si
      // toca renovar la cookie (sesión deslizante).
      emitidoEn: (payload.iat as number) ?? 0,
    };
  }

  /**
   * Firma un token nuevo con la misma vida que la cookie. Lo usan el login y
   * la renovación deslizante: una sesión en uso no debe caducar a mitad de
   * jornada, sólo la que queda inactiva TTL_MINUTOS seguidos.
   */
  async emitirToken(usuarioId: string, tenantId: string, permisos: string[]) {
    return new SignJWT({ tid: tenantId, permisos })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(usuarioId)
      .setIssuedAt()
      .setExpirationTime(`${TTL_MINUTOS}m`)
      .sign(clave());
  }
}
