/**
 * Formularios de alta y edición.
 *
 * Todos comparten el mismo esqueleto (`Formulario`) y la misma forma de
 * fallar: cuando la API devuelve un 400 de Zod con `errores: [{campo,
 * mensaje}]`, cada mensaje se pinta bajo su campo. El servidor sigue siendo
 * quien valida de verdad; esto solo evita el viaje de ida y vuelta en los
 * errores obvios, como un dígito verificador que no cuadra.
 */

import React, { useState } from "react";
import { X, AlertTriangle, Trash2 } from "lucide-react";
import {
  api, INSTALACIONES, CLIENTES, CARGOS, TIPOS_DOC, TRABAJADORES, ROLES,
  rutValido, formatearRut,
} from "./datos.js";

/* ── Esqueleto ───────────────────────────────────────────────────────── */

/**
 * Panel lateral con cabecera, cuerpo desplazable y pie fijo. Se usa el mismo
 * `drawer` que el detalle de documento para que crear y consultar se sientan
 * como la misma aplicación.
 */
export function Formulario({ titulo, eyebrow, sub, cerrar, guardar, textoGuardar = "Guardar", children, ancho, eliminar }) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);

  const enviar = async () => {
    setEnviando(true); setError(null);
    try {
      await guardar();
    } catch (e) {
      // Los errores por campo los pinta cada campo; aquí queda el resumen.
      setError(e.errores?.length
        ? e.errores.map((x) => `${x.campo}: ${x.mensaje}`).join(" · ")
        : e.message);
      setEnviando(false);
      return;
    }
    setEnviando(false);
  };

  // `eliminar` = { texto?, confirmacion?, accion }. Botón discreto a la
  // izquierda del pie, solo en edición. El servidor rechaza el borrado si el
  // registro está en uso; ese mensaje se muestra aquí igual que los de guardar.
  const borrar = async () => {
    if (eliminar.confirmacion && !window.confirm(eliminar.confirmacion)) return;
    setEnviando(true); setError(null);
    try {
      await eliminar.accion();
    } catch (e) {
      setError(e.detail ?? e.message);
      setEnviando(false);
    }
  };

  return (
    <>
      <div className="scrim" onClick={enviando ? undefined : cerrar} />
      <aside className="drawer" role="dialog" aria-label={typeof titulo === "string" ? titulo : "Formulario"}
        style={ancho ? { width: `min(${ancho},100%)` } : undefined}>
        <div className="drawer-h">
          <div style={{ flex: 1, minWidth: 0 }}>
            {eyebrow && <div className="eyebrow" style={{ marginBottom: 4 }}>{eyebrow}</div>}
            <h2 style={{ fontSize: 17 }}>{titulo}</h2>
            {sub && <div className="sub" style={{ marginTop: 3 }}>{sub}</div>}
          </div>
          <button className="btn btn--icon btn--quiet" onClick={cerrar} aria-label="Cerrar"><X size={17} /></button>
        </div>

        <div className="drawer-b">
          {children}
          {error && (
            <div style={{ marginTop: 18, background: "var(--red-tint)", color: "var(--red-text)", padding: 12, borderRadius: "var(--r)", fontSize: 13, display: "flex", gap: 8 }}>
              <AlertTriangle size={15} style={{ flex: "0 0 auto", marginTop: 1 }} />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="drawer-f">
          {eliminar && (
            <button className="btn btn--quiet" onClick={borrar} disabled={enviando}
              style={{ marginRight: "auto", color: "var(--red-text)" }}>
              <Trash2 size={14} /> {eliminar.texto ?? "Eliminar"}
            </button>
          )}
          <button className="btn" onClick={cerrar} disabled={enviando}>Cancelar</button>
          <button className="btn btn--red" onClick={enviar} disabled={enviando}>
            {enviando ? "Guardando…" : textoGuardar}
          </button>
        </div>
      </aside>
    </>
  );
}

/** Campo de formulario con etiqueta, ayuda y error. */
export function Campo({ label, hint, error, children, ancho }) {
  return (
    <div className="field" style={{ gridColumn: ancho === "completo" ? "1/-1" : undefined }}>
      <label>{label}</label>
      {children}
      {error
        ? <div style={{ fontSize: 11.5, color: "var(--red-text)", marginTop: 5 }}>{error}</div>
        : hint ? <div style={{ fontSize: 11.5, color: "var(--faint)", marginTop: 5 }}>{hint}</div> : null}
    </div>
  );
}

const Rejilla = ({ children }) => (
  <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 14 }}>{children}</div>
);

