/**
 * Capa de datos del frontend.
 *
 * Es la costura entre la interfaz y la API. La pantalla no sabe que existe
 * HTTP: sigue leyendo los mismos arreglos que antes, solo que ahora se llenan
 * con lo que responde el servidor. Ese adaptador es lo que permitio conectar
 * la aplicacion sin reescribir ni un componente.
 *
 * Cuando el volumen lo pida, esto es lo que hay que cambiar: en vez de cargar
 * el archivo completo al arrancar, cada pantalla pedira su pagina. La
 * interfaz no se entera.
 */

const BASE = '/api';

async function pedir(ruta, opciones = {}) {
  const r = await fetch(BASE + ruta, {
    ...opciones,
    credentials: 'include',
    // Nunca servir una respuesta de sesion/datos desde la cache del navegador:
    // `/v1/auth/yo` cacheado devolveria permisos viejos y el menu se descuadra.
    cache: 'no-store',
    headers: opciones.body instanceof FormData
      ? opciones.headers
      : { 'Content-Type': 'application/json', ...(opciones.headers ?? {}) },
  });
  if (r.status === 401) {
    sesion.usuario = null;
    // Aviso a la aplicacion para que vuelva a la pantalla de acceso. Sin esto,
    // el 401 solo vaciaba `sesion.usuario` y la interfaz seguia "dentro" pero
    // sin permisos, con lo que `construirNav` escondia media barra lateral.
    manejadorSesionPerdida?.();
    throw Object.assign(new Error('Tu sesion expiro. Vuelve a entrar.'), { code: 'sesion_expirada' });
  }
  const cuerpo = await r.json().catch(() => ({}));
  if (!r.ok) {
    // El 400 de Zod trae los errores por campo; se propagan tal cual para que
    // el formulario pueda marcarlos en vez de mostrar un mensaje generico.
    throw Object.assign(new Error(cuerpo.detail ?? 'No se pudo completar la operacion'), cuerpo);
  }
  return cuerpo;
}

export const sesion = { usuario: null };

/**
 * La aplicacion registra aqui que hacer cuando una peticion devuelve 401
 * (sesion caducada). Se llama una sola vez por caida: lleva a la pantalla de
 * acceso en vez de dejar la interfaz a medias.
 */
let manejadorSesionPerdida = null;
export const alPerderSesion = (fn) => { manejadorSesionPerdida = fn; };

/**
 * Ping de sesion. Cada llamada autenticada renueva la cookie deslizante en el
 * servidor, asi que llamando a esto cada pocos minutos una pestaña abierta
 * pero inactiva no caduca (era lo que hacia desaparecer modulos del menu tras
 * un rato quieto). Silencioso: si algo falla, el proximo 401 real ya avisa.
 */
export const refrescarSesion = () =>
  api.yo().then((u) => { if (u?.permisos?.length) sesion.usuario = u; return u; }).catch(() => null);

/** Maximo que admite `listarDocumentosSchema` en el servidor. */
export const TOPE_DOCUMENTOS = 20000;

/**
 * Tope por archivo. Debe coincidir con TAMANO_MAXIMO_BYTES de
 * packages/domain/documentos.schema.ts, que es quien manda: esto solo evita
 * subir 40 MB para que el servidor los rechace al final.
 */
export const TAMANO_MAXIMO_BYTES = 4 * 1024 * 1024;
export const TAMANO_MAXIMO_LEGIBLE = '4 MB';

/** Devuelve el motivo del rechazo, o null si el archivo sirve. */
const FORMATOS = {
  'application/pdf': 'PDF', 'image/jpeg': 'JPG', 'image/png': 'PNG',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word', 'application/msword': 'Word',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'Excel', 'application/vnd.ms-excel': 'Excel',
};
export function motivoRechazo(archivo) {
  if (!Object.keys(FORMATOS).includes(archivo.type)) {
    return `${archivo.name}: solo se admiten PDF, JPG, PNG, Word o Excel`;
  }
  if (archivo.size > TAMANO_MAXIMO_BYTES) {
    return `${archivo.name} pesa ${(archivo.size / 1024 / 1024).toFixed(1)} MB y el maximo es ${TAMANO_MAXIMO_LEGIBLE}`;
  }
  if (archivo.size === 0) return `${archivo.name} esta vacio`;
  return null;
}

/** ¿El usuario de esta sesion tiene el permiso? La autorizacion real la
 *  decide el servidor; esto solo evita mostrar botones que daran 403. */
export const puede = (permiso) => !!sesion.usuario?.permisos?.includes(permiso);

