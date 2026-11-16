/**
 * Documentos mensuales (asistencia, liquidación, Previred): separados del resto del archivo.
 * Cada mes es su propio documento y lo pide la plataforma el primer día hábil.
 *
 *  - `Mensuales`: pantalla del menú. Primero una tarjeta por tipo; dentro, el período elegido
 *    con los trabajadores que faltan y los que ya cargaron.
 *  - `MensualesTrabajador`: pestaña de la ficha. Primero una tarjeta por tipo; dentro, sus meses.
 */
import React, { useMemo, useState } from "react";
import { CalendarDays, Check, ChevronRight, Upload } from "lucide-react";
import { PageHead, Empty, Chips, clicable, useGuardado } from "./_comun.jsx";
import { DOCUMENTOS, INSTALACIONES, TIPOS_DOC, TRABAJADORES, PANEL, formatearRut, nombrePeriodo, puede } from "../datos.js";

const tiposMensuales = () => TIPOS_DOC.filter((t) => t.periodico);
export const pendientesMensuales = () => (PANEL.faltantes ?? []).filter((f) => f.origen === "periodo");
const docsDe = (clave) => DOCUMENTOS.filter((d) => d.clave === clave && d.periodo);
const masReciente = (periodos) => [...periodos].sort().at(-1);

const Tarjeta = ({ tipo, pendientes, cargados, periodo, onClick }) => (
  <div className="card" style={{ padding: 18, cursor: "pointer" }} {...clicable(onClick)}>
    <div style={{ display: "flex", gap: 11, alignItems: "center" }}>
      <div style={{ width: 36, height: 36, borderRadius: 10, background: "var(--ink)", color: "#fff", display: "grid", placeItems: "center" }}>
        <CalendarDays size={17} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h2>{tipo.nombre}</h2>
        <div className="sub">{periodo ? `Último período: ${nombrePeriodo(periodo)}` : "Sin períodos todavía"}</div>
      </div>
      <ChevronRight size={16} />
    </div>
    <div style={{ display: "flex", gap: 18, marginTop: 16 }}>
      <div><div className="mono" style={{ fontSize: 21, fontWeight: 600, color: pendientes ? "var(--red)" : "inherit" }}>{pendientes}</div>
        <div style={{ fontSize: 11, color: "var(--faint)" }}>pendientes</div></div>
      <div><div className="mono" style={{ fontSize: 21, fontWeight: 600 }}>{cargados}</div>
        <div style={{ fontSize: 11, color: "var(--faint)" }}>cargados</div></div>
    </div>
  </div>
);

const Volver = ({ onClick, texto }) => (
  <button className="btn btn--sm btn--quiet" style={{ marginBottom: 14 }} onClick={onClick}>
    <ChevronRight size={14} style={{ transform: "rotate(180deg)" }} /> {texto}
  </button>
);

/* ── Pantalla del menú ─────────────────────────────────────────────────── */