/** Estado de formulario mínimo: valores + errores por campo. */
function useCampos(iniciales) {
  const [v, setV] = useState(iniciales);
  const [err, setErr] = useState({});
  const set = (k) => (e) => {
    const valor = e?.target ? (e.target.type === "checkbox" ? e.target.checked : e.target.value) : e;
    setV((x) => ({ ...x, [k]: valor }));
    setErr((x) => (x[k] ? { ...x, [k]: undefined } : x));
  };
  return { v, set, setV, err, setErr };
}

/** Traduce el 400 de Zod a errores por campo y relanza si no lo es. */
const marcar = (e, setErr) => {
  if (e.errores?.length) {
    setErr(Object.fromEntries(e.errores.map((x) => [x.campo, x.mensaje])));
  }
  throw e;
};

/** No se envían cadenas vacías: el esquema las distingue de "sin dato". */
const sinVacios = (o) =>
  Object.fromEntries(Object.entries(o).filter(([, x]) => x !== "" && x !== undefined && x !== null));

/* ── Trabajador ──────────────────────────────────────────────────────── */

const AFPS = ["Habitat", "Provida", "Cuprum", "Modelo", "PlanVital", "Capital", "Uno"];
const SALUDS = ["Fonasa A", "Fonasa B", "Fonasa C", "Fonasa D", "Colmena", "Cruz Blanca", "Banmédica", "Consalud", "Nueva Masvida"];
const ESTADOS = [["ACTIVO", "Activo"], ["LICENCIA", "Licencia médica"], ["SUSPENDIDO", "Inactivo"], ["FINIQUITADO", "Finiquitado"]];