export const api = {
  login: (email, password) =>
    pedir('/v1/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  logout: () => pedir('/v1/auth/logout', { method: 'POST' }),
  yo: () => pedir('/v1/auth/yo'),

  catalogos: () => pedir('/v1/catalogos'),
  personal: () => pedir('/v1/personal?limite=500'),
  panel: () => pedir('/v1/panel'),
  bitacora: (filtros = {}) => pedir('/v1/bitacora?' + new URLSearchParams(limpiar(filtros))),
  buscar: (q) => pedir('/v1/buscar?' + new URLSearchParams({ q })),

  /**
   * TOPE CONOCIDO: 2.000 documentos, que es el maximo que admite el esquema.
   *
   * La aplicacion carga todo el archivo al arrancar y filtra en memoria. Con
   * una dotacion pequena va sobrado; a partir de unos 280 trabajadores con 7
   * documentos cada uno se alcanza el tope y las pantallas empiezan a mostrar
   * SOLO los 2.000 primeros, sin avisar. `cargarTodo` compara lo recibido con
   * el tope y deja constancia en `DOCUMENTOS.truncado` para que la interfaz
   * pueda advertirlo. La solucion de fondo es paginar por pantalla.
   */
  documentos: (filtros = {}) =>
    pedir('/v1/documentos?' + new URLSearchParams({ limite: TOPE_DOCUMENTOS, ...limpiar(filtros) })),
  documento: (id) => pedir('/v1/documentos/' + id),
  descarga: (id, version) =>
    pedir('/v1/documentos/' + id + '/descarga' + (version ? '?version=' + version : '')),
  registrarDocumento: (datos) => pedir('/v1/documentos', { method: 'POST', body: JSON.stringify(datos) }),
  subidaDeVersion: (id, mime, tamanoBytes) =>
    pedir('/v1/documentos/' + id + '/subida', { method: 'POST', body: JSON.stringify({ mime, tamanoBytes }) }),
  confirmarVersion: (id, datos) =>
    pedir('/v1/documentos/' + id + '/versiones', { method: 'POST', body: JSON.stringify(datos) }),
  favorito: (id, favorito) =>
    pedir('/v1/documentos/' + id + '/favorito', { method: 'PATCH', body: JSON.stringify({ favorito }) }),
  comentar: (id, texto) =>
    pedir('/v1/documentos/' + id + '/comentarios', { method: 'POST', body: JSON.stringify({ texto }) }),
  eliminarDocumento: (id) => pedir('/v1/documentos/' + id, { method: 'DELETE' }),

  crearTrabajador: (datos) => pedir('/v1/personal', { method: 'POST', body: JSON.stringify(datos) }),
  editarTrabajador: (id, datos) =>
    pedir('/v1/personal/' + id, { method: 'PATCH', body: JSON.stringify(datos) }),
  historial: (id) => pedir('/v1/personal/' + id + '/historial'),
  revelarCuenta: (id) => pedir('/v1/personal/' + id + '/cuenta', { method: 'POST' }),

  crearInstalacion: (d) => pedir('/v1/instalaciones', { method: 'POST', body: JSON.stringify(d) }),
  editarInstalacion: (id, d) => pedir('/v1/instalaciones/' + id, { method: 'PATCH', body: JSON.stringify(d) }),
  eliminarInstalacion: (id) => pedir('/v1/instalaciones/' + id, { method: 'DELETE' }),
  crearCargo: (d) => pedir('/v1/cargos', { method: 'POST', body: JSON.stringify(d) }),
  editarCargo: (id, d) => pedir('/v1/cargos/' + id, { method: 'PATCH', body: JSON.stringify(d) }),
  crearTipo: (d) => pedir('/v1/tipos-documento', { method: 'POST', body: JSON.stringify(d) }),
  editarTipo: (id, d) => pedir('/v1/tipos-documento/' + id, { method: 'PATCH', body: JSON.stringify(d) }),
  eliminarTipo: (id) => pedir('/v1/tipos-documento/' + id, { method: 'DELETE' }),

  roles: () => pedir('/v1/roles'),
  crearRol: (d) => pedir('/v1/roles', { method: 'POST', body: JSON.stringify(d) }),
  fijarPermisos: (id, permisos) =>
    pedir('/v1/roles/' + id + '/permisos', { method: 'PUT', body: JSON.stringify({ permisos }) }),
  usuarios: () => pedir('/v1/usuarios'),
  crearUsuario: (d) => pedir('/v1/usuarios', { method: 'POST', body: JSON.stringify(d) }),
  editarUsuario: (id, d) => pedir('/v1/usuarios/' + id, { method: 'PATCH', body: JSON.stringify(d) }),
  cambiarClaveUsuario: (id, password) =>
    pedir('/v1/usuarios/' + id + '/clave', { method: 'POST', body: JSON.stringify({ password }) }),

  configuracion: () => pedir('/v1/configuracion'),
  guardarConfiguracion: (d) => pedir('/v1/configuracion', { method: 'PUT', body: JSON.stringify(d) }),
  almacenamiento: () => pedir('/v1/almacenamiento'),
  fijarAlmacenamiento: (d) => pedir('/v1/almacenamiento', { method: 'PUT', body: JSON.stringify(d) }),
  subirLogo: (d) => pedir('/v1/configuracion/logo', { method: 'PUT', body: JSON.stringify(d) }),

  // ─── Guardia Core: sistema de gestión (SGI) ────────────────────────────
  sgi: (filtros = {}) => pedir('/v1/sgi?' + new URLSearchParams(limpiar(filtros))),
  sgiDetalle: (id) => pedir('/v1/sgi/' + id),
  sgiProcesos: () => pedir('/v1/sgi/procesos'),
  crearProcesoSgi: (d) => pedir('/v1/sgi/procesos', { method: 'POST', body: JSON.stringify(d) }),
  renombrarProcesoSgi: (id, nombre) =>
    pedir('/v1/sgi/procesos/' + id, { method: 'PATCH', body: JSON.stringify({ nombre }) }),
  eliminarProcesoSgi: (id) => pedir('/v1/sgi/procesos/' + id, { method: 'DELETE' }),
  eliminarSgi: (id) => pedir('/v1/sgi/' + id, { method: 'DELETE' }),
  siguienteCorrelativoSgi: () => pedir('/v1/sgi/siguiente-correlativo'),
  crearDocumentoSgi: (d) => pedir('/v1/sgi', { method: 'POST', body: JSON.stringify(d) }),
  transicionSgi: (id, destino) => pedir('/v1/sgi/' + id + '/transicion', { method: 'POST', body: JSON.stringify({ destino }) }),
  aprobarSgi: (id) => pedir('/v1/sgi/' + id + '/aprobar', { method: 'POST' }),
  publicarSgi: (id) => pedir('/v1/sgi/' + id + '/publicar', { method: 'POST' }),
  obsoletizarSgi: (id) => pedir('/v1/sgi/' + id + '/obsoletizar', { method: 'POST' }),
  subirArchivoSgi: (id, d) => pedir('/v1/sgi/' + id + '/archivo', { method: 'POST', body: JSON.stringify(d) }),
  descargarArchivoSgi: (id) => pedir('/v1/sgi/' + id + '/archivo'),

  // ─── Guardia Core: auditorías ─────────────────────────────────────────
  auditorias: (filtros = {}) => pedir('/v1/auditorias?' + new URLSearchParams(limpiar(filtros))),
  auditoria: (id) => pedir('/v1/auditorias/' + id),
  crearAuditoria: (d) => pedir('/v1/auditorias', { method: 'POST', body: JSON.stringify(d) }),
  crearProcesoAuditoriaSgi: (d) => pedir('/v1/auditorias/proceso-sgi', { method: 'POST', body: JSON.stringify(d) }),
  fijarRequisito: (id, d) => pedir('/v1/auditorias/' + id + '/requisitos', { method: 'POST', body: JSON.stringify(d) }),
  aprobarRequisito: (audId, reqId) =>
    pedir('/v1/auditorias/' + audId + '/requisitos/' + reqId + '/aprobar', { method: 'POST' }),
  eliminarAuditoria: (id) => pedir('/v1/auditorias/' + id, { method: 'DELETE' }),
  cerrarAuditoria: (id) => pedir('/v1/auditorias/' + id + '/cerrar', { method: 'POST' }),

  // ─── Guardia Core: generador ─────────────────────────────────────────
  plantillas: () => pedir('/v1/generador/plantillas'),
  crearPlantilla: (d) => pedir('/v1/generador/plantillas', { method: 'POST', body: JSON.stringify(d) }),
  subirVersionPlantilla: (id, d) =>
    pedir('/v1/generador/plantillas/' + id + '/versiones', { method: 'POST', body: JSON.stringify(d) }),
  componerPlantilla: (id, d) =>
    pedir('/v1/generador/plantillas/' + id + '/componer', { method: 'POST', body: JSON.stringify(d) }),
  generar: (d) => pedir('/v1/generador', { method: 'POST', body: JSON.stringify(d) }),
  emitirGenerado: (id) => pedir('/v1/generador/' + id + '/emitir', { method: 'POST' }),

  // ─── Guardia Core: reportes ──────────────────────────────────────────
  reportesCatalogo: () => pedir('/v1/reportes/catalogo'),
  reporte: (codigo, filtros = {}) => pedir('/v1/reportes/' + codigo + '?' + new URLSearchParams(limpiar(filtros))),

  // ─── Liquidaciones de sueldo (independiente de documentos) ────────────
  lotesLiquidacion: () => pedir('/v1/liquidaciones'),
  crearLoteLiquidacion: (d) => pedir('/v1/liquidaciones', { method: 'POST', body: JSON.stringify(d) }),
  loteLiquidacion: (id) => pedir('/v1/liquidaciones/' + id),
  eliminarLoteLiquidacion: (id) => pedir('/v1/liquidaciones/' + id, { method: 'DELETE' }),
  renombrarLoteLiquidacion: (id, nombre) =>
    pedir('/v1/liquidaciones/' + id, { method: 'PATCH', body: JSON.stringify({ nombre }) }),
  subirArchivoLiquidacion: (loteId, d) =>
    pedir('/v1/liquidaciones/' + loteId + '/archivos', { method: 'POST', body: JSON.stringify(d) }),
  descargarArchivoLiquidacion: (loteId, archivoId) =>
    pedir('/v1/liquidaciones/' + loteId + '/archivos/' + archivoId),
  eliminarArchivoLiquidacion: (loteId, archivoId) =>
    pedir('/v1/liquidaciones/' + loteId + '/archivos/' + archivoId, { method: 'DELETE' }),

  // ─── Pronexo: lista de trabajo independiente, cargada a mano ──────────
  pronexo: (filtros = {}) => pedir('/v1/pronexo?' + new URLSearchParams(limpiar(filtros))),
  pronexoResumen: () => pedir('/v1/pronexo/resumen'),
  pronexoCrear: (d) => pedir('/v1/pronexo', { method: 'POST', body: JSON.stringify(d) }),
  pronexoActualizar: (id, d) => pedir('/v1/pronexo/' + id, { method: 'PATCH', body: JSON.stringify(d) }),
  pronexoEliminar: (id) => pedir('/v1/pronexo/' + id, { method: 'DELETE' }),
};

/** Quita vacios: `new URLSearchParams` convertiria undefined en la cadena "undefined". */
const limpiar = (o) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));