export default function Mensuales({ verFicha }) {
  const [clave, setClave] = useGuardado("mensuales:tipo", null);
  const [periodoSel, setPeriodoSel] = useGuardado("mensuales:periodo", null);
  const [ver, setVer] = useState("pendientes");
  const tipos = tiposMensuales();
  const tipo = tipos.find((t) => t.clave === clave);
  const pend = pendientesMensuales();

  const periodos = useMemo(() => {
    if (!tipo) return [];
    return [...new Set([...pend.filter((f) => f.falta === tipo.clave).map((f) => f.periodo), ...docsDe(tipo.clave).map((d) => d.periodo)])].sort().reverse();
  }, [tipo, pend]);
  const periodo = periodos.includes(periodoSel) ? periodoSel : periodos[0];

  if (!tipo) {
    return (
      <>
        <PageHead eyebrow="Documentos mensuales" title={<>Documentos <span className="mark">mensuales</span></>}
          sub="Se piden solos el primer día hábil de cada mes. Cada mes es un documento distinto." />
        {tipos.length === 0 ? <Empty title="Sin tipos mensuales" hint="Marca «Se pide cada mes» en un tipo de documento (Configuración)." /> : (
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(320px,1fr))" }}>
            {tipos.map((t) => {
              const docs = docsDe(t.clave);
              const ultimo = masReciente([...pend.filter((f) => f.falta === t.clave).map((f) => f.periodo), ...docs.map((d) => d.periodo)]);
              return <Tarjeta key={t.id} tipo={t} periodo={ultimo} pendientes={pend.filter((f) => f.falta === t.clave).length}
                cargados={docs.length} onClick={() => setClave(t.clave)} />;
            })}
          </div>
        )}
      </>
    );
  }

  const faltan = pend.filter((f) => f.falta === tipo.clave && f.periodo === periodo)
    .sort((a, b) => `${a.apellidos} ${a.nombres}`.localeCompare(`${b.apellidos} ${b.nombres}`));
  const hechos = docsDe(tipo.clave).filter((d) => d.periodo === periodo);
  // Una sola forma de fila para pendientes (vienen del panel) y cargados (vienen de los documentos).
  const deTrabajador = (id, falta) => {
    const t = TRABAJADORES.find((x) => x.id === id);
    return { id, falta, nombre: t ? `${t.apellidos}, ${t.nombres}` : "—", rut: t?.rut, instalacion: INSTALACIONES.find((i) => i.id === t?.instalacionId)?.nombre };
  };
  const filas = (ver === "pendientes" ? faltan.map((f) => ({ id: f.id, falta: true, nombre: `${f.apellidos}, ${f.nombres}`, rut: f.rut, instalacion: f.instalacion }))
    : hechos.map((d) => deTrabajador(d.trabajadorId, false))).sort((a, b) => a.nombre.localeCompare(b.nombre));

  return (
    <>
      <Volver onClick={() => setClave(null)} texto="Documentos mensuales" />
      <PageHead eyebrow="Documentos mensuales" title={tipo.nombre} sub="Un documento por trabajador y mes. Se carga desde la ficha del trabajador.">
        {periodos.length > 0 && (
          <select className="input" style={{ width: 160 }} value={periodo} onChange={(e) => setPeriodoSel(e.target.value)} aria-label="Período">
            {periodos.map((p) => <option key={p} value={p}>{nombrePeriodo(p)}</option>)}
          </select>
        )}
      </PageHead>
      {!periodo ? <Empty title="Aún no hay períodos" hint="El primero se genera el primer día hábil del próximo mes." /> : (
        <>
          <div style={{ marginBottom: 14 }}>
            <Chips valor={ver} onChange={setVer} opciones={[
              { valor: "pendientes", label: `Pendientes (${faltan.length})` },
              { valor: "cargados", label: `Cargados (${hechos.length})` },
            ]} />
          </div>
          {filas.length === 0 ? <Empty title={ver === "pendientes" ? "Nada pendiente" : "Nada cargado todavía"} hint={nombrePeriodo(periodo)} /> : (
            <div className="card"><div className="tblwrap">
              <table className="tbl">
                <thead><tr><th>Trabajador</th><th>Instalación</th><th>Estado</th><th></th></tr></thead>
                <tbody>
                  {filas.map((f) => (
                    <tr key={f.id} onClick={() => verFicha(f.id)} style={{ cursor: "pointer" }}>
                      <td><b style={{ fontWeight: 550 }}>{f.nombre}</b>
                        {f.rut && <span className="mono" style={{ marginLeft: 8, fontSize: 11.5, color: "var(--faint)" }}>{formatearRut(f.rut)}</span>}</td>
                      <td style={{ fontSize: 13, color: "var(--muted)" }}>{f.instalacion ?? "—"}</td>
                      <td>{f.falta ? <span className="badge b-vencido">Falta</span> : <span className="badge b-activo">Cargado</span>}</td>
                      <td><ChevronRight size={15} className="rowgo" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div></div>
          )}
        </>
      )}
    </>
  );
}

/* ── Pestaña de la ficha ───────────────────────────────────────────────── */

export function MensualesTrabajador({ trabajadorId, verDoc, cargar }) {
  const [clave, setClave] = useState(null);
  const tipos = tiposMensuales();
  const pend = pendientesMensuales().filter((f) => f.id === trabajadorId);
  const docs = (c) => docsDe(c).filter((d) => d.trabajadorId === trabajadorId);
  const tipo = tipos.find((t) => t.clave === clave);

  if (!tipo) {
    return (
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))" }}>
        {tipos.map((t) => {
          const d = docs(t.clave), p = pend.filter((f) => f.falta === t.clave);
          return <Tarjeta key={t.id} tipo={t} periodo={masReciente([...d.map((x) => x.periodo), ...p.map((x) => x.periodo)])}
            pendientes={p.length} cargados={d.length} onClick={() => setClave(t.clave)} />;
        })}
      </div>
    );
  }

  const d = docs(tipo.clave), p = pend.filter((f) => f.falta === tipo.clave);
  const periodos = [...new Set([...d.map((x) => x.periodo), ...p.map((x) => x.periodo)])].sort().reverse();
  return (
    <>
      <Volver onClick={() => setClave(null)} texto="Documentos mensuales" />
      <div className="card"><div className="card-h"><div className="grow"><h2>{tipo.nombre}</h2>
        <div className="sub">Un documento por mes. Para corregir uno cargado, ábrelo y sube una versión nueva.</div></div></div>
        {periodos.length === 0 ? <Empty title="Sin períodos" hint="Todavía no se pide ni se cargó ninguno." /> : (
          <div className="tblwrap"><table className="tbl">
            <thead><tr><th>Período</th><th>Estado</th><th></th></tr></thead>
            <tbody>
              {periodos.map((per) => {
                const doc = d.find((x) => x.periodo === per);
                return (
                  <tr key={per} style={{ cursor: doc ? "pointer" : "default" }} onClick={() => doc && verDoc(doc)}>
                    <td className="mono"><b style={{ fontWeight: 550 }}>{nombrePeriodo(per)}</b></td>
                    <td>{doc ? <><Check size={14} style={{ color: "var(--activo-fg)", verticalAlign: "-2px", marginRight: 6 }} />
                      <span className="badge b-activo">Cargado · v{doc.version}</span></> : <span className="badge b-vencido">Falta</span>}</td>
                    <td style={{ textAlign: "right" }}>
                      {!doc && puede("doc.subir") && (
                        <button className="btn btn--sm btn--red" onClick={() => cargar(tipo.id, per)}><Upload size={13} /> Cargar</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