export function FormTrabajador({ trabajador, cerrar, terminado }) {
  const edicion = !!trabajador;
  const { v, set, err, setErr } = useCampos({
    rut: trabajador?.rut ? formatearRut(trabajador.rut) : "",
    nombres: trabajador?.nombres ?? "",
    apellidos: trabajador?.apellidos ?? "",
    fechaNacimiento: trabajador?.nacimiento ?? "",
    email: trabajador?.email ?? "",
    telefono: trabajador?.telefono ?? "",
    direccion: trabajador?.direccion ?? "",
    comuna: trabajador?.comuna ?? "",
    cargoId: trabajador?.cargoId ?? "",
    instalacionId: trabajador?.instalacionId ?? "",
    supervisorId: trabajador?.supervisorId ?? "",
    fechaIngreso: trabajador?.ingreso ?? new Date().toISOString().slice(0, 10),
    fechaTermino: trabajador?.termino ?? "",
    estado: trabajador?.estadoApi ?? "ACTIVO",
    afp: trabajador?.afp === "-" ? "" : trabajador?.afp ?? "",
    salud: trabajador?.salud === "-" ? "" : trabajador?.salud ?? "",
    banco: trabajador?.banco === "-" ? "" : trabajador?.banco ?? "",
    tipoCuenta: trabajador?.tipoCuenta === "-" ? "" : trabajador?.tipoCuenta ?? "",
    cuentaBancaria: "",
    observaciones: trabajador?.observaciones ?? "",
  });

  const rutMal = v.rut.length > 2 && !rutValido(v.rut);

  const guardar = async () => {
    if (!rutValido(v.rut)) {
      setErr((x) => ({ ...x, rut: "El dígito verificador no corresponde" }));
      throw new Error("Revisa el RUT.");
    }
    // En edición no se manda la cuenta si el campo quedó vacío: vacío
    // significa "no la toques", no "bórrala".
    const datos = sinVacios(v);
    try {
      if (edicion) await api.editarTrabajador(trabajador.id, datos);
      else await api.crearTrabajador(datos);
    } catch (e) {
      marcar(e, setErr);
    }
    await terminado();
  };

  return (
    <Formulario
      eyebrow="Personal"
      titulo={edicion ? `${trabajador.nombres} ${trabajador.apellidos}` : "Nuevo trabajador"}
      sub={edicion ? "Los cambios quedan registrados en la bitácora." : "La ficha se crea sin documentos; se cargan después."}
      cerrar={cerrar} guardar={guardar} ancho="640px"
      textoGuardar={edicion ? "Guardar cambios" : "Crear ficha"}
    >
      <div className="eyebrow" style={{ marginBottom: 10 }}>Identificación</div>
      <Rejilla>
        <Campo label="RUT" error={err.rut ?? (rutMal ? "Dígito verificador incorrecto" : null)}
          hint="Con o sin puntos; se normaliza al guardar.">
          <input className="input mono" value={v.rut} onChange={set("rut")}
            onBlur={() => v.rut && rutValido(v.rut) && set("rut")(formatearRut(v.rut))}
            placeholder="12.345.678-9" />
        </Campo>
        <Campo label="Fecha de nacimiento" error={err.fechaNacimiento}>
          <input className="input" type="date" value={v.fechaNacimiento} onChange={set("fechaNacimiento")} />
        </Campo>
        <Campo label="Nombres" error={err.nombres}>
          <input className="input" value={v.nombres} onChange={set("nombres")} />
        </Campo>
        <Campo label="Apellidos" error={err.apellidos}>
          <input className="input" value={v.apellidos} onChange={set("apellidos")} />
        </Campo>
      </Rejilla>

      <div className="eyebrow" style={{ margin: "22px 0 10px" }}>Contacto</div>
      <Rejilla>
        <Campo label="Correo" error={err.email}>
          <input className="input" type="email" value={v.email} onChange={set("email")} />
        </Campo>
        <Campo label="Teléfono" error={err.telefono}>
          <input className="input" value={v.telefono} onChange={set("telefono")} placeholder="+569…" />
        </Campo>
        <Campo label="Dirección" error={err.direccion}>
          <input className="input" value={v.direccion} onChange={set("direccion")} />
        </Campo>
        <Campo label="Comuna" error={err.comuna}>
          <input className="input" value={v.comuna} onChange={set("comuna")} />
        </Campo>
      </Rejilla>

      <div className="eyebrow" style={{ margin: "22px 0 10px" }}>Datos laborales</div>
      <Rejilla>
        <Campo label="Cargo" error={err.cargoId}>
          <select className="input" value={v.cargoId} onChange={set("cargoId")}>
            <option value="">Sin asignar</option>
            {CARGOS.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </Campo>
        <Campo label="Instalación" error={err.instalacionId}>
          <select className="input" value={v.instalacionId} onChange={set("instalacionId")}>
            <option value="">Sin asignar</option>
            {INSTALACIONES.map((i) => <option key={i.id} value={i.id}>{i.nombre}</option>)}
          </select>
        </Campo>
        <Campo label="Supervisor directo" error={err.supervisorId}>
          <select className="input" value={v.supervisorId} onChange={set("supervisorId")}>
            <option value="">Sin supervisor</option>
            {TRABAJADORES.filter((t) => t.id !== trabajador?.id).slice(0, 300).map((t) => (
              <option key={t.id} value={t.id}>{t.nombres} {t.apellidos}</option>
            ))}
          </select>
        </Campo>
        <Campo label="Estado" error={err.estado}>
          <select className="input" value={v.estado} onChange={set("estado")}>
            {ESTADOS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Campo>
        <Campo label="Fecha de ingreso" error={err.fechaIngreso}>
          <input className="input" type="date" value={v.fechaIngreso} onChange={set("fechaIngreso")} />
        </Campo>
        <Campo label="Fecha de término" error={err.fechaTermino} hint="Vacío = contrato indefinido">
          <input className="input" type="date" value={v.fechaTermino} onChange={set("fechaTermino")} />
        </Campo>
      </Rejilla>

      <div className="eyebrow" style={{ margin: "22px 0 10px" }}>Previsión y pago</div>
      <Rejilla>
        <Campo label="AFP" error={err.afp}>
          <select className="input" value={v.afp} onChange={set("afp")}>
            <option value="">Sin dato</option>
            {AFPS.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </Campo>
        <Campo label="Salud" error={err.salud}>
          <select className="input" value={v.salud} onChange={set("salud")}>
            <option value="">Sin dato</option>
            {SALUDS.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Campo>
        <Campo label="Banco" error={err.banco}>
          <input className="input" value={v.banco} onChange={set("banco")} />
        </Campo>
        <Campo label="Tipo de cuenta" error={err.tipoCuenta}>
          <input className="input" value={v.tipoCuenta} onChange={set("tipoCuenta")} placeholder="Cuenta RUT, Vista…" />
        </Campo>
        <Campo label="Número de cuenta" error={err.cuentaBancaria} ancho="completo"
          hint={edicion ? "Déjalo vacío para no modificar la cuenta actual." : "Dato sensible: cada consulta posterior queda en bitácora."}>
          <input className="input mono" value={v.cuentaBancaria} onChange={set("cuentaBancaria")} />
        </Campo>
      </Rejilla>

      <div className="field" style={{ marginTop: 18 }}>
        <label>Observaciones</label>
        <textarea className="input" style={{ height: 76, padding: 11, resize: "vertical" }}
          value={v.observaciones} onChange={set("observaciones")} />
      </div>
    </Formulario>
  );
}

/* ── Instalación ─────────────────────────────────────────────────────── */

export function FormCliente({ cerrar, terminado }) {
  const { v, set, err, setErr } = useCampos({ nombre: "" });
  const guardar = async () => {
    try { await api.crearCliente({ nombre: v.nombre }); } catch (e) { marcar(e, setErr); }
    await terminado();
  };
  return (
    <Formulario eyebrow="Organización" titulo="Nuevo cliente" sub="Agrupa las instalaciones donde presta servicio. Después podrás crearle instalaciones."
      cerrar={cerrar} guardar={guardar} textoGuardar="Crear cliente">
      <Rejilla>
        <Campo label="Nombre del cliente" error={err.nombre} ancho="completo">
          <input className="input" value={v.nombre} onChange={set("nombre")} />
        </Campo>
      </Rejilla>
    </Formulario>
  );
}

export function FormInstalacion({ instalacion, clienteFijo, cerrar, terminado }) {
  const edicion = !!instalacion;
  const { v, set, err, setErr } = useCampos({
    nombre: instalacion?.nombre ?? "",
    cliente: clienteFijo ?? (instalacion?.cliente === "-" ? "" : instalacion?.cliente ?? ""),
    direccion: instalacion?.direccion ?? "",
    comuna: instalacion?.comuna ?? "",
    turnos: instalacion?.turnos === "-" ? "24/7" : instalacion?.turnos ?? "24/7",
    administrativa: instalacion?.administrativa ?? false,
  });

  const guardar = async () => {
    // Una oficina administrativa no tiene cliente externo ni turnos: se limpian.
    const datos = v.administrativa
      ? { nombre: v.nombre, direccion: v.direccion || undefined, comuna: v.comuna || undefined,
          cliente: "", turnos: "", administrativa: true }
      : { ...sinVacios(v), administrativa: false };
    try {
      if (edicion) await api.editarInstalacion(instalacion.id, datos);
      else await api.crearInstalacion(datos);
    } catch (e) { marcar(e, setErr); }
    await terminado();
  };

  return (
    <Formulario eyebrow="Organización" titulo={edicion ? instalacion.nombre : "Nueva instalación"}
      sub={v.administrativa
        ? "Oficina central de la empresa. No es un punto de servicio a cliente."
        : "El punto de servicio donde el cliente final recibe la dotación."}
      cerrar={cerrar} guardar={guardar} textoGuardar={edicion ? "Guardar cambios" : "Crear instalación"}
      eliminar={edicion ? {
        texto: "Eliminar instalación",
        confirmacion: `¿Eliminar "${instalacion.nombre}"? Desaparecerá de los selectores. Las fichas antiguas conservan el nombre.`,
        accion: async () => { await api.eliminarInstalacion(instalacion.id); await terminado(); },
      } : undefined}>
      <Rejilla>
        <Campo label="Nombre" error={err.nombre} ancho="completo">
          <input className="input" value={v.nombre} onChange={set("nombre")} />
        </Campo>

        {!clienteFijo && <Campo label="Oficina administrativa (central)"
          hint="La empresa misma, no un cliente. Sin campo Cliente ni turnos; se destaca en el listado.">
          <button type="button" className={`sw ${v.administrativa ? "on" : ""}`} aria-label="Oficina administrativa"
            onClick={() => set("administrativa")(!v.administrativa)}><i /></button>
        </Campo>}

        {!v.administrativa && !clienteFijo && (
          <Campo label="Cliente" error={err.cliente} ancho="completo">
            <input className="input" list="clientes-existentes" value={v.cliente} onChange={set("cliente")} />
            <datalist id="clientes-existentes">
              {CLIENTES.map((c) => <option key={c} value={c} />)}
            </datalist>
          </Campo>
        )}
        <Campo label="Dirección" error={err.direccion}>
          <input className="input" value={v.direccion} onChange={set("direccion")} />
        </Campo>
        <Campo label="Comuna" error={err.comuna}>
          <input className="input" value={v.comuna} onChange={set("comuna")} />
        </Campo>
        {!v.administrativa && (
          <Campo label="Régimen de turnos" error={err.turnos}>
            <select className="input" value={v.turnos} onChange={set("turnos")}>
              {["24/7", "Diurno", "Nocturno", "Mixto"].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Campo>
        )}
      </Rejilla>
    </Formulario>
  );
}

/* ── Cargo ───────────────────────────────────────────────────────────── */

export function FormCargo({ cargo, cerrar, terminado }) {
  const edicion = !!cargo;
  const { v, set, setV, err, setErr } = useCampos({
    nombre: cargo?.nombre ?? "",
    familia: cargo?.familia === "-" ? "" : cargo?.familia ?? "",
    requiereOs10: cargo?.os10 ?? false,
    tiposObligatorios: cargo?.tiposObligatorios ?? [],
  });

  const alternar = (clave) =>
    setV((x) => ({
      ...x,
      tiposObligatorios: x.tiposObligatorios.includes(clave)
        ? x.tiposObligatorios.filter((c) => c !== clave)
        : [...x.tiposObligatorios, clave],
    }));

  const guardar = async () => {
    const datos = {
      nombre: v.nombre,
      familia: v.familia || undefined,
      requiereOs10: v.requiereOs10,
      tiposObligatorios: v.tiposObligatorios,
    };
    try {
      if (edicion) await api.editarCargo(cargo.id, datos);
      else await api.crearCargo(datos);
    } catch (e) { marcar(e, setErr); }
    await terminado();
  };

  return (
    <Formulario eyebrow="Organización" titulo={edicion ? cargo.nombre : "Nuevo cargo"}
      sub="Los tipos obligatorios alimentan el informe de documentación faltante del panel."
      cerrar={cerrar} guardar={guardar} textoGuardar={edicion ? "Guardar cambios" : "Crear cargo"}>
      <Rejilla>
        <Campo label="Nombre" error={err.nombre}>
          <input className="input" value={v.nombre} onChange={set("nombre")} />
        </Campo>
        <Campo label="Familia" error={err.familia}>
          <input className="input" value={v.familia} onChange={set("familia")} placeholder="Operaciones, Monitoreo…" />
        </Campo>
        <Campo label="Requiere OS-10">
          <button className={`sw ${v.requiereOs10 ? "on" : ""}`} aria-label="Requiere OS-10"
            onClick={() => set("requiereOs10")(!v.requiereOs10)}><i /></button>
        </Campo>
      </Rejilla>

      <div className="eyebrow" style={{ margin: "22px 0 10px" }}>Documentación obligatoria</div>
      <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
        {TIPOS_DOC.map((t) => (
          <button key={t.id} className={`chip ${v.tiposObligatorios.includes(t.clave) ? "on red" : ""}`}
            onClick={() => alternar(t.clave)}>{t.nombre}</button>
        ))}
      </div>
    </Formulario>
  );
}

/* ── Tipo de documento ───────────────────────────────────────────────── */

const DIAS_SUGERIDOS = [60, 30, 15, 7, 1];

export function FormTipoDocumento({ tipo, cerrar, terminado }) {
  const edicion = !!tipo;
  // vigencia: "permanente" (no vence) | "vence" (fecha obligatoria) |
  //           "renovable" (lleva avisos pero la fecha es opcional)
  const vigenciaInicial = tipo
    ? (!tipo.vence ? "permanente" : tipo.venceOpcional ? "renovable" : "vence")
    : "vence";
  const { v, set, setV, err, setErr } = useCampos({
    clave: tipo?.clave ?? "",
    nombre: tipo?.nombre ?? "",
    categoria: tipo?.categoria ?? "",
    vigencia: vigenciaInicial,
    critico: tipo?.critico ?? false,
    periodico: tipo?.periodico ?? false,
    obligatorio: tipo?.obligatorio ?? false,
    diasAlerta: tipo?.diasAlerta?.length ? tipo.diasAlerta : [60, 30, 15, 7, 1],
    instalacionesSolicitan: tipo?.instalacionesSolicitan ?? [],
  });
  const llevaAvisos = v.vigencia !== "permanente";

  const alternarDia = (d) =>
    setV((x) => ({
      ...x,
      diasAlerta: x.diasAlerta.includes(d)
        ? x.diasAlerta.filter((n) => n !== d)
        : [...x.diasAlerta, d].sort((a, b) => b - a),
    }));

  const alternarInstalacion = (id) =>
    setV((x) => ({
      ...x,
      instalacionesSolicitan: x.instalacionesSolicitan.includes(id)
        ? x.instalacionesSolicitan.filter((n) => n !== id)
        : [...x.instalacionesSolicitan, id],
    }));

  const guardar = async () => {
    const base = {
      nombre: v.nombre,
      categoria: v.categoria,
      requiereVencimiento: v.vigencia !== "permanente",
      vencimientoOpcional: v.vigencia === "renovable",
      critico: v.critico,
      periodico: v.periodico,
      obligatorio: v.obligatorio,
      diasAlerta: v.diasAlerta,
      instalacionesSolicitan: v.instalacionesSolicitan,
    };
    try {
      if (edicion) await api.editarTipo(tipo.id, base);
      else await api.crearTipo({ ...base, clave: v.clave });
    } catch (e) { marcar(e, setErr); }
    await terminado();
  };

  return (
    <Formulario eyebrow="Configuración" titulo={edicion ? tipo.nombre : "Nuevo tipo de documento"}
      sub={edicion
        ? "Cambiar los días de aviso reprograma las alertas pendientes de este tipo."
        : "La clave identifica el tipo en informes y reglas por cargo; después no se puede cambiar."}
      cerrar={cerrar} guardar={guardar} textoGuardar={edicion ? "Guardar cambios" : "Crear tipo"}
      eliminar={edicion ? {
        texto: "Eliminar tipo",
        confirmacion: `¿Eliminar el tipo "${tipo.nombre}"? Solo se puede si no hay documentos de este tipo ni cargos que lo exijan.`,
        accion: async () => { await api.eliminarTipo(tipo.id); await terminado(); },
      } : undefined}>
      <Rejilla>
        <Campo label="Clave" error={err.clave}
          hint={edicion ? "No se puede modificar." : "Minúsculas, números y guion bajo. Ej: os10, reentrena."}>
          <input className="input mono" value={v.clave} disabled={edicion}
            onChange={(e) => set("clave")(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} />
        </Campo>
        <Campo label="Categoría" error={err.categoria}>
          <input className="input" value={v.categoria} onChange={set("categoria")} placeholder="Acreditación, Contractual…" />
        </Campo>
        <Campo label="Nombre" error={err.nombre} ancho="completo">
          <input className="input" value={v.nombre} onChange={set("nombre")} />
        </Campo>
        <Campo label="Vigencia" hint={
          v.vigencia === "renovable"
            ? "Lleva avisos, pero la fecha es opcional al cargarlo (ej: contrato indefinido que un anexo acota)."
            : v.vigencia === "vence" ? "La fecha de vencimiento es obligatoria." : "Sin fecha de caducidad."}>
          <select className="input" value={v.vigencia} onChange={set("vigencia")}>
            <option value="permanente">Permanente</option>
            <option value="vence">Con vencimiento</option>
            <option value="renovable">Renovable (fecha opcional)</option>
          </select>
        </Campo>
        <Campo label="Se pide cada mes" hint="Un documento por período (asistencia, liquidación, Previred). La plataforma lo exige a cada trabajador activo el primer día hábil del mes.">
          <button className={`sw ${v.periodico ? "on" : ""}`} aria-label="Se pide cada mes"
            onClick={() => set("periodico")(!v.periodico)}><i /></button>
        </Campo>
        <Campo label="Se pide a todo trabajador" hint="Además de lo que pidan su cargo e instalación (p. ej. la cédula de identidad).">
          <button className={`sw ${v.obligatorio ? "on" : ""}`} aria-label="Se pide a todo trabajador"
            onClick={() => set("obligatorio")(!v.obligatorio)}><i /></button>
        </Campo>
        <Campo label="Crítico" hint="Aparece primero en el digesto.">
          <button className={`sw ${v.critico ? "on" : ""}`} aria-label="Crítico"
            onClick={() => set("critico")(!v.critico)}><i /></button>
        </Campo>
      </Rejilla>

      {llevaAvisos && (
        <>
          <div className="eyebrow" style={{ margin: "22px 0 10px" }}>Anticipación del aviso</div>
          <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
            {DIAS_SUGERIDOS.map((d) => (
              <button key={d} className={`chip ${v.diasAlerta.includes(d) ? "on red" : ""}`}
                onClick={() => alternarDia(d)}>{d} {d === 1 ? "día" : "días"}</button>
            ))}
          </div>
          {err.diasAlerta && <div style={{ fontSize: 11.5, color: "var(--red-text)", marginTop: 8 }}>{err.diasAlerta}</div>}
        </>
      )}

      <div className="eyebrow" style={{ margin: "22px 0 6px" }}>Instalaciones que lo solicitan</div>
      <div className="sub" style={{ fontSize: 12, marginBottom: 10 }}>
        A todo trabajador asignado a estas instalaciones se le pedirá este documento,
        además de lo que exija su cargo. Sin ninguna marcada, solo lo pide el cargo.
      </div>
      {INSTALACIONES.length === 0 ? (
        <div className="sub" style={{ fontSize: 12 }}>No hay instalaciones creadas todavía.</div>
      ) : (
        <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
          {INSTALACIONES.map((i) => (
            <button key={i.id} className={`chip ${v.instalacionesSolicitan.includes(i.id) ? "on red" : ""}`}
              onClick={() => alternarInstalacion(i.id)}>{i.nombre}</button>
          ))}
        </div>
      )}
    </Formulario>
  );
}

/* ── Usuario del sistema ─────────────────────────────────────────────── */

/** Contraseña legible y razonablemente fuerte, generada en el navegador. */
export function claveAleatoria(largo = 12) {
  const alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const buf = new Uint32Array(largo);
  crypto.getRandomValues(buf);
  return Array.from(buf, (n) => alfabeto[n % alfabeto.length]).join("");
}

export function FormUsuario({ cerrar, terminado, aviso }) {
  const { v, set, err, setErr } = useCampos({
    nombre: "", email: "", rolId: ROLES[0]?.id ?? "", password: claveAleatoria(),
  });
  const [creada, setCreada] = useState(null); // { nombre, password } tras crear

  const guardar = async () => {
    if (creada) return cerrar();
    let creado;
    try {
      creado = await api.crearUsuario(v);
    } catch (e) { marcar(e, setErr); return; }
    // La contraseña se muestra UNA vez: cópiala y entrégala en persona.
    setCreada({ nombre: creado.nombre, password: creado.password });
    await terminado();
    aviso?.(`Usuario ${creado.nombre} creado`);
  };

  return (
    <Formulario eyebrow="Administración" titulo="Invitar usuario"
      sub="Da acceso a la plataforma. No crea una ficha de trabajador."
      cerrar={cerrar} guardar={guardar} textoGuardar={creada ? "Listo" : "Crear usuario"}>
      {creada ? (
        <div>
          <div style={{ background: "var(--red-tint)", color: "var(--red-text)", padding: 14, borderRadius: "var(--r)", fontSize: 13 }}>
            Contraseña de {creada.nombre}. Se muestra una sola vez: cópiala y entrégala en persona.
            Puedes cambiarla cuando quieras desde la lista de usuarios.
          </div>
          <div className="mono" style={{ fontSize: 20, textAlign: "center", padding: "22px 0", letterSpacing: ".04em" }}>
            {creada.password}
          </div>
          <button className="btn btn--sm" onClick={() => navigator.clipboard?.writeText(creada.password)}>Copiar</button>
        </div>
      ) : (
        <Rejilla>
          <Campo label="Nombre" error={err.nombre} ancho="completo">
            <input className="input" value={v.nombre} onChange={set("nombre")} />
          </Campo>
          <Campo label="Correo corporativo" error={err.email} ancho="completo">
            <input className="input" type="email" value={v.email} onChange={set("email")} placeholder="nombre@empresa.cl" />
          </Campo>
          <Campo label="Rol" error={err.rolId} ancho="completo">
            <select className="input" value={v.rolId} onChange={set("rolId")}>
              {ROLES.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
            </select>
          </Campo>
          <Campo label="Contraseña" error={err.password} ancho="completo"
            hint="La fijas tú (mín. 8). No hay correo: la entregas en persona.">
            <div style={{ display: "flex", gap: 8 }}>
              <input className="input mono" value={v.password} onChange={set("password")} />
              <button type="button" className="btn btn--sm" onClick={() => set("password")(claveAleatoria())}>Generar</button>
            </div>
          </Campo>
        </Rejilla>
      )}
    </Formulario>
  );
}

/** Cambiar la contraseña de un usuario existente. Solo el administrador. */
/* ── Desvincular ─────────────────────────────────────────────────────── */

// Causales del Código del Trabajo (arts. 159, 160 y 161).
const CAUSALES = [
  "Art. 159 N°1 — Mutuo acuerdo de las partes",
  "Art. 159 N°2 — Renuncia del trabajador",
  "Art. 159 N°4 — Vencimiento del plazo convenido",
  "Art. 159 N°5 — Conclusión del trabajo o servicio",
  "Art. 159 N°6 — Caso fortuito o fuerza mayor",
  "Art. 160 — Conducta indebida / incumplimiento grave",
  "Art. 161 — Necesidades de la empresa",
  "Art. 161 — Desahucio",
];

/**
 * Desvincula con el mismo PATCH de la ficha: estado FINIQUITADO + fecha de término. Con eso la API
 * pide los mensuales del último período y el panel, finiquito y comprobante de término.
 */
export function FormDesvincular({ trabajador, cerrar, terminado }) {
  const { v, set, err, setErr } = useCampos({ fechaTermino: new Date().toISOString().slice(0, 10), causal: CAUSALES[2] });

  const guardar = async () => {
    const nota = `Desvinculado ${v.fechaTermino} · causal: ${v.causal}`;
    const observaciones = (trabajador.observaciones ? `${trabajador.observaciones}
${nota}` : nota).slice(0, 1000);
    try {
      await api.editarTrabajador(trabajador.id, { estado: "FINIQUITADO", fechaTermino: v.fechaTermino, observaciones });
    } catch (e) { marcar(e, setErr); return; }
    await terminado();
  };

  return (
    <Formulario eyebrow="Personal" titulo={`Desvincular a ${trabajador.nombres}`}
      sub="Queda finiquitado y desde ya se piden el finiquito (art. 177: dentro de 10 días hábiles) y el comprobante de la carta de término (art. 162: dentro de 3 días hábiles, con copia a la Inspección del Trabajo)."
      cerrar={cerrar} guardar={guardar} textoGuardar="Desvincular">
      <Campo label="Fecha de término" error={err.fechaTermino}>
        <input className="input" type="date" value={v.fechaTermino} onChange={set("fechaTermino")} />
      </Campo>
      <div style={{ height: 14 }} />
      <Campo label="Causal" error={err.causal}>
        <select className="input" value={v.causal} onChange={set("causal")}>
          {CAUSALES.map((c) => <option key={c}>{c}</option>)}
        </select>
      </Campo>
    </Formulario>
  );
}

export function FormClaveUsuario({ usuario, cerrar, terminado, aviso }) {
  const { v, set, err, setErr } = useCampos({ password: claveAleatoria() });

  const guardar = async () => {
    try {
      await api.cambiarClaveUsuario(usuario.id, v.password);
    } catch (e) { marcar(e, setErr); return; }
    aviso?.(`Contraseña actualizada para ${usuario.nombre}`);
    await terminado();
    cerrar();
  };

  return (
    <Formulario eyebrow="Administración" titulo={`Contraseña de ${usuario.nombre}`}
      sub="Se aplica al instante. Entrégasela en persona."
      cerrar={cerrar} guardar={guardar} textoGuardar="Cambiar contraseña">
      <Campo label="Nueva contraseña" error={err.password} hint="Mínimo 8 caracteres.">
        <div style={{ display: "flex", gap: 8 }}>
          <input className="input mono" value={v.password} onChange={set("password")} />
          <button type="button" className="btn btn--sm" onClick={() => set("password")(claveAleatoria())}>Generar</button>
        </div>
      </Campo>
    </Formulario>
  );
}

/* ── Rol ─────────────────────────────────────────────────────────────── */

export function FormRol({ cerrar, terminado }) {
  const { v, set, err, setErr } = useCampos({ nombre: "", descripcion: "" });

  const guardar = async () => {
    try { await api.crearRol(v); } catch (e) { marcar(e, setErr); }
    await terminado();
  };

  return (
    <Formulario eyebrow="Administración" titulo="Nuevo rol"
      sub="Se crea sin permisos. Concédelos después en la matriz."
      cerrar={cerrar} guardar={guardar} textoGuardar="Crear rol">
      <Campo label="Nombre" error={err.nombre}>
        <input className="input" value={v.nombre} onChange={set("nombre")} />
      </Campo>
      <div style={{ height: 14 }} />
      <Campo label="Descripción" error={err.descripcion}>
        <input className="input" value={v.descripcion} onChange={set("descripcion")} />
      </Campo>
    </Formulario>
  );
}
