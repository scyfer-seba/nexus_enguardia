import React, { useRef, useState } from "react";
import { Upload, FileText, Check, X } from "lucide-react";
import { api, cargarTodo, subirDocumento, subirVersion, TIPOS_DOC, TRABAJADORES } from "../datos.js";
import { PageHead, fmtFecha, leerBase64 } from "./_comun.jsx";

/**
 * Cargar documentación: se sueltan PDF o fotos; la plataforma los lee (OCR donde hace falta), separa los
 * documentos que vienen juntos en un escaneo y propone para cada uno tipo, trabajador y fechas. El usuario
 * revisa y decide: reemplazar la versión actual o cargarlo como documento nuevo. Nada se guarda sin confirmar.
 */
const CONF = { alta: ["Seguro", "b-ok"], media: ["Revisar", "b-pronto"], baja: ["Elegir tipo", "b-vencido"] };
const aArchivo = (b64, nombre, mime) => new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], nombre, { type: mime });
const fecha = (s) => (s ? fmtFecha(s + "T12:00") : "—");

/** Una propuesta (un documento detectado) con su estado editable. */
const propuesta = (d, archivo, i, total) => ({
  key: `${archivo.name}-${i}`,
  origen: archivo.name,
  paginas: d.paginas, ocr: d.ocr, mrz: d.mrz, extracto: d.extracto, confianza: d.confianza, modulo: d.modulo,
  partida: !!d.parte, // viene de un escaneo con varios documentos: no se empareja como lado de cédula
  file: d.parte ? aArchivo(d.parte.base64, total > 1 ? archivo.name.replace(/\.pdf$/i, "") + ` (pág ${d.paginas[0]}-${d.paginas[1]}).pdf` : archivo.name, d.parte.mime) : archivo,
  candidatos: d.personas,
  tipoId: d.tipo?.id ?? "", tipoOriginal: d.tipo?.id ?? "", alternativas: d.alternativas,
  personas: d.personas.length === 1 ? [d.personas[0].id] : d.personas.length <= 12 ? d.personas.map((p) => p.id) : [],
  emision: d.emision ?? "", vencimiento: d.vencimiento ?? "", periodo: d.periodo ?? "",
  // Por persona: «reemplazar» si ya tiene uno de ese tipo; «omitir» si es exactamente el mismo archivo.
  accion: Object.fromEntries(d.personas.map((p) => [p.id, p.actual?.mismoArchivo ? "omitir" : p.actual ? "reemplazar" : "nuevo"])),
  estado: d.modulo === "licencias" ? "licencia" : "pendiente", error: null,
});