/* ── RUT ─────────────────────────────────────────────────────────────────
   Copia deliberada de packages/domain/rut.ts. El frontend es JavaScript y
   no puede importar el modulo TypeScript de la API; si cambia la regla, hay
   que cambiarla en los dos sitios. Es la unica duplicacion del proyecto y
   esta aqui para que el formulario avise antes de enviar, no para sustituir
   la validacion del servidor, que sigue siendo la que manda. */

export function digitoVerificador(cuerpo) {
  let suma = 0, mult = 2;
  for (const c of String(cuerpo).split('').reverse()) {
    suma += Number(c) * mult;
    mult = mult === 7 ? 2 : mult + 1;
  }
  const r = 11 - (suma % 11);
  return r === 11 ? '0' : r === 10 ? 'K' : String(r);
}

export function rutValido(entrada) {
  const limpio = String(entrada ?? '').toUpperCase().replace(/[^0-9K]/g, '');
  if (limpio.length < 2) return false;
  const cuerpo = limpio.slice(0, -1);
  return /^\d+$/.test(cuerpo) && limpio.slice(-1) === digitoVerificador(cuerpo);
}

export function formatearRut(entrada) {
  const limpio = String(entrada ?? '').toUpperCase().replace(/[^0-9K]/g, '');
  if (limpio.length < 2) return limpio;
  const cuerpo = limpio.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${cuerpo}-${limpio.slice(-1)}`;
}

/* ── Almacenes ───────────────────────────────────────────────────────────
   Se exportan como arreglos que se llenan EN SITIO (nunca se reasignan),
   para que los modulos que ya los importaron sigan viendo el mismo objeto. */

export const INSTALACIONES = [];
export const CARGOS = [];
export const TIPOS_DOC = [];
export const TIPO = {};
export const CLAVE_TIPO = {};   // clave legible -> id, para filtrar por tipo
export const TRABAJADORES = [];
export const DOCUMENTOS = [];
export const USUARIOS = [];
export const BITACORA = [];
export const ENTIDADES_BITACORA = [];
export const ROLES = [];
export const GRUPOS_PERMISO = [];
export const PANEL = { estados: {}, tramos: [], cumplimiento: [], dotacion: {}, faltantes: [] };
export const CONFIG = { empresa: {}, seguridad: {}, resumen: {} };

const reemplazar = (arr, nuevos) => { arr.length = 0; arr.push(...nuevos); };
const vaciar = (obj) => { Object.keys(obj).forEach((k) => delete obj[k]); };
const soloFecha = (v) => (v ? String(v).slice(0, 10) : null);

const ESTADO_TRABAJADOR = {
  ACTIVO: 'Activo',
  LICENCIA: 'Licencia médica',
  FINIQUITADO: 'Finiquitado',
};

/** Carga todo lo que la aplicacion necesita para funcionar. */
export async function cargarTodo() {
  // `yo` decide la sesión y los permisos, pero catálogos/personal/documentos/
  // panel no dependen de él: se disparan EN PARALELO con `yo` para ahorrar una
  // vuelta de red al abrir. Sólo las tres consultas que dependen de permisos
  // esperan a saber `yo`.
  const pYo = api.yo();
  const pBase = Promise.all([api.catalogos(), api.personal(), api.documentos(), api.panel()]);

  const yo = await pYo;
  // Salvaguarda: una respuesta 200 sin permisos (token raro, sesion a medias)
  // no debe dejar la interfaz "dentro" con medio menu — se trata como caducada
  // y la aplicacion vuelve a la pantalla de acceso.
  if (!yo || !Array.isArray(yo.permisos) || yo.permisos.length === 0) {
    sesion.usuario = null;
    pBase.catch(() => {}); // ya no se usa; evita "unhandled rejection"
    manejadorSesionPerdida?.();
    throw Object.assign(new Error('Tu sesion expiro. Vuelve a entrar.'), { code: 'sesion_expirada' });
  }
  sesion.usuario = yo;

  const [[cat, per, doc, panel], [bit, rol, cfg]] = await Promise.all([
    pBase,
    Promise.all([
      // Estas tres dependen de permisos que no todos los roles tienen. Un 403
      // no debe impedir que entre un supervisor: se degrada a vacio y la
      // pantalla correspondiente muestra el aviso.
      puede('adm.bitacora') ? api.bitacora().catch(vacio) : Promise.resolve(vacio()),
      puede('adm.roles') ? api.roles().catch(vacio) : Promise.resolve(vacio()),
      puede('adm.config') ? api.configuracion().catch(vacio) : Promise.resolve(vacio()),
    ]),
  ]);

  reemplazar(INSTALACIONES, (cat.instalaciones ?? []).map((i) => ({
    id: i.id, nombre: i.nombre, cliente: i.cliente ?? '-', comuna: i.comuna ?? '',
    direccion: i.direccion ?? '', turnos: i.turnos ?? '-',
    administrativa: i.administrativa ?? false,
  })));

  reemplazar(CARGOS, (cat.cargos ?? []).map((c) => ({
    id: c.id, nombre: c.nombre, familia: c.familia ?? '-',
    os10: c.requiereOs10,
    tiposObligatorios: c.tiposObligatorios ?? [],
  })));

  reemplazar(TIPOS_DOC, (cat.tipos ?? []).map((t) => ({
    id: t.id, clave: t.clave, nombre: t.nombre, categoria: t.categoria,
    vence: t.requiereVencimiento, venceOpcional: t.vencimientoOpcional ?? false, critico: t.critico,
    alerta: t.diasAlerta?.[0] ?? 30, diasAlerta: t.diasAlerta ?? [],
    instalacionesSolicitan: t.instalacionesSolicitan ?? [],
  })));
  // Dos indices: por id (lo que traen los documentos) y por clave (lo que
  // usan las pantallas para decir "esto es la vista de contratos").
  vaciar(TIPO); vaciar(CLAVE_TIPO);
  TIPOS_DOC.forEach((t) => { TIPO[t.id] = t; CLAVE_TIPO[t.clave] = t.id; });

  reemplazar(USUARIOS, (cat.usuarios ?? []).map((u) => ({
    id: u.id, nombre: u.nombre, email: u.email, rol: u.rol, activo: u.activo,
    ultimo: u.ultimoAcceso ? new Date(u.ultimoAcceso).toLocaleString('es-CL') : 'Nunca',
  })));

  reemplazar(TRABAJADORES, (per.filas ?? []).map((t) => ({
    id: t.id, rut: t.rut, nombres: capitalizar(t.nombres), apellidos: capitalizar(t.apellidos),
    iniciales: (t.nombres?.[0] ?? '') + (t.apellidos?.[0] ?? ''),
    cargoId: t.cargoId, instalacionId: t.instalacionId, supervisorId: t.supervisorId,
    cargoNombre: t.cargo ?? '-', instalacionNombre: t.instalacion ?? '-',
    supervisor: t.supervisor ? capitalizar(t.supervisor) : 'Sin supervisor asignado',
    ingreso: soloFecha(t.fechaIngreso), termino: soloFecha(t.fechaTermino),
    nacimiento: soloFecha(t.fechaNacimiento),
    estado: ESTADO_TRABAJADOR[t.estado] ?? t.estado,
    estadoApi: t.estado,
    direccion: t.direccion ?? '', comuna: t.comuna ?? '',
    email: t.email ?? '', telefono: t.telefono ?? '',
    afp: t.afp ?? '-', salud: t.salud ?? '-', banco: t.banco ?? '-',
    tipoCuenta: t.tipoCuenta ?? '-',
    observaciones: t.observaciones ?? '',
    docsTotal: t.docsTotal, docsVencidos: t.docsVencidos, docsProximos: t.docsProximos,
  })));

  reemplazar(DOCUMENTOS, (doc.filas ?? []).map((d) => ({
    id: d.id, trabajadorId: d.trabajador.id, tipoId: d.tipo.id, clave: d.tipo.clave,
    nombre: d.nombre, categoria: d.tipo.categoria,
    emision: soloFecha(d.fechaEmision), vencimiento: soloFecha(d.fechaVencimiento),
    responsable: d.responsable ?? 'Sin responsable', version: d.versionActual,
    favorito: d.favorito,
  })));

  // Si se alcanzo el tope, el archivo esta incompleto en pantalla. Se marca
  // para que las vistas puedan decirlo en vez de mentir por omision.
  DOCUMENTOS.truncado = (doc.filas ?? []).length >= TOPE_DOCUMENTOS;

  Object.assign(PANEL, panel);

  reemplazar(BITACORA, (bit.filas ?? []).map(normalizarBitacora));
  reemplazar(ENTIDADES_BITACORA, bit.entidades ?? []);

  reemplazar(ROLES, rol.roles ?? []);
  reemplazar(GRUPOS_PERMISO, rol.permisos ?? []);

  if (cfg.empresa) Object.assign(CONFIG, cfg);
}

const vacio = () => ({ filas: [], entidades: [], roles: [], permisos: [] });

/** Nombres legibles de módulo, alineados con ETIQUETA_ENTIDAD de App.jsx. */
const MODULO_BITACORA = {
  documentos: 'un documento', personal: 'la ficha', usuarios: 'un usuario',
  roles: 'un rol', instalaciones: 'una instalación', cargos: 'un cargo',
  'tipos-documento': 'un tipo de documento', configuracion: 'la configuración',
  sgi: 'un documento del SGI', auditorias: 'una auditoría',
  generador: 'un documento generado',
};
const VERBO_BITACORA = (accion = '') => {
  const m = accion.split(' ')[0];
  if (m === 'POST') return 'creó';
  if (m === 'PATCH' || m === 'PUT') return 'modificó';
  if (m === 'DELETE') return 'eliminó';
  return 'operó sobre';
};

/**
 * Rutas con frase propia: el genérico por módulo decía "creó liquidaciones" o
 * "creó un documento del SGI" al crear un sistema. `d` = cuerpo guardado.
 */
const cita = (s) => (s ? ` «${s}»` : '');
const FRASES_BITACORA = {
  'POST /v1/liquidaciones': (d) => `creó el lote de liquidaciones${cita(d.nombre)}`,
  'PATCH /v1/liquidaciones/:id': (d) => `renombró un lote de liquidaciones${d.nombre ? ` a «${d.nombre}»` : ''}`,
  'DELETE /v1/liquidaciones/:id': () => 'eliminó un lote de liquidaciones',
  'POST /v1/liquidaciones/:id/archivos': (d) => `cargó la liquidación${cita(d.nombre)}`,
  'DELETE /v1/liquidaciones/:id/archivos/:archivoId': () => 'eliminó un archivo de liquidaciones',
  'POST /v1/sgi/procesos': (d) => `creó el sistema${cita([d.codigo, d.nombre].filter(Boolean).join(' · '))}`,
  'PATCH /v1/sgi/procesos/:id': (d) => `renombró un sistema del SGI${d.nombre ? ` a «${d.nombre}»` : ''}`,
  'DELETE /v1/sgi/procesos/:id': () => 'eliminó un sistema del SGI',
  'POST /v1/sgi': (d) => `creó el documento del SGI${cita(d.titulo)}`,
  'POST /v1/sgi/:id/archivo': (d) => `cargó el archivo${cita(d.nombre)} de un documento del SGI`,
  'POST /v1/sgi/:id/aprobar': () => 'aprobó un documento del SGI',
  'POST /v1/sgi/:id/publicar': () => 'puso en vigencia un documento del SGI',
  'POST /v1/sgi/:id/obsoletizar': () => 'declaró obsoleto un documento del SGI',
  'POST /v1/sgi/:id/transicion': (d) => `cambió el estado de un documento del SGI${d.destino ? ` a ${d.destino.replace(/_/g, ' ')}` : ''}`,
};

/** "Tal persona modificó la ficha de Tal trabajador". */
function fraseBitacora(b) {
  const usuario = b.usuario ?? 'Sistema';
  const propia = FRASES_BITACORA[b.accion];
  if (propia) return `${usuario} ${propia(b.datosDespues ?? {})}`;
  const verbo = VERBO_BITACORA(b.accion);
  const modulo = MODULO_BITACORA[b.entidad] ?? (b.entidad ?? 'un registro');
  let objeto = '';
  if (b.entidadId) {
    const t = TRABAJADORES.find((x) => x.id === b.entidadId);
    if (t) objeto = ` de ${t.nombres} ${t.apellidos}`;
    else {
      const d = DOCUMENTOS.find((x) => x.id === b.entidadId);
      if (d) {
        const tr = TRABAJADORES.find((x) => x.id === d.trabajadorId);
        objeto = ` (${TIPO[d.tipoId]?.nombre ?? d.nombre}${tr ? ` de ${tr.nombres} ${tr.apellidos}` : ''})`;
      }
    }
  }
  return `${usuario} ${verbo} ${modulo}${objeto}`;
}

export const normalizarBitacora = (b) => ({
  id: b.id,
  fecha: new Date(b.createdAt),
  hora: new Date(b.createdAt).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' }),
  dia: new Date(b.createdAt).toLocaleDateString('es-CL'),
  usuario: b.usuario ?? 'Sistema',
  accion: b.accion,
  frase: fraseBitacora(b),
  entidad: b.entidad ?? 'desconocida',
  entidadId: b.entidadId,
  ip: b.ip ?? '',
  // Rojo para lo destructivo, que es lo que hay que poder encontrar rapido.
  rojo: /^DELETE/.test(b.accion ?? ''),
});

/** Recarga solo la bitacora, con filtros del servidor. */
export async function recargarBitacora(filtros) {
  const r = await api.bitacora(filtros);
  reemplazar(BITACORA, (r.filas ?? []).map(normalizarBitacora));
  reemplazar(ENTIDADES_BITACORA, r.entidades ?? []);
  return BITACORA;
}

/**
 * Carga de un documento nuevo, en los tres tiempos que exige el diseno:
 *   1. la API registra el documento y firma una URL de subida;
 *   2. el archivo va directo al bucket, sin pasar por el servidor;
 *   3. la API confirma y crea la version.
 * Si el paso 2 falla, el documento queda registrado sin archivo, que es
 * recuperable; lo contrario —archivo huerfano en el bucket— no lo seria.
 */
export async function subirDocumento({ archivo, trabajadorId, tipoDocumentoId, fechaEmision, fechaVencimiento, responsableId }) {
  const tipo = TIPO[tipoDocumentoId];
  const trabajador = TRABAJADORES.find((t) => t.id === trabajadorId);

  const registro = await api.registrarDocumento({
    trabajadorId,
    tipoDocumentoId,
    nombre: `${tipo?.nombre ?? 'Documento'} - ${trabajador?.nombres ?? ''} ${(trabajador?.apellidos ?? '').split(' ')[0]}`.trim(),
    fechaEmision: fechaEmision || undefined,
    fechaVencimiento: fechaVencimiento || undefined,
    responsableId: responsableId || undefined,
    mime: archivo.type,
    tamanoBytes: archivo.size,
    metadatos: { nombreOriginal: archivo.name },
  });

  await subirAlBucket(registro.subida.url, archivo);

  await api.confirmarVersion(registro.documentoId, {
    clave: registro.subida.clave,
    nota: 'Carga desde la plataforma',
  });

  return registro.documentoId;
}

/**
 * Version nueva de un documento que ya existe.
 *
 * Es el mismo baile de tres pasos, pero la clave la reserva el servidor con
 * el numero de version: el archivo anterior nunca se sobrescribe. Si se pasa
 * `nuevoVencimiento`, la API descarta las alertas viejas y reprograma.
 */
export async function subirVersion(documentoId, archivo, { nuevoVencimiento, nota } = {}) {
  const subida = await api.subidaDeVersion(documentoId, archivo.type, archivo.size);
  await subirAlBucket(subida.url, archivo);
  return api.confirmarVersion(documentoId, {
    clave: subida.clave,
    nuevoVencimiento: nuevoVencimiento || undefined,
    nota: nota || `Version ${subida.version} cargada desde la plataforma`,
  });
}

async function subirAlBucket(url, archivo) {
  const r = await fetch(url, {
    method: 'PUT',
    body: archivo,
    headers: { 'Content-Type': archivo.type },
  });
  if (!r.ok) {
    throw new Error(`El archivo no se pudo subir al almacen (${r.status}). El registro quedo sin archivo.`);
  }
}

/** Descarga un informe CSV de la API con los filtros que tenga la pantalla. */
export async function exportarCsv(ruta, filtros = {}, nombre = 'informe') {
  const r = await fetch(`${BASE}${ruta}?` + new URLSearchParams(limpiar(filtros)), {
    credentials: 'include',
  });
  if (!r.ok) throw new Error('No se pudo generar el informe');
  const blob = await r.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${nombre}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Abre el archivo con una URL firmada de 5 minutos.
 *
 * FALLO ORIGINAL: se abria la pestana ANTES de saber si habia archivo. Los
 * documentos de la semilla apuntan a objetos que nunca se subieron a MinIO,
 * asi que el navegador se quedaba en una pestana en blanco —o mostrando un
 * XML de error de S3— sin ninguna explicacion. Ahora la API comprueba la
 * existencia antes de firmar y devuelve 404 con un mensaje legible; aqui solo
 * se abre la pestana si la respuesta trae URL.
 */
export async function abrirDocumento(id, version) {
  const { url } = await api.descarga(id, version);
  if (!url) throw new Error('El documento no tiene archivo disponible.');
  window.open(url, '_blank', 'noopener');
}

/**
 * Expediente en ZIP con carpetas por trabajador y categoria.
 *
 * Se descarga como blob y no con `window.open`: la peticion necesita la
 * cookie de sesion, y abrir una pestana suelta a una ruta protegida termina
 * en 401 en cuanto el navegador no adjunta credenciales. El precio es que el
 * archivo pasa por memoria del navegador, aceptable para un expediente
 * individual; el limite de 2.000 documentos por ZIP lo pone la API.
 */
export async function descargarExpediente({ trabajadorId, instalacionId } = {}) {
  const qs = new URLSearchParams(limpiar({ trabajadorId, instalacionId }));
  const res = await pedir('/v1/documentos/exportar-zip/resumen?' + qs);
  if (res.archivos > res.maximo) {
    throw new Error(`La selección tiene ${res.archivos} documentos y el máximo por ZIP es ${res.maximo}. Filtra por instalación.`);
  }
  const de = res.trabajadores === 1 ? ' de 1 trabajador' : ` de ${res.trabajadores} trabajadores`;
  if (!confirmarDescargaMasiva(res.archivos, res.bytes, de, res.trabajadores > 50)) return false;

  const r = await fetch(`${BASE}/v1/documentos/exportar-zip?` + qs, { credentials: 'include' });

  if (!r.ok) {
    const cuerpo = await r.json().catch(() => ({}));
    throw new Error(cuerpo.detail ?? 'No se pudo generar el expediente.');
  }

  // El nombre lo decide el servidor y viene en la cabecera; si un proxy la
  // recorta, se usa uno razonable en vez de dejar el archivo sin nombre.
  const cabecera = r.headers.get('Content-Disposition') ?? '';
  const nombre = /filename="([^"]+)"/.exec(cabecera)?.[1]
    ?? `expediente-${new Date().toISOString().slice(0, 10)}.zip`;

  guardarBlob(await r.blob(), nombre);
  return true;
}

/** Umbrales de "descarga masiva": por encima se pide confirmación antes de armar el ZIP. */
const MASIVA_ARCHIVOS = 100;
const MASIVA_BYTES = 50 * 1024 * 1024;

/** true si se puede seguir. Solo pregunta cuando la descarga es grande (o `siempre`). */
export function confirmarDescargaMasiva(archivos, bytes, detalle = '', siempre = false) {
  if (!siempre && archivos <= MASIVA_ARCHIVOS && bytes <= MASIVA_BYTES) return true;
  return confirm(
    `Descarga masiva: ${archivos} archivos (${pesoLegible(bytes)})${detalle}.\n\n` +
    'Puede tardar varios minutos y ocupar ese espacio en este equipo. ¿Continuar?',
  );
}

function guardarBlob(blob, nombre) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.click();
  URL.revokeObjectURL(url);
}

/** ZIP de un lote de liquidaciones: completo, o solo `ids`. Mismo motivo que el expediente para ir por blob. */
export async function descargarZipLiquidacion(loteId, nombreLote, ids) {
  const qs = ids?.length ? '?ids=' + ids.join(',') : '';
  const r = await fetch(`${BASE}/v1/liquidaciones/${loteId}/zip${qs}`, { credentials: 'include' });
  if (!r.ok) {
    const cuerpo = await r.json().catch(() => ({}));
    throw new Error(cuerpo.detail ?? 'No se pudo generar el ZIP.');
  }
  guardarBlob(await r.blob(), `${nombreLote}${ids?.length ? ' (selección)' : ''}.zip`);
}

/** Bytes legibles. Los tamanos los da la API, no se inventan en pantalla. */
/** "ALEXANDRA NOEMI SALAS" -> "Alexandra Noemi Salas" (solo para mostrar; la base conserva el original). */
const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e']);
export const capitalizar = (s) => (s ?? '').toLocaleLowerCase('es-CL').split(/(\s+)/)
  .map((w, i) => (i > 0 && PARTICULAS.has(w) ? w : w.charAt(0).toLocaleUpperCase('es-CL') + w.slice(1))).join('');

export const pesoLegible = (b) => {
  if (b === null || b === undefined) return '-';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
};

export const formatoLegible = (mime) =>
  FORMATOS[mime] ?? (mime ?? '-');
