import React, { useState } from "react";
import { FileText, ScanLine } from "lucide-react";
import { descargarContratacion, leerCedula, INSTALACIONES } from "../datos.js";
import { leerBase64, PageHead } from "./_comun.jsx";

/**
 * Contrato de guardia (con inducción) y anexo de vinculación desde las plantillas Word.
 * Herramienta anexa de RRHH, independiente de la base: no crea ni modifica fichas ni guarda nada.
 * La cédula se puede leer (opcional) para rellenar; todo se puede escribir a mano. El documento
 * firmado se sube después a la ficha que corresponda, como cualquier otro.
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
  estadoCivil: "soltero", domicilio: "", email: "", celular: "+569",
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
  const [anexo, setAnexo] = useState({ rut: "", nombres: "", apellidos: "", sexo: "M", instalacionId: "", mandante: "", proyecto: "", direccionServicio: "", fechaAnexo: hoy(), fechaDesde: hoy() });
  const [ocupado, setOcupado] = useState("");

  const set = (k) => (e) => setD((x) => ({ ...x, [k]: e.target.value }));
  const setA = (k) => (e) => setAnexo((x) => ({ ...x, [k]: e.target.value }));
  const deCedula = new Set(cedula?.lectura?.ok ? ["rut", "nombres", "apellidos", "fechaNacimiento", "sexo", "nacionalidad"].filter((k) => cedula.lectura[k]) : []);

  const subirCedula = async (file) => {
    if (!file) return;
    setOcupado("Leyendo la cédula… (puede tardar hasta un minuto)");
    try {
      const r = await leerCedula(file, await leerBase64(file));
      setCedula({ file, lectura: r });
      if (!r.ok) aviso("No se pudo leer la cédula. Sube una foto más nítida (de frente, sin reflejos) o el reverso con las líneas «<<<», o completa a mano.");
      else if (modo === "anexo") setAnexo((x) => ({ ...x, rut: r.rut, nombres: r.nombres || x.nombres, apellidos: r.apellidos || x.apellidos, sexo: r.sexo === "F" ? "F" : r.sexo ? "M" : x.sexo }));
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
    const faltan = ["rut", "nombres", "apellidos", "fechaNacimiento", "domicilio", "email", "celular", "numeroCuenta", "mandante", "proyecto", "direccionServicio", "fechaTermino"]
      .filter((k) => !String(d[k] ?? "").trim());
    if (faltan.length) return aviso("Faltan datos: " + faltan.join(", "));
    setOcupado("Generando el contrato… (unos 15 segundos)");
    try {
      const { instalacionId, ...datos } = d;
      await descargarContratacion("contrato", datos, `Contrato ${d.nombres} ${d.apellidos}.pdf`);
      if (d.instalacionId) recordar(d.instalacionId, { mandante: d.mandante, proyecto: d.proyecto, direccionServicio: d.direccionServicio });
      aviso("Contrato generado. No se asoció a ninguna ficha: súbelo firmado a la del trabajador.");
    } catch (e) { aviso(e.detail ?? e.message); }
    setOcupado("");
  };

  const generarAnexo = async () => {
    const faltan = ["rut", "nombres", "apellidos", "mandante", "proyecto", "direccionServicio"].filter((k) => !String(anexo[k] ?? "").trim());
    if (faltan.length) return aviso("Faltan datos: " + faltan.join(", "));
    setOcupado("Generando el anexo… (unos 15 segundos)");
    try {
      const { instalacionId, ...datos } = anexo;
      await descargarContratacion("anexo", datos, `Anexo ${anexo.nombres} ${anexo.apellidos}.pdf`);
      if (anexo.instalacionId) recordar(anexo.instalacionId, { mandante: anexo.mandante, proyecto: anexo.proyecto, direccionServicio: anexo.direccionServicio });
      aviso("Anexo generado. No se asoció a ninguna ficha.");
    } catch (e) { aviso(e.detail ?? e.message); }
    setOcupado("");
  };

  const fila = { display: "flex", flexWrap: "wrap", gap: 10 };
  const h3 = { fontSize: 12, textTransform: "uppercase", letterSpacing: ".06em", color: "var(--ink-3)", margin: "6px 0 0" };

  return (
    <>
    <PageHead eyebrow="Recursos Humanos" title={<>Generador de <span className="mark">contratos</span></>}
      sub="Contrato de guardia (con inducción) y anexo de vinculación en PDF, con el formato de las plantillas. No usa ni modifica fichas: solo genera el documento." />
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-h" style={{ flexWrap: "wrap", gap: 8 }}>
        <div className="grow"><h2>Documento</h2>
          <div className="sub">Leer la cédula es opcional: rellena los datos, que puedes corregir o escribir a mano.</div></div>
        <div style={{ display: "flex", gap: 6 }}>
          <button className={"btn btn--sm" + (modo === "contrato" ? " btn--red" : "")} onClick={() => setModo("contrato")}>Contrato</button>
          <button className={"btn btn--sm" + (modo === "anexo" ? " btn--red" : "")} onClick={() => setModo("anexo")}>Anexo de vinculación</button>
        </div>
      </div>

      {modo === "contrato" ? (
        <div className="card-b" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={h3}>1 · Identificación</div>
          <label className="btn btn--sm" style={{ alignSelf: "flex-start", cursor: "pointer" }}>
            <ScanLine size={13} /> Leer cédula (opcional; con el reverso es más exacto)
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
            <Campo label="Rellenar desde instalación (opcional)" ancho={180}><select className="input" value={d.instalacionId} onChange={(e) => elegirInstalacion(e.target.value)}>
              <option value="">— ninguna —</option>{INSTALACIONES.map((i) => <option key={i.id} value={i.id}>{i.nombre}</option>)}</select></Campo>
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
          <label className="btn btn--sm" style={{ alignSelf: "flex-start", cursor: "pointer" }}>
            <ScanLine size={13} /> Leer cédula (opcional)
            <input type="file" accept=".pdf,.jpg,.jpeg,.png" hidden onChange={(e) => { subirCedula(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          <div style={fila}>
            <Campo label="RUT" ancho={130}><input className="input" value={anexo.rut} onChange={setA("rut")} /></Campo>
            <Campo label="Nombres"><input className="input" value={anexo.nombres} onChange={setA("nombres")} /></Campo>
            <Campo label="Apellidos"><input className="input" value={anexo.apellidos} onChange={setA("apellidos")} /></Campo>
            <Campo label="Trato" ancho={90}><select className="input" value={anexo.sexo} onChange={setA("sexo")}><option value="M">don</option><option value="F">doña</option></select></Campo>
            <Campo label="Fecha del anexo" ancho={140}><input className="input" type="date" value={anexo.fechaAnexo} onChange={setA("fechaAnexo")} /></Campo>
            <Campo label="A contar del" ancho={140}><input className="input" type="date" value={anexo.fechaDesde} onChange={setA("fechaDesde")} /></Campo>
          </div>
          <div style={fila}>
            <Campo label="Rellenar desde instalación (opcional)" ancho={180}><select className="input" value={anexo.instalacionId} onChange={(e) => setAnexo((x) => ({ ...x, instalacionId: e.target.value, ...lugarDe(e.target.value) }))}>
              <option value="">— ninguna —</option>{INSTALACIONES.map((i) => <option key={i.id} value={i.id}>{i.nombre}</option>)}</select></Campo>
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
    </>
  );
}