export default function Cargar({ aviso, ir }) {
  const [cola, setCola] = useState([]); // archivos leyéndose
  const [items, setItems] = useState([]);
  const entrada = useRef(null);
  const [arrastre, setArrastre] = useState(false);

  const cambiar = (key, cambios) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...cambios } : x)));

  async function leer(archivos) {
    const lista = [...archivos].filter((f) => /\.(pdf|jpe?g|png)$/i.test(f.name));
    if (lista.length < archivos.length) aviso("Solo se leen PDF, JPG o PNG; los demás se omitieron.");
    setCola((c) => [...c, ...lista.map((f) => f.name)]);
    const lote = [];
    for (const f of lista) { // uno a la vez: el OCR ocupa el equipo
      try {
        const r = await api.clasificar(f.name, await leerBase64(f));
        const nuevos = r.documentos.map((d, i) => propuesta(d, f, i, r.documentos.length));
        lote.push(...nuevos);
        setItems((xs) => [...xs, ...nuevos]);
        if (r.documentos.length > 1) aviso(`«${f.name}» traía ${r.documentos.length} documentos: se separaron.`);
      } catch (e) {
        aviso(`«${f.name}»: ${e.detail ?? e.message}`);
      } finally {
        setCola((c) => c.filter((n, i) => i !== c.indexOf(f.name)));
      }
    }
    await unirCedulas(lote);
  }

  /**
   * Frente y reverso subidos como dos archivos: se juntan en UNA página y quedan como una sola cédula.
   * Se emparejan las de la misma persona y, si un lado no se reconoció (el frente suele fallar), con uno que sí.
   */
  async function unirCedulas(lote) {
    const carnet = TIPOS_DOC.find((t) => t.clave === "carnet")?.id;
    const lados = lote.filter((x) => x.tipoId === carnet && !x.partida);
    const pares = [], usados = new Set();
    const libre = (x) => !usados.has(x.key);
    for (const a of lados) for (const b of lados) {
      if (a === b || !libre(a) || !libre(b) || !a.personas[0] || a.personas[0] !== b.personas[0]) continue;
      pares.push([a, b]); usados.add(a.key); usados.add(b.key);
    }
    const sinPersona = lados.filter((x) => libre(x) && !x.personas.length);
    for (const a of lados.filter((x) => libre(x) && x.personas.length)) {
      const b = sinPersona.find(libre);
      if (!b) break;
      pares.push([a, b]); usados.add(a.key); usados.add(b.key);
    }
    for (const [a, b] of pares) {
      const [frente, reverso] = a.mrz && !b.mrz ? [b, a] : [a, b]; // el reverso trae las líneas «<<<» (MRZ)
      const con = a.personas.length ? a : b;
      try {
        const r = await api.unirCedula(
          { nombre: frente.file.name, base64: await leerBase64(frente.file) },
          { nombre: reverso.file.name, base64: await leerBase64(reverso.file) });
        const persona = con.candidatos.find((p) => p.id === con.personas[0]);
        const unido = {
          ...con, key: `${a.key}+${b.key}`, origen: `${frente.origen} + ${reverso.origen}`, paginas: [1, 1],
          extracto: "Frente y reverso unidos en una sola página",
          file: aArchivo(r.base64, `Cédula ${persona?.nombre ?? "identidad"}.pdf`, "application/pdf"),
          vencimiento: reverso.vencimiento || frente.vencimiento,
          accion: Object.fromEntries(con.candidatos.map((p) => [p.id, p.actual ? "reemplazar" : "nuevo"])),
          candidatos: con.candidatos.map((p) => ({ ...p, actual: p.actual && { ...p.actual, mismoArchivo: false } })),
        };
        setItems((xs) => [...xs.filter((x) => x.key !== a.key && x.key !== b.key), unido]);
        aviso("Frente y reverso de la cédula unidos en una página.");
      } catch (e) {
        aviso(`No se pudo unir la cédula: ${e.detail ?? e.message}. Quedan como dos documentos.`);
      }
    }
  }

  async function cargar(it) {
    const tipo = TIPOS_DOC.find((t) => t.id === it.tipoId);
    if (!tipo || it.personas.length === 0) return;
    cambiar(it.key, { estado: "cargando", error: null });
    const hechos = [];
    try {
      for (const pid of it.personas) {
        const c = it.candidatos.find((p) => p.id === pid);
        // El documento actual solo vale para el tipo detectado: si el usuario cambió el tipo, va como documento nuevo.
        const actual = c?.actual && it.tipoId === it.tipoOriginal ? c.actual : null;
        const accion = actual ? it.accion[pid] ?? "reemplazar" : "nuevo";
        if (accion === "omitir") continue;
        if (accion === "reemplazar" && actual) await subirVersion(actual.id, it.file, { nuevoVencimiento: it.vencimiento || undefined, nota: `Cargar documentación (${it.origen})` });
        else await subirDocumento({ archivo: it.file, trabajadorId: pid, tipoDocumentoId: it.tipoId, fechaEmision: it.emision, fechaVencimiento: it.vencimiento, periodo: tipo.periodico ? it.periodo : undefined });
        hechos.push(pid);
      }
      cambiar(it.key, { estado: "listo" });
      cargarTodo().catch(() => {});
    } catch (e) {
      cambiar(it.key, { estado: "pendiente", error: e.detail ?? e.message, personas: it.personas.filter((p) => !hechos.includes(p)) });
    }
  }

  const pendientes = items.filter((x) => x.estado === "pendiente");
  const listoParaCargar = (it) => it.tipoId && it.personas.length > 0 && (it.tipoId !== it.tipoOriginal || it.personas.some((p) => it.accion[p] !== "omitir"));

  return (
    <>
      <PageHead eyebrow="Operación" title={<>Cargar <span className="mark">documentación</span></>}
        sub="Sube PDF o fotos: se leen, se separan y se propone a qué documento y a qué trabajador corresponde cada uno. Revisa y confirma." />

      <div className="card" style={{ marginBottom: 14, borderStyle: arrastre ? "dashed" : undefined }}
        onDragOver={(e) => { e.preventDefault(); setArrastre(true); }} onDragLeave={() => setArrastre(false)}
        onDrop={(e) => { e.preventDefault(); setArrastre(false); leer(e.dataTransfer.files); }}>
        <div className="card-b" style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <button className="btn btn--red" onClick={() => entrada.current?.click()}><Upload size={15} /> Elegir archivos</button>
          <span className="sub" style={{ fontSize: 12.5 }}>o arrástralos aquí. Un escaneo con varios documentos se separa solo. Los escaneos tardan unos segundos por página.</span>
          <input ref={entrada} type="file" multiple accept="application/pdf,.pdf,image/jpeg,image/png" hidden
            onChange={(e) => { leer(e.target.files); e.target.value = ""; }} />
          {cola.length > 0 && <span style={{ fontSize: 12.5 }}><b>Leyendo…</b> {cola.join(", ")}</span>}
        </div>
      </div>

      {items.length > 0 && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 10, fontSize: 12.5 }}>
          <span className="sub">{pendientes.length} por revisar · {items.filter((x) => x.estado === "listo").length} cargados</span>
          {pendientes.some(listoParaCargar) && <button className="btn btn--sm" onClick={async () => { for (const it of pendientes.filter(listoParaCargar)) await cargar(it); }}>Cargar todos los listos</button>}
          <button className="btn btn--sm btn--quiet" onClick={() => setItems((xs) => xs.filter((x) => x.estado === "pendiente" || x.estado === "cargando"))}>Limpiar terminados</button>
        </div>
      )}

      {items.map((it) => {
        const tipo = TIPOS_DOC.find((t) => t.id === it.tipoId);
        const [ct, cc] = CONF[it.tipoId ? it.confianza : "baja"] ?? CONF.baja;
        const hecho = it.estado === "listo" || it.estado === "descartado";
        const otros = TRABAJADORES.filter((t) => !it.candidatos.some((c) => c.id === t.id)).sort((a, b) => a.apellidos.localeCompare(b.apellidos));
        return (
          <div key={it.key} className="card" style={{ marginBottom: 12, opacity: hecho ? 0.6 : 1 }}>
            <div className="card-h">
              <div className="grow">
                <h2 style={{ display: "flex", gap: 8, alignItems: "center" }}><FileText size={15} /> {tipo?.nombre ?? "Documento sin identificar"}
                  {!hecho && <span className={`badge ${cc}`}>{ct}</span>}
                  {it.estado === "listo" && <span className="badge b-ok"><Check size={11} /> Cargado</span>}
                  {it.estado === "descartado" && <span className="badge b-perm">Descartado</span>}</h2>
                <div className="sub" style={{ fontSize: 11.5 }}>{it.origen} · pág. {it.paginas[0]}{it.paginas[1] !== it.paginas[0] ? `–${it.paginas[1]}` : ""}{it.ocr ? " · leído con OCR" : ""}</div>
              </div>
              {!hecho && <button className="btn btn--icon" title="Descartar" onClick={() => cambiar(it.key, { estado: "descartado" })}><X size={14} /></button>}
            </div>
            {!hecho && (
              <div className="card-b" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div className="sub" style={{ fontSize: 11.5, fontStyle: "italic" }}>«{it.extracto || "Sin texto legible"}…»</div>

                {it.estado === "licencia" ? (
                  <div style={{ fontSize: 13 }}>Es una <b>licencia médica</b>: se registra en su módulo, que lee las fechas y programa el aviso de término.{" "}
                    <button className="btn btn--sm" onClick={() => ir?.("licencias")}>Ir a Licencias médicas</button>{" "}
                    <button className="btn btn--sm btn--quiet" onClick={() => cambiar(it.key, { estado: "pendiente" })}>Cargarla aquí igual</button></div>
                ) : (<>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 10 }}>
                    <label style={{ fontSize: 12, gridColumn: "span 2" }}>Corresponde a
                      <select className="input" value={it.tipoId} onChange={(e) => cambiar(it.key, { tipoId: e.target.value })}>
                        <option value="">— Elegir tipo de documento —</option>
                        {it.alternativas.length > 0 && <optgroup label="Sugeridos">{it.alternativas.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</optgroup>}
                        <optgroup label="Todos">{TIPOS_DOC.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</optgroup>
                      </select></label>
                    <label style={{ fontSize: 12 }}>Emisión<input className="input" type="date" value={it.emision} onChange={(e) => cambiar(it.key, { emision: e.target.value })} /></label>
                    {tipo && (tipo.vence || tipo.esRevision) && <label style={{ fontSize: 12 }}>{tipo.esRevision ? "Considerar revisión" : "Vencimiento"}
                      <input className="input" type="date" value={it.vencimiento} onChange={(e) => cambiar(it.key, { vencimiento: e.target.value })} /></label>}
                    {tipo?.periodico && <label style={{ fontSize: 12 }}>Período<input className="input" type="month" value={it.periodo} onChange={(e) => cambiar(it.key, { periodo: e.target.value })} /></label>}
                  </div>

                  <div style={{ fontSize: 12 }}>Para
                    {it.candidatos.length === 0 && <span className="sub"> — no se reconoció a la persona; elígela:</span>}
                    <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>
                      {it.candidatos.map((p) => {
                        const marcado = it.personas.includes(p.id);
                        const act = it.tipoId === it.tipoOriginal ? p.actual : null;
                        return (
                          <div key={p.id} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 12.5 }}>
                            <label><input type="checkbox" checked={marcado} onChange={() => cambiar(it.key, { personas: marcado ? it.personas.filter((x) => x !== p.id) : [...it.personas, p.id] })} />{" "}
                              <b>{p.nombre}</b> <span className="sub">{p.rut}{p.instalacion ? " · " + p.instalacion : ""}</span></label>
                            {marcado && act && (
                              act.mismoArchivo ? <span className="badge b-perm">Este mismo archivo ya está cargado</span> : (
                                <select className="input" style={{ width: "auto", fontSize: 12, padding: "3px 6px" }} value={it.accion[p.id]}
                                  onChange={(e) => cambiar(it.key, { accion: { ...it.accion, [p.id]: e.target.value } })}>
                                  <option value="reemplazar">Reemplazar versión actual (v{act.version}{act.vence ? `, vence ${fecha(act.vence)}` : ""})</option>
                                  <option value="nuevo">Cargar como documento nuevo</option>
                                  <option value="omitir">No cargar</option>
                                </select>)
                            )}
                            {marcado && !act && <span className="sub" style={{ fontSize: 11.5 }}>Documento nuevo en su ficha</span>}
                          </div>
                        );
                      })}
                      <select className="input" style={{ maxWidth: 420, fontSize: 12 }} value="" onChange={(e) => {
                        const t = TRABAJADORES.find((x) => x.id === e.target.value);
                        if (!t) return;
                        cambiar(it.key, { candidatos: [...it.candidatos, { id: t.id, rut: t.rut, nombre: `${t.nombres} ${t.apellidos}`, instalacion: t.instalacionNombre, actual: null }],
                          personas: [...it.personas, t.id], accion: { ...it.accion, [t.id]: "nuevo" } });
                      }}>
                        <option value="">+ Agregar otra persona…</option>
                        {otros.map((t) => <option key={t.id} value={t.id}>{t.apellidos} {t.nombres} · {t.rut}</option>)}
                      </select>
                    </div>
                  </div>

                  {it.error && <div style={{ color: "var(--red)", fontSize: 12.5 }}>{it.error}</div>}
                  <div><button className="btn btn--red btn--sm" disabled={!listoParaCargar(it) || it.estado === "cargando"} onClick={() => cargar(it)}>
                    {it.estado === "cargando" ? "Cargando…" : "Confirmar y cargar"}</button></div>
                </>)}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
