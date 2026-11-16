import React, { useMemo, useState } from "react";
import { FileText, ScanLine } from "lucide-react";
import { api, cargarTodo, descargarContratacion, leerCedula, subirDocumento, CARGOS, CLAVE_TIPO, INSTALACIONES, TRABAJADORES } from "../datos.js";
import { leerBase64 } from "./_comun.jsx";

/**
 * Contrato de guardia (con inducción) y anexo de vinculación desde las plantillas Word.
 * Los datos personales salen de la cédula (zona MRZ validada); a mano solo lo legal/laboral.
 * Al generar el contrato se crea (o actualiza) la ficha y se guarda la cédula en ella.
 */
const AFPS = ["Uno", "Capital", "Cuprum", "Habitat", "Modelo", "Planvital", "Provida"];
const ESTADOS = ["soltero", "casado", "divorciado", "viudo", "conviviente civil"];
const HORARIOS = ["07:00 a 19:00 hrs.", "19:00 a 07:00 hrs."];
const CUENTAS = ["cuenta Rut", "cuenta corriente", "cuenta vista"];
const hoy = () => new Date().toISOString().slice(0, 10);
const cuerpoRut = (rut) => (rut || "").replace(/\./g, "").split("-")[0];

/** Lo último que se escribió como mandante/proyecto para cada instalación (comodidad, solo en este navegador). */
const recordado = (id) => { try { return JSON.parse(localStorage.getItem("eg-lugar-" + id) || "null"); } catch { return null; } };
const recordar = (id, v) => { try { localStorage.setItem("eg-lugar-" + id, JSON.stringify(v)); } catch { /* sin almacenamiento */ } };
const lugarDe = (id) => {
  const i = INSTALACIONES.find((x) => x.id === id);
  if (!i) return {};
  return recordado(id) ?? {
    mandante: (i.cliente && i.cliente !== "-" ? i.cliente : "").toUpperCase(),
    proyecto: i.nombre,
    direccionServicio: [i.direccion, i.comuna].filter(Boolean).join(", "),
  };
};

const VACIO_CONTRATO = {
  rut: "", nombres: "", apellidos: "", sexo: "M", nacionalidad: "Chilena", fechaNacimiento: "",
  estadoCivil: "soltero", domicilio: "", comuna: "Talca", email: "", celular: "+569",
  banco: "Banco Estado", tipoCuenta: "cuenta Rut", numeroCuenta: "", afp: "Uno", salud: "Fonasa",
  instalacionId: "", mandante: "", proyecto: "", direccionServicio: "",
  sueldoBase: 553553, locomocion: 24436, colacion: 24436, horario: HORARIOS[0],
  fechaContrato: hoy(), fechaIngreso: hoy(), fechaTermino: "",
};

function Campo({ label, children, ancho = 200, marca }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, minWidth: Math.min(ancho, 260), flex: `1 1 ${ancho}px` }}>
      <span>{label}{marca && <span style={{ color: "var(--ok, #2e7d32)", marginLeft: 6, fontSize: 11 }}>· de la cédula</span>}</span>
      {children}
    </label>
  );
}

