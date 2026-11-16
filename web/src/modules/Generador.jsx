import React, { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Upload, X, Sparkles } from "lucide-react";
import { api, puede, TRABAJADORES, TIPOS_DOC } from "../datos.js";
import { PageHead, leerBase64, VistaPrevia } from "./_comun.jsx";
import Contratacion from "./Contratacion.jsx";

export default function Generador({ aviso }) {
  const [plantillas, setPlantillas] = useState(null);
  const [versionId, setVersionId] = useState("");
  const [trabajadorId, setTrabajadorId] = useState("");
  const [permitir, setPermitir] = useState(false);
  const [manual, setManual] = useState({});
  const [res, setRes] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  const cargarPlantillas = () =>
    api.plantillas().then((r) => setPlantillas(r.plantillas ?? [])).catch((e) => { aviso(e.message); setPlantillas([]); });
  useEffect(() => { cargarPlantillas(); /* eslint-disable-next-line */ }, []);

  const versiones = useMemo(
    () => (plantillas ?? []).flatMap((p) => p.versiones.map((v) => ({
      id: v.id, label: `${p.codigo} v${v.version} (${v.estado})`, estado: v.estado,
    }))),
    [plantillas],
  );

  const generar = async () => {
    if (!versionId || !trabajadorId) return aviso("Elige plantilla y trabajador");
    setOcupado(true);
    try {
      const r = await api.generar({ templateVersionId: versionId, trabajadorId, datosManuales: manual, permitirSinResolver: permitir });
      setRes(r);
      aviso(`Borrador generado${r.puedeEmitirse ? "" : " (no emitible)"}`);
    } catch (e) { aviso(e.detail ?? e.message); }
    setOcupado(false);
  };

  const emitir = async () => {
    setOcupado(true);
    try { const r = await api.emitirGenerado(res.id); setRes({ ...res, estado: r.estado, descarga: r.descarga }); aviso("Documento emitido"); }
    catch (e) { aviso(e.detail ?? e.message); }
    setOcupado(false);
  };

  return (
    <>
      <PageHead eyebrow="Generador" title={<>Documentos a partir de <span className="mark">plantillas</span></>}
        sub="Lo que ya existe en el sistema no se vuelve a pedir. Falta una variable obligatoria ⇒ no se emite el documento." />

      {puede("personal.crear") && <Contratacion aviso={aviso} />}

      <div className="card" style={{ padding: 16, marginBottom: 14, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
            Plantilla
            <select className="input" value={versionId} onChange={(e) => setVersionId(e.target.value)} style={{ minWidth: 240 }}>
              <option value="">— elegir —</option>
              {versiones.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
            Trabajador
            <select className="input" value={trabajadorId} onChange={(e) => setTrabajadorId(e.target.value)} style={{ minWidth: 240 }}>
              <option value="">— elegir —</option>
              {TRABAJADORES.map((t) => <option key={t.id} value={t.id}>{t.nombres} {t.apellidos} · {t.rut}</option>)}
            </select>
          </label>
          <label style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 6 }}>
            <input type="checkbox" checked={permitir} onChange={(e) => setPermitir(e.target.checked)} /> Permitir borrador con variables sin resolver
          </label>
          <button className="btn btn--red btn--sm" disabled={ocupado} onClick={generar}>Generar</button>
        </div>
        {plantillas && plantillas.length === 0 && (
          <div className="sub" style={{ fontSize: 12 }}>No hay plantillas cargadas. Créalas abajo y sube un archivo .docx.</div>
        )}
      </div>

      {puede("gen.generar") && (
        <ComponerCard aviso={aviso} recargar={cargarPlantillas} />
      )}

      {puede("gen.generar") && (
        <PlantillasCard plantillas={plantillas ?? []} aviso={aviso} recargar={cargarPlantillas} />
      )}

      {res && (
        <div className="card">
          <div className="card-h">
            <div className="grow"><h2>{res.plantilla?.nombre ?? "Documento"} · {res.estado}</h2>
              <div className="sub" style={{ fontSize: 12 }}>
                {res.puedeEmitirse ? "Listo para emitir" : "No emitible: "}
                {!res.puedeEmitirse && (res.requiereRevisionHumana ? "requiere revisión humana" : `faltan ${res.faltantesObligatorias?.join(", ")}`)}
              </div>
            </div>
            {puede("gen.emitir") && res.estado === "BORRADOR" && res.puedeEmitirse && (
              <button className="btn btn--sm btn--red" disabled={ocupado} onClick={emitir}>Emitir</button>
            )}
          </div>
          <div className="tblwrap">
            <table className="tbl">
              <thead><tr><th>Variable</th><th>Origen</th><th>Valor</th></tr></thead>
              <tbody>
                {(res.variables ?? []).map((v) => (
                  <tr key={v.clave} style={{ cursor: "default" }}>
                    <td className="mono">{`{{${v.clave}}}`}</td>
                    <td>{v.origen}</td>
                    <td>{v.resuelta
                      ? <span style={{ background: "var(--red-tint)", padding: "1px 5px", borderRadius: 4 }}>{v.valor}</span>
                      : <span className="badge b-vencido">sin resolver</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {res.reglasAplicadas?.length > 0 && (
            <div style={{ padding: "12px 16px" }}>
              <div className="eyebrow" style={{ fontSize: 10.5, marginBottom: 6 }}>Reglas legales congeladas</div>
              {res.reglasAplicadas.map((r, i) => (
                <div key={i} className="sub" style={{ fontSize: 12 }}>
                  {r.codigo}: {r.error ? <span className="badge b-vencido">{r.error}</span> : <span className="mono">{JSON.stringify(r.valor)}</span>}
                </div>
              ))}
            </div>
          )}
          {res.id && (
            <div style={{ padding: "0 16px 14px" }}><VistaPrevia ruta={`/v1/generador/${res.id}/contenido`} /></div>
          )}
          {res.descarga && (
            <div style={{ padding: "0 16px 14px" }}>
              <a className="btn btn--sm" href={res.descarga} target="_blank" rel="noopener">Descargar .docx</a>
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** Crear plantillas y subir sus versiones .docx desde la plataforma. */
function PlantillasCard({ plantillas, aviso, recargar }) {
  const [codigo, setCodigo] = useState("");
  const [nombre, setNombre] = useState("");
  const [tipoDocId, setTipoDocId] = useState(TIPOS_DOC[0]?.id ?? "");
  const [ocupado, setOcupado] = useState(false);
  const fileRefs = useRef({});

  const crear = async () => {
    if (!codigo || !nombre || !tipoDocId) return aviso("Completa código, nombre y tipo");
    setOcupado(true);
    try { await api.crearPlantilla({ codigo, nombre, tipoDocId }); aviso(`Plantilla ${codigo} creada`); setCodigo(""); setNombre(""); await recargar(); }
    catch (e) { aviso(e.detail ?? e.message); }
    setOcupado(false);
  };

  const subir = async (plantillaId, file) => {
    if (!file) return;
    if (file.name && !file.name.toLowerCase().endsWith(".docx")) return aviso("El archivo debe ser .docx");
    setOcupado(true);
    try {
      const docxBase64 = await leerBase64(file);
      const r = await api.subirVersionPlantilla(plantillaId, { docxBase64, variables: [] });
      aviso(`Versión ${r.version} subida · variables: ${r.detectadas?.join(", ") || "ninguna"}`);
      await recargar();
    } catch (e) { aviso(e.detail ?? e.message); }
    setOcupado(false);
    if (fileRefs.current[plantillaId]) fileRefs.current[plantillaId].value = "";
  };

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-h"><div className="grow"><h2>Plantillas</h2>
        <div className="sub">Sube el .docx con marcadores <span className="mono">{"{{VARIABLE}}"}</span>. Se detectan al subir.</div></div></div>
      <div className="card-b" style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end", borderBottom: "1px solid var(--line-2)", paddingBottom: 14 }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Código
          <input className="input" value={codigo} onChange={(e) => setCodigo(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} placeholder="contrato_indefinido" style={{ minWidth: 180 }} />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Nombre
          <input className="input" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Contrato indefinido" style={{ minWidth: 200 }} />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Tipo de documento
          <select className="input" value={tipoDocId} onChange={(e) => setTipoDocId(e.target.value)}>
            {TIPOS_DOC.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
          </select>
        </label>
        <button className="btn btn--sm btn--red" disabled={ocupado} onClick={crear}><Plus size={13} /> Crear plantilla</button>
      </div>
      {plantillas.length === 0 ? (
        <div className="card-b"><span className="sub" style={{ fontSize: 12 }}>Aún no hay plantillas.</span></div>
      ) : (
        <div className="tblwrap">
          <table className="tbl">
            <thead><tr><th>Código</th><th>Nombre</th><th>Versiones</th><th>Subir .docx</th></tr></thead>
            <tbody>
              {plantillas.map((p) => (
                <tr key={p.id} style={{ cursor: "default" }}>
                  <td className="mono">{p.codigo}</td>
                  <td>{p.nombre}</td>
                  <td className="mono">{p.versiones.map((v) => `v${v.version}`).join(", ") || "—"}</td>
                  <td>
                    <label className="btn btn--sm btn--quiet" style={{ cursor: "pointer" }}>
                      <Upload size={13} /> Subir
                      <input ref={(el) => (fileRefs.current[p.id] = el)} type="file" accept=".docx"
                        style={{ display: "none" }} disabled={ocupado}
                        onChange={(e) => subir(p.id, e.target.files?.[0])} />
                    </label>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/**
 * Compone una plantilla DENTRO de la plataforma: se escribe el cuerpo con
 * marcadores {{VARIABLE}} y el servidor arma el .docx con el logo institucional
 * y el bloque de firmas estándar (representante legal + trabajador). No hay que
 * subir ningún archivo.
 */
function ComponerCard({ aviso, recargar }) {
  const [abierto, setAbierto] = useState(false);
  const [codigo, setCodigo] = useState("");
  const [nombre, setNombre] = useState("");
  const [tipoDocId, setTipoDocId] = useState(TIPOS_DOC[0]?.id ?? "");
  const [titulo, setTitulo] = useState("");
  const [cuerpo, setCuerpo] = useState("");
  const [vars, setVars] = useState([{ clave: "", etiqueta: "" }]);
  const [ocupado, setOcupado] = useState(false);
  const cuerpoRef = useRef(null);

  const setVar = (i, k, val) =>
    setVars((xs) => xs.map((x, j) => (j === i ? { ...x, [k]: val } : x)));
  const quitarVar = (i) => setVars((xs) => xs.filter((_, j) => j !== i));
  const insertar = (clave) => {
    if (!clave) return;
    const el = cuerpoRef.current;
    const marca = `{{${clave}}}`;
    if (el && typeof el.selectionStart === "number") {
      const p = el.selectionStart;
      setCuerpo((c) => c.slice(0, p) + marca + c.slice(el.selectionEnd));
    } else setCuerpo((c) => c + marca);
  };

  const limpiar = () => { setCodigo(""); setNombre(""); setTitulo(""); setCuerpo(""); setVars([{ clave: "", etiqueta: "" }]); };

  const crear = async () => {
    if (!codigo || !nombre || !tipoDocId) return aviso("Completa código, nombre y tipo");
    if (!titulo.trim() || cuerpo.trim().length < 5) return aviso("Escribe un título y el cuerpo del documento");
    const variables = vars
      .map((v) => ({ clave: v.clave.trim().toUpperCase(), etiqueta: v.etiqueta.trim(), obligatoria: true }))
      .filter((v) => v.clave && v.etiqueta);
    setOcupado(true);
    try {
      const p = await api.crearPlantilla({ codigo, nombre, tipoDocId });
      const r = await api.componerPlantilla(p.id, { titulo, cuerpo, variables });
      aviso(`Plantilla ${codigo} v${r.version} lista · variables: ${r.variables.join(", ")}`);
      limpiar(); setAbierto(false);
      await recargar();
    } catch (e) { aviso(e.detail ?? e.message); }
    setOcupado(false);
  };

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-h">
        <div className="grow"><h2>Componer una plantilla</h2>
          <div className="sub">Se escribe aquí, sin subir ningún .docx. El logo institucional y el bloque de firmas
            (representante legal con RUT de la empresa + trabajador con su nombre y RUT) se añaden solos.</div></div>
        <button className="btn btn--sm btn--red" onClick={() => setAbierto((x) => !x)}>
          <Sparkles size={13} /> {abierto ? "Cerrar" : "Nueva desde cero"}
        </button>
      </div>

      {abierto && (
        <div className="card-b" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Código
              <input className="input" value={codigo} placeholder="contrato_indefinido" style={{ minWidth: 180 }}
                onChange={(e) => setCodigo(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Nombre
              <input className="input" value={nombre} placeholder="Contrato de trabajo indefinido" style={{ minWidth: 220 }}
                onChange={(e) => setNombre(e.target.value)} />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Tipo de documento
              <select className="input" value={tipoDocId} onChange={(e) => setTipoDocId(e.target.value)}>
                {TIPOS_DOC.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
              </select>
            </label>
          </div>

          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Título del documento
            <input className="input" value={titulo} placeholder="CONTRATO INDIVIDUAL DE TRABAJO"
              onChange={(e) => setTitulo(e.target.value)} />
          </label>

          <div>
            <div className="eyebrow" style={{ fontSize: 10.5, marginBottom: 6 }}>Variables</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {vars.map((v, i) => (
                <div key={i} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input className="input mono" style={{ maxWidth: 200 }} value={v.clave} placeholder="SUELDO_BASE"
                    onChange={(e) => setVar(i, "clave", e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ""))} />
                  <input className="input" style={{ flex: 1 }} value={v.etiqueta} placeholder="Sueldo base mensual"
                    onChange={(e) => setVar(i, "etiqueta", e.target.value)} />
                  <button className="btn btn--sm btn--quiet" title="Insertar en el cuerpo"
                    onClick={() => insertar(v.clave.trim().toUpperCase())}>Insertar</button>
                  {vars.length > 1 && (
                    <button className="btn btn--sm btn--quiet" onClick={() => quitarVar(i)} aria-label="Quitar"><X size={13} /></button>
                  )}
                </div>
              ))}
            </div>
            <button className="btn btn--sm btn--quiet" style={{ marginTop: 6 }}
              onClick={() => setVars((xs) => [...xs, { clave: "", etiqueta: "" }])}><Plus size={13} /> Añadir variable</button>
          </div>

          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Cuerpo del documento
            <textarea ref={cuerpoRef} className="input" rows={12} value={cuerpo}
              onChange={(e) => setCuerpo(e.target.value)} style={{ fontFamily: "inherit", lineHeight: 1.5 }}
              placeholder={"En Santiago, a {{FECHA}}, entre {{EMPRESA_RAZON_SOCIAL}}…\n\nDeja una línea en blanco entre párrafos. Escribe {{ASI}} las variables o usa el botón Insertar."} />
          </label>
          <div className="sub" style={{ fontSize: 11.5 }}>
            No hace falta escribir el bloque de firmas: se añade automáticamente al final.
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn btn--sm btn--red" disabled={ocupado} onClick={crear}>
              {ocupado ? "Creando…" : "Crear plantilla"}
            </button>
            <button className="btn btn--sm" disabled={ocupado} onClick={() => { limpiar(); setAbierto(false); }}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}
