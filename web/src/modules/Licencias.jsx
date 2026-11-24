import React, { useEffect, useMemo, useState } from "react";
import { api, TRABAJADORES } from "../datos.js";
import { PageHead, fmtFecha, leerBase64 } from "./_comun.jsx";

/**
 * Licencias médicas: se sube el PDF, se leen emisión, inicio y días (término = inicio + días − 1) y
 * se programa UN correo al usuario elegido el último día hábil antes del término, desde las 8:00.
 */
const ESTADO = {
  PENDIENTE: { t: "Aviso programado", cls: "b-pronto" },
  ENVIADO: { t: "Aviso enviado", cls: "b-ok" },
  DESCARTADO: { t: "Sin aviso", cls: "b-perm" },
};
const hoy = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
const sumar = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const EXTERNO = "__externo__";
const VACIO = { trabajadorId: "", nombreExt: "", rutExt: "", folio: "", emision: "", inicio: "", dias: "", avisarAId: "" };

export default function Licencias({ aviso }) {
  const [r, setR] = useState(null);
  const [archivo, setArchivo] = useState(null); // { file, base64 }
  const [f, setF] = useState(VACIO);
  const [lectura, setLectura] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [verTodas, setVerTodas] = useState(false);

  const cargar = () => api.licencias().then(setR).catch((e) => aviso(e.detail ?? e.message));
  useEffect(() => { cargar(); /* eslint-disable-next-line */ }, []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function elegir(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setOcupado(true); setLectura(null);
    try {
      const base64 = await leerBase64(file);
      setArchivo({ file, base64 });
      const l = await api.leerLicencia(file.name, base64);
      setLectura(l);
      setF((x) => ({ ...x, trabajadorId: l.trabajador?.id ?? (l.rut ? EXTERNO : ""), nombreExt: l.nombre ?? "", rutExt: l.rut ?? "", folio: l.folio ?? "", emision: l.emision ?? "", inicio: l.inicio ?? "", dias: l.dias ? String(l.dias) : "" }));
    } catch (e2) { aviso(e2.detail ?? e2.message); } finally { setOcupado(false); }
  }

  async function guardar() {
    setOcupado(true);
    try {
      const ext = f.trabajadorId === EXTERNO;
      const { nombreExt, rutExt, ...resto } = f;
      const x = await api.crearLicencia({ ...resto, trabajadorId: ext ? null : f.trabajadorId, externo: ext ? { nombre: nombreExt, rut: rutExt } : null, dias: Number(f.dias), nombre: archivo.file.name, base64: archivo.base64 });
      aviso(`Licencia registrada. Aviso el ${fmtFecha(x.aviso + "T12:00")} desde las 8:00.`);
      setArchivo(null); setLectura(null); setF((y) => ({ ...VACIO, avisarAId: y.avisarAId }));
      cargar();
    } catch (e) { aviso(e.detail ?? e.message); } finally { setOcupado(false); }
  }

  async function eliminar(l) {
    if (!confirm(`¿Eliminar la licencia de ${l.trabajador}${l.folio ? " (folio " + l.folio + ")" : ""}? También se quita el PDF y el aviso.`)) return;
    try { await api.eliminarLicencia(l.id); cargar(); } catch (e) { aviso(e.detail ?? e.message); }
  }

  async function cambiarAviso(l, avisarAId) {
    try { await api.cambiarAvisoLicencia(l.id, avisarAId); aviso("Destinatario del aviso actualizado"); cargar(); } catch (e) { aviso(e.detail ?? e.message); }
  }

  async function abrir(l) {
    try { const { url } = await api.descargarLicencia(l.id); window.open(url, "_blank", "noopener"); } catch (e) { aviso(e.detail ?? e.message); }
  }

  const termino = f.inicio && Number(f.dias) > 0 ? sumar(f.inicio, Number(f.dias) - 1) : null;
  const listo = archivo && f.trabajadorId && (f.trabajadorId !== EXTERNO || (f.nombreExt.trim().length >= 3 && f.rutExt.trim())) && f.emision && f.inicio && Number(f.dias) > 0 && f.avisarAId && !ocupado;
  const trabajadores = useMemo(() => [...TRABAJADORES].sort((a, b) => `${a.apellidos}`.localeCompare(`${b.apellidos}`)), [r]);
  const filas = (r?.licencias ?? []).filter((l) => verTodas || l.fechaTermino >= sumar(hoy(), -30));

  return (
    <>
      <PageHead eyebrow="Personal" title={<>Licencias <span className="mark">médicas</span></>}
        sub="Sube el PDF de la licencia: se leen sus fechas y se avisa por correo el último día hábil antes de que termine." />

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-h"><div className="grow"><h2>Registrar licencia</h2>
          <div className="sub">Solo PDF de licencia electrónica. Revisa los datos leídos antes de guardar.</div></div></div>
        <div className="card-b" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <label className="btn btn--sm" style={{ alignSelf: "flex-start", cursor: "pointer" }}>
            {ocupado && !lectura ? "Leyendo…" : archivo ? `PDF: ${archivo.file.name} (cambiar)` : "Elegir PDF de la licencia"}
            <input type="file" accept="application/pdf,.pdf" hidden onChange={elegir} disabled={ocupado} />
          </label>
          {lectura?.error && <div className="sub" style={{ color: "var(--red)", fontSize: 12.5 }}>{lectura.error}</div>}
          {lectura?.rut && !lectura.trabajador && <div className="sub" style={{ color: "var(--red)", fontSize: 12.5 }}>
            El RUT {lectura.rut} no está en Nexus: se registrará solo para el aviso (no se crea trabajador). Si sí es de la dotación, elígelo en la lista.</div>}

          {archivo && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 10 }}>
              <label style={{ fontSize: 12, gridColumn: "span 2" }}>Trabajador
                <select className="input" value={f.trabajadorId} onChange={set("trabajadorId")}>
                  <option value="">— Elegir —</option>
                  <option value={EXTERNO}>Fuera de Nexus · solo para el aviso</option>
                  {trabajadores.map((t) => <option key={t.id} value={t.id}>{t.apellidos} {t.nombres} · {t.rut}</option>)}
                </select></label>
              {f.trabajadorId === EXTERNO && <>
                <label style={{ fontSize: 12 }}>Nombre (fuera de Nexus)<input className="input" value={f.nombreExt} onChange={set("nombreExt")} /></label>
                <label style={{ fontSize: 12 }}>RUT<input className="input" value={f.rutExt} onChange={set("rutExt")} placeholder="12345678-9" /></label>
              </>}
              <label style={{ fontSize: 12 }}>Folio<input className="input" value={f.folio} onChange={set("folio")} /></label>
              <label style={{ fontSize: 12 }}>Fecha de emisión<input className="input" type="date" value={f.emision} onChange={set("emision")} /></label>
              <label style={{ fontSize: 12 }}>Inicio de reposo<input className="input" type="date" value={f.inicio} onChange={set("inicio")} /></label>
              <label style={{ fontSize: 12 }}>N° de días<input className="input" type="number" min="1" max="366" value={f.dias} onChange={set("dias")} /></label>
              <div style={{ fontSize: 12 }}>Fecha de término<br /><b style={{ fontSize: 14 }}>{termino ? fmtFecha(termino + "T12:00") : "—"}</b>
                <div className="sub" style={{ fontSize: 11 }}>Último día de reposo</div></div>
              <label style={{ fontSize: 12, gridColumn: "span 2" }}>Avisar a
                <select className="input" value={f.avisarAId} onChange={set("avisarAId")}>
                  <option value="">— Elegir usuario —</option>
                  {(r?.usuarios ?? []).map((u) => <option key={u.id} value={u.id}>{u.nombre} · {u.email}</option>)}
                </select></label>
            </div>
          )}
          {archivo && <div><button className="btn btn--red btn--sm" disabled={!listo} onClick={guardar}>{ocupado ? "Guardando…" : "Guardar y programar aviso"}</button></div>}
        </div>
      </div>

      <div className="card">
        <div className="card-h"><div className="grow"><h2>Licencias</h2>
          <div className="sub">{verTodas ? "Todas" : "Vigentes y terminadas en los últimos 30 días"}</div></div>
          <label style={{ fontSize: 12 }}><input type="checkbox" checked={verTodas} onChange={(e) => setVerTodas(e.target.checked)} /> Ver todas</label></div>
        <div className="tblwrap">
          <table className="tbl">
            <thead><tr><th>Trabajador</th><th>Folio</th><th>Inicio</th><th>Días</th><th>Término</th><th>Aviso</th><th>Avisar a</th><th></th></tr></thead>
            <tbody>
              {!r && <tr><td colSpan={8} className="sub">Cargando…</td></tr>}
              {r && filas.length === 0 && <tr><td colSpan={8} className="sub">Sin licencias registradas.</td></tr>}
              {filas.map((l) => (
                <tr key={l.id}>
                  <td style={{ fontSize: 12.5 }}>{l.trabajador}<div className="sub" style={{ fontSize: 11 }}>{l.rut}{l.instalacion ? " · " + l.instalacion : ""}{!l.trabajadorId && " · fuera de Nexus (solo aviso)"}</div></td>
                  <td className="mono" style={{ fontSize: 12 }}>{l.folio ?? "—"}</td>
                  <td className="mono" style={{ fontSize: 12 }}>{fmtFecha(l.fechaInicio + "T12:00")}</td>
                  <td className="mono" style={{ fontSize: 12 }}>{l.dias}</td>
                  <td className="mono" style={{ fontSize: 12 }}><b>{fmtFecha(l.fechaTermino + "T12:00")}</b>{l.fechaTermino >= hoy() && <div className="sub" style={{ fontSize: 11 }}>en curso</div>}</td>
                  <td style={{ fontSize: 12 }}><span className={`badge ${ESTADO[l.avisoEstado]?.cls ?? "b-perm"}`}>{ESTADO[l.avisoEstado]?.t ?? l.avisoEstado}</span>
                    <div className="sub mono" style={{ fontSize: 11 }}>{fmtFecha(l.fechaAviso + "T12:00")}</div></td>
                  <td style={{ fontSize: 12 }}>{l.avisoEstado === "PENDIENTE"
                    ? <select className="input" style={{ fontSize: 12, padding: "3px 6px" }} value={l.avisarAId} onChange={(e) => cambiarAviso(l, e.target.value)}>
                        {(r?.usuarios ?? []).map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select>
                    : (l.avisarA ?? "—")}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {l.tienePdf && <button className="btn btn--sm" onClick={() => abrir(l)}>PDF</button>}{" "}
                    <button className="btn btn--sm" onClick={() => eliminar(l)}>Eliminar</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