export default function Contratacion({ aviso }) {
  const [modo, setModo] = useState("contrato");
  const [d, setD] = useState(VACIO_CONTRATO);
  const [cedula, setCedula] = useState(null); // { file, lectura }
  const [anexo, setAnexo] = useState({ trabajadorId: "", sexo: "M", instalacionId: "", mandante: "", proyecto: "", direccionServicio: "", fechaAnexo: hoy(), fechaDesde: hoy() });
  const [ocupado, setOcupado] = useState("");

  const set = (k) => (e) => setD((x) => ({ ...x, [k]: e.target.value }));
  const setA = (k) => (e) => setAnexo((x) => ({ ...x, [k]: e.target.value }));
  const deCedula = new Set(cedula?.lectura?.ok ? ["rut", "nombres", "apellidos", "fechaNacimiento", "sexo", "nacionalidad"].filter((k) => cedula.lectura[k]) : []);
  const existente = useMemo(() => d.rut && TRABAJADORES.find((t) => cuerpoRut(t.rut) === cuerpoRut(d.rut)), [d.rut]);

  const subirCedula = async (file) => {
    if (!file) return;
    setOcupado("Leyendo la cédula… (puede tardar hasta un minuto)");
    try {
      const r = await leerCedula(file, await leerBase64(file));
      setCedula({ file, lectura: r });
      if (!r.ok) aviso("No se pudo leer la cédula. Sube una foto más nítida (de frente, sin reflejos) o el reverso con las líneas «<<<», o completa a mano.");
      else setD((x) => ({
        ...x, rut: r.rut, nombres: r.nombres || x.nombres, apellidos: r.apellidos || x.apellidos,
        fechaNacimiento: r.fechaNacimiento || x.fechaNacimiento, sexo: r.sexo ? (r.sexo === "F" ? "F" : "M") : x.sexo,
        nacionalidad: r.nacionalidad === "CHL" ? "Chilena" : x.nacionalidad,
        numeroCuenta: x.tipoCuenta === "cuenta Rut" ? cuerpoRut(r.rut) : x.numeroCuenta,
      }));
    } catch (e) { aviso(e.detail ?? e.message); }
    setOcupado("");
  };

  const elegirInstalacion = (id) => setD((x) => ({ ...x, instalacionId: id, ...lugarDe(id) }));

  const generarContrato = async () => {
    const faltan = ["rut", "nombres", "apellidos", "fechaNacimiento", "domicilio", "email", "celular", "numeroCuenta", "instalacionId", "mandante", "proyecto", "direccionServicio", "fechaTermino"]
      .filter((k) => !String(d[k] ?? "").trim());
    if (faltan.length) return aviso("Faltan datos: " + faltan.join(", "));
    // Ficha existente: nunca se sobrescribe sin confirmar. Cancelar = solo el PDF, la ficha queda intacta.
    const actualizar = !existente || window.confirm(
      `Ya existe la ficha de ${existente.nombres} ${existente.apellidos} (${existente.rut}).\n\n` +
      "Aceptar: generar el contrato Y reemplazar los datos de su ficha con los de este formulario.\n" +
      "Cancelar: generar solo el PDF, sin tocar la ficha.");
    setOcupado("Generando el contrato… (unos 15 segundos)");
    try {
      // 1) PDF primero: si los datos no pasan la validación, no se toca la ficha.
      const { instalacionId, comuna, ...datos } = d;
      await descargarContratacion("contrato", datos, `Contrato ${d.nombres} ${d.apellidos}.pdf`);
      recordar(d.instalacionId, { mandante: d.mandante, proyecto: d.proyecto, direccionServicio: d.direccionServicio });
      // 2) Ficha: se crea o se actualiza con lo del contrato.
      const ficha = {
        rut: d.rut, nombres: d.nombres, apellidos: d.apellidos, fechaNacimiento: d.fechaNacimiento,
        direccion: d.domicilio, comuna: d.comuna, email: d.email, telefono: d.celular,
        afp: d.afp, salud: d.salud, banco: d.banco, tipoCuenta: d.tipoCuenta.replace(/^cuenta/, "Cuenta"), cuentaBancaria: d.numeroCuenta,
        instalacionId: d.instalacionId, fechaIngreso: d.fechaIngreso,
        cargoId: CARGOS.find((c) => /guardia/i.test(c.nombre))?.id,
        observaciones: `Contrato a plazo fijo hasta el ${d.fechaTermino.split("-").reverse().join("-")}.`,
      };
      if (!actualizar) { aviso("Contrato generado. La ficha no se modificó."); setOcupado(""); return; }
      const id = existente ? (await api.editarTrabajador(existente.id, ficha), existente.id) : (await api.crearTrabajador(ficha)).id;
      // 3) La cédula queda en la ficha, con su vencimiento (solo en fichas nuevas: una existente ya suele tenerla).
      if (!existente && cedula?.file && cedula.lectura?.ok && CLAVE_TIPO.carnet) {
        await subirDocumento({ archivo: cedula.file, trabajadorId: id, tipoDocumentoId: CLAVE_TIPO.carnet, fechaVencimiento: cedula.lectura.vencimientoCedula || undefined })
          .catch((e) => aviso("La ficha quedó, pero la cédula no se guardó: " + (e.detail ?? e.message)));
      }
      aviso(existente ? "Contrato generado y ficha actualizada." : "Contrato generado y ficha creada.");
      cargarTodo().catch(() => {});
    } catch (e) { aviso(e.detail ?? e.message); }
    setOcupado("");
  };

  const generarAnexo = async () => {
    const t = TRABAJADORES.find((x) => x.id === anexo.trabajadorId);
    if (!t || !anexo.mandante || !anexo.proyecto || !anexo.direccionServicio) return aviso("Elige trabajador e instalación.");
    setOcupado("Generando el anexo… (unos 15 segundos)");
    try {
      const { trabajadorId, instalacionId, ...resto } = anexo;
      await descargarContratacion("anexo", { ...resto, rut: t.rut, nombres: t.nombres, apellidos: t.apellidos }, `Anexo ${t.nombres} ${t.apellidos}.pdf`);
      recordar(anexo.instalacionId, { mandante: anexo.mandante, proyecto: anexo.proyecto, direccionServicio: anexo.direccionServicio });
      aviso("Anexo generado.");
    } catch (e) { aviso(e.detail ?? e.message); }
    setOcupado("");
  };

  const fila = { display: "flex", flexWrap: "wrap", gap: 10 };
  const h3 = { fontSize: 12, textTransform: "uppercase", letterSpacing: ".06em", color: "var(--ink-3)", margin: "6px 0 0" };

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-h" style={{ flexWrap: "wrap", gap: 8 }}>
        <div className="grow"><h2>Contratación</h2>
          <div className="sub">Contrato de guardia (con inducción) y anexo de vinculación, en PDF con el formato exacto de las plantillas.</div></div>
        <div style={{ display: "flex", gap: 6 }}>
          <button className={"btn btn--sm" + (modo === "contrato" ? " btn--red" : "")} onClick={() => setModo("contrato")}>Contrato</button>
          <button className={"btn btn--sm" + (modo === "anexo" ? " btn--red" : "")} onClick={() => setModo("anexo")}>Anexo de vinculación</button>
        </div>
      </div>

      {modo === "contrato" ? (
        <div className="card-b" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={h3}>1 · Cédula de identidad</div>
          <label className="btn btn--sm" style={{ alignSelf: "flex-start", cursor: "pointer" }}>
            <ScanLine size={13} /> Subir cédula (PDF o foto; con el reverso es más exacto)
            <input type="file" accept=".pdf,.jpg,.jpeg,.png" hidden onChange={(e) => { subirCedula(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {cedula?.lectura?.ok && (
            <div className="sub" style={{ fontSize: 12 }}>
              {cedula.lectura.fuente === "anverso"
                ? <b style={{ color: "var(--red)" }}>Leída solo del anverso ({cedula.file.name}): el RUN coincidió en varias lecturas, pero nombres, fechas y sexo pueden venir incompletos o con errores. Revisa todo contra la cédula. </b>
                : <>Leída y validada: {cedula.file.name}. </>}
              {cedula.lectura.vencimientoCedula && <>La cédula vence el {cedula.lectura.vencimientoCedula.split("-").reverse().join("-")}. </>}
              {cedula.lectura.fuente === "anverso" ? null : cedula.lectura.nombreCortado
                ? <b style={{ color: "var(--red)" }}> El nombre viene cortado en la cédula: complétalo y revisa las tildes.</b>
                : " Revisa las tildes de nombres y apellidos (la cédula no las trae)."}
            </div>
          )}
          {existente && <div className="sub" style={{ fontSize: 12, color: "var(--red)" }}>Ya existe la ficha de {existente.nombres} {existente.apellidos}: al generar se te preguntará si reemplazar sus datos o solo generar el PDF.</div>}

          <div style={fila}>
            <Campo label="RUT" ancho={130} marca={deCedula.has("rut")}><input className="input" value={d.rut} onChange={set("rut")} /></Campo>
            <Campo label="Nombres" marca={deCedula.has("nombres")}><input className="input" value={d.nombres} onChange={set("nombres")} /></Campo>
            <Campo label="Apellidos" marca={deCedula.has("apellidos")}><input className="input" value={d.apellidos} onChange={set("apellidos")} /></Campo>
            <Campo label="Nacimiento" ancho={140} marca={deCedula.has("fechaNacimiento")}><input className="input" type="date" value={d.fechaNacimiento} onChange={set("fechaNacimiento")} /></Campo>
            <Campo label="Sexo" ancho={100} marca={deCedula.has("sexo")}><select className="input" value={d.sexo} onChange={set("sexo")}><option value="M">M (don)</option><option value="F">F (doña)</option></select></Campo>
            <Campo label="Nacionalidad" ancho={110} marca={deCedula.has("nacionalidad")}><input className="input" value={d.nacionalidad} onChange={set("nacionalidad")} /></Campo>
          </div>

          <div style={h3}>2 · Datos del trabajador</div>
          <div style={fila}>
            <Campo label="Estado civil" ancho={140}><select className="input" value={d.estadoCivil} onChange={set("estadoCivil")}>{ESTADOS.map((x) => <option key={x}>{x}</option>)}</select></Campo>
            <Campo label="Domicilio (tal como irá en el contrato)" ancho={320}><input className="input" value={d.domicilio} onChange={set("domicilio")} placeholder="6 ½ sur 31 ½ oriente #569, Talca" /></Campo>
            <Campo label="Comuna (ficha)" ancho={110}><input className="input" value={d.comuna} onChange={set("comuna")} /></Campo>
            <Campo label="Correo"><input className="input" type="email" value={d.email} onChange={set("email")} /></Campo>
            <Campo label="Celular" ancho={140}><input className="input" value={d.celular} onChange={set("celular")} /></Campo>
          </div>

          <div style={h3}>3 · Previsión y pago</div>
          <div style={fila}>
            <Campo label="AFP" ancho={120}><select className="input" value={d.afp} onChange={set("afp")}>{AFPS.map((x) => <option key={x}>{x}</option>)}</select></Campo>
            <Campo label="Salud" ancho={140}><input className="input" value={d.salud} onChange={set("salud")} list="eg-salud" />
              <datalist id="eg-salud"><option>Fonasa</option><option>Isapre Banmédica</option><option>Isapre Colmena</option><option>Isapre Consalud</option><option>Isapre Cruz Blanca</option><option>Isapre Nueva Masvida</option><option>Isapre Vida Tres</option></datalist></Campo>
            <Campo label="Banco" ancho={150}><input className="input" value={d.banco} onChange={set("banco")} /></Campo>
            <Campo label="Tipo de cuenta" ancho={140}><select className="input" value={d.tipoCuenta} onChange={(e) => setD((x) => ({ ...x, tipoCuenta: e.target.value, numeroCuenta: e.target.value === "cuenta Rut" ? cuerpoRut(x.rut) : x.numeroCuenta }))}>{CUENTAS.map((x) => <option key={x}>{x}</option>)}</select></Campo>
            <Campo label="N° de cuenta" ancho={140}><input className="input" value={d.numeroCuenta} onChange={set("numeroCuenta")} /></Campo>
          </div>

          <div style={h3}>4 · Lugar de trabajo</div>
          <div style={fila}>
            <Campo label="Instalación (ficha)" ancho={180}><select className="input" value={d.instalacionId} onChange={(e) => elegirInstalacion(e.target.value)}>
              <option value="">— elegir —</option>{INSTALACIONES.map((i) => <option key={i.id} value={i.id}>{i.nombre}</option>)}</select></Campo>
            <Campo label="Empresa mandante (razón social)" ancho={240}><input className="input" value={d.mandante} onChange={set("mandante")} placeholder="CONSTRUCTORA NUEVOS AIRES S.A." /></Campo>
            <Campo label="Proyecto" ancho={170}><input className="input" value={d.proyecto} onChange={set("proyecto")} placeholder="Lomas del parque I" /></Campo>
            <Campo label="Dirección del servicio" ancho={220}><input className="input" value={d.direccionServicio} onChange={set("direccionServicio")} placeholder="18 oriente #2687, Talca" /></Campo>
          </div>

          <div style={h3}>5 · Condiciones</div>
          <div style={fila}>
            <Campo label="Sueldo base $" ancho={120}><input className="input" type="number" value={d.sueldoBase} onChange={set("sueldoBase")} /></Campo>
            <Campo label="Locomoción $" ancho={110}><input className="input" type="number" value={d.locomocion} onChange={set("locomocion")} /></Campo>
            <Campo label="Colación $" ancho={110}><input className="input" type="number" value={d.colacion} onChange={set("colacion")} /></Campo>
            <Campo label="Horario (4x4x12)" ancho={160}><select className="input" value={d.horario} onChange={set("horario")}>{HORARIOS.map((x) => <option key={x}>{x}</option>)}</select></Campo>
            <Campo label="Fecha del contrato" ancho={140}><input className="input" type="date" value={d.fechaContrato} onChange={set("fechaContrato")} /></Campo>
            <Campo label="Fecha de ingreso" ancho={140}><input className="input" type="date" value={d.fechaIngreso} onChange={set("fechaIngreso")} /></Campo>
            <Campo label="Plazo fijo hasta" ancho={140}><input className="input" type="date" value={d.fechaTermino} onChange={set("fechaTermino")} /></Campo>
          </div>

          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <button className="btn btn--red" disabled={!!ocupado} onClick={generarContrato}><FileText size={14} /> Generar contrato PDF</button>
            {ocupado && <span className="sub" style={{ fontSize: 12 }}>{ocupado}</span>}
          </div>
        </div>
      ) : (
        <div className="card-b" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={fila}>
            <Campo label="Trabajador" ancho={260}><select className="input" value={anexo.trabajadorId} onChange={setA("trabajadorId")}>
              <option value="">— elegir —</option>
              {TRABAJADORES.filter((t) => t.estado === "Activo").map((t) => <option key={t.id} value={t.id}>{t.nombres} {t.apellidos} · {t.rut}</option>)}</select></Campo>
            <Campo label="Trato" ancho={90}><select className="input" value={anexo.sexo} onChange={setA("sexo")}><option value="M">don</option><option value="F">doña</option></select></Campo>
            <Campo label="Fecha del anexo" ancho={140}><input className="input" type="date" value={anexo.fechaAnexo} onChange={setA("fechaAnexo")} /></Campo>
            <Campo label="A contar del" ancho={140}><input className="input" type="date" value={anexo.fechaDesde} onChange={setA("fechaDesde")} /></Campo>
          </div>
          <div style={fila}>
            <Campo label="Instalación" ancho={180}><select className="input" value={anexo.instalacionId} onChange={(e) => setAnexo((x) => ({ ...x, instalacionId: e.target.value, ...lugarDe(e.target.value) }))}>
              <option value="">— elegir —</option>{INSTALACIONES.map((i) => <option key={i.id} value={i.id}>{i.nombre}</option>)}</select></Campo>
            <Campo label="Empresa mandante (razón social)" ancho={240}><input className="input" value={anexo.mandante} onChange={setA("mandante")} /></Campo>
            <Campo label="Proyecto" ancho={170}><input className="input" value={anexo.proyecto} onChange={setA("proyecto")} /></Campo>
            <Campo label="Dirección del servicio" ancho={220}><input className="input" value={anexo.direccionServicio} onChange={setA("direccionServicio")} /></Campo>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <button className="btn btn--red" disabled={!!ocupado} onClick={generarAnexo}><FileText size={14} /> Generar anexo PDF</button>
            {ocupado && <span className="sub" style={{ fontSize: 12 }}>{ocupado}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
