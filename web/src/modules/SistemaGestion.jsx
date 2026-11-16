import React, { useEffect, useMemo, useRef, useState } from "react";
import { X, Plus, Upload, Download, FolderClosed, ChevronLeft, Pencil, Trash2, PenLine } from "lucide-react";
import { api, puede, descargarZipSgi } from "../datos.js";
import { PageHead, Empty, Chips, EstadoBadge, fmtFecha, leerBase64, clicable, VistaPrevia, useGuardado } from "./_comun.jsx";

const ESTADO_CLS = {
  EN_PROCESO: "b-perm", PARA_FIRMA: "b-pronto", APROBADO: "b-ok",
};
const ESTADOS = ["EN_PROCESO", "PARA_FIRMA", "APROBADO"];
// [clave, etiqueta, prefijo] — pauta Tipo-Área-Correlativo (PR-GOS-001)
const TIPOS_SGI = [
  ["manual", "Manual", "MA"], ["procedimiento", "Procedimiento", "PR"], ["instructivo", "Instructivo", "IN"],
  ["politica", "Política", "PO"], ["matriz", "Matriz / Tabla", "MT"], ["plan", "Plan", "PL"],
  ["programa", "Programa", "PG"], ["registro", "Registro / Informe / Reporte", "RG"],
  ["formulario", "Formulario / Lista", "FO"], ["mapa", "Mapa / Flujo / Esquema", "FL"],
  ["externo", "Documento externo", "DE"], ["lista", "Lista", "LIS"],
];
/** Sistema cuyos documentos se agrupan en capítulos 1-8 (un despliegue por capítulo). */
const SISTEMA_CAPITULOS = "ISO18788";
const CAPITULOS = [1, 2, 3, 4, 5, 6, 7, 8];
const MIME_OK = {
  "application/pdf": "PDF",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word",
  "application/msword": "Word",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel",
  "application/vnd.ms-excel": "Excel",
};

const transicionar = (id, destino) => {
  if (destino === "APROBADO") return api.aprobarSgi(id);
  return api.transicionSgi(id, destino);
};

export default function SistemaGestion({ aviso }) {
  const [procesos, setProcesos] = useState(null);
  const [procId, setProcId] = useGuardado("sgi.sistema", null); // null = grilla de "sistemas" (cajones)
  const [selId, setSelId] = useGuardado("sgi.doc", null); // documento abierto en el panel
  const [rv, setRv] = useState(0); // sube cuando cambia el archivo: fuerza a la vista previa a pedirlo de nuevo
  const [filas, setFilas] = useState(null);
  const [estado, setEstado] = useState(undefined);
  const [sel, setSel] = useState(null);
  const [edit, setEdit] = useState(null); // campos en edición del documento abierto
  const [ocupado, setOcupado] = useState(false);
  const [nuevo, setNuevo] = useState(false);
  const [creandoProceso, setCreandoProceso] = useState(false);
  const archivoRef = useRef(null);

  const cargarProcesos = async () => {
    try {
      const ps = (await api.sgiProcesos()).procesos ?? [];
      setProcesos(ps);
      if (procId && !ps.some((p) => p.id === procId)) { setProcId(null); setSelId(null); } // el sistema recordado ya no existe
    } catch (e) { aviso(e.message); setProcesos([]); }
  };
  useEffect(() => { cargarProcesos(); if (selId) abrir(selId); /* eslint-disable-next-line */ }, []);

  const cargarFilas = async () => {
    if (!procId) return;
    try { setFilas((await api.sgi({ procesoId: procId, estado })).filas ?? []); }
    catch (e) { aviso(e.message); setFilas([]); }
  };
  useEffect(() => { setFilas(null); cargarFilas(); /* eslint-disable-next-line */ }, [procId, estado]);

  const cargar = async () => { await Promise.all([cargarProcesos(), cargarFilas()]); };

  const procesoActual = useMemo(() => procesos?.find((p) => p.id === procId), [procesos, procId]);

  const renombrarSistema = async () => {
    const nombre = prompt(`Nuevo nombre para ${procesoActual.codigo} (el código no cambia):`, procesoActual.nombre)?.trim();
    if (!nombre || nombre === procesoActual.nombre) return;
    try { await api.renombrarProcesoSgi(procId, nombre); await cargarProcesos(); aviso("Sistema renombrado"); }
    catch (e) { aviso(e.detail ?? e.message); }
  };

  const eliminarSistema = async () => {
    if (!confirm(`¿Eliminar el sistema ${procesoActual.codigo} · ${procesoActual.nombre}? Está vacío.`)) return;
    try { await api.eliminarProcesoSgi(procId); setProcId(null); await cargarProcesos(); aviso("Sistema eliminado"); }
    catch (e) { aviso(e.detail ?? e.message); }
  };

  const crearSistema = async (codigo, nombre) => {
    setOcupado(true);
    try {
      const p = await api.crearProcesoSgi({ codigo, nombre });
      setCreandoProceso(false);
      await cargarProcesos();
      setProcId(p.id);
    } catch (e) { aviso(e.detail ?? e.message); }
    setOcupado(false);
  };

  const abrir = async (id) => {
    setEdit(null);
    try { setSel(await api.sgiDetalle(id)); setSelId(id); } catch (e) { setSelId(null); aviso(e.message); }
  };
  const cerrarSel = () => { setSel(null); setSelId(null); };

  const empezarEdicion = () => setEdit({
    titulo: sel.titulo, fechaRevision: sel.fechaRevision ? String(sel.fechaRevision).slice(0, 10) : "",
    ciclo: sel.cicloRevisionMeses, referenciaLegal: sel.referenciaLegal ?? "", capitulo: sel.capitulo ?? "",
    ...(() => { const m = sel.codigo.match(/^([A-Z]+)-([A-Z0-9]+)-(d+)$/); return { tipo: sel.tipo, area: m?.[2] ?? "", numero: m ? String(Number(m[3])) : "" }; })(),
  });

  const guardarEdicion = async () => {
    setOcupado(true);
    try {
      await api.editarSgi(sel.id, {
        titulo: edit.titulo, cicloRevisionMeses: Number(edit.ciclo),
        fechaRevision: edit.fechaRevision || null, referenciaLegal: edit.referenciaLegal.trim() || null,
        tipo: edit.tipo, ...(edit.area ? { area: edit.area } : {}), ...(edit.numero ? { correlativo: Number(edit.numero) } : {}),
        ...(sel.proceso?.codigo === SISTEMA_CAPITULOS ? { capitulo: edit.capitulo ? Number(edit.capitulo) : null } : {}),
      });
      setEdit(null);
      aviso("Cambios guardados");
      await refrescarSel();
    } catch (e) { aviso(e.detail ?? (e.errores ? e.errores.map((x) => x.mensaje).join(" · ") : e.message)); }
    setOcupado(false);
  };
  const refrescarSel = async () => { if (sel) setSel(await api.sgiDetalle(sel.id)); setRv((n) => n + 1); await cargar(); };

  const hacerTransicion = async (destino) => {
    setOcupado(true);
    try {
      await transicionar(sel.id, destino);
      aviso(`Documento → ${destino.replace(/_/g, " ")}`);
      await refrescarSel();
    } catch (e) { aviso(e.detail ?? e.message); }
    setOcupado(false);
  };

  const subirArchivo = async (file) => {
    if (!file) return;
    if (!MIME_OK[file.type]) return aviso("Solo PDF o Word (.docx)");
    if (file.size > 18 * 1024 * 1024) return aviso("El archivo supera 18 MB");
    setOcupado(true);
    try {
      const base64 = await leerBase64(file);
      await api.subirArchivoSgi(sel.id, { base64, nombre: file.name, mime: file.type });
      aviso("Archivo cargado");
      await refrescarSel();
    } catch (e) { aviso(e.detail ?? e.message); }
    setOcupado(false);
    if (archivoRef.current) archivoRef.current.value = "";
  };

  const firmarDocumento = async () => {
    if (!confirm(`Firmar ${sel.codigo}\n\nSe agregará el oficio de aprobación firmado por el Gerente General (como última página, o última hoja en los Excel), con la fecha de hoy y el siguiente número correlativo, y el documento pasará a APROBADO. ¿Continuar?`)) return;
    setOcupado(true);
    try {
      const r = await api.firmarSgi(sel.id);
      aviso(`${r.codigo} firmado · Oficio ${r.oficio}`);
      await refrescarSel();
    } catch (e) { aviso(e.detail ?? e.message); }
    setOcupado(false);
  };

  const quitarFirma = async () => {
    const oficio = `GOS-${String(sel.oficioNumero).padStart(3, "0")}/${sel.oficioAnio}`;
    if (!confirm(`¿Quitar la firma de ${sel.codigo}?\n\nSe eliminará del documento la hoja completa del oficio ${oficio} y volverá al estado PARA FIRMA. El número de oficio queda liberado. Esta acción no se puede deshacer.`)) return;
    setOcupado(true);
    try {
      await api.quitarFirmaSgi(sel.id);
      aviso(`Firma quitada · ${sel.codigo} volvió a PARA FIRMA`);
      await refrescarSel();
    } catch (e) { aviso(e.detail ?? e.message); }
    setOcupado(false);
  };

  const eliminarDocumento = async () => {
    if (!confirm(`¿Eliminar ${sel.codigo} · ${sel.titulo}? Se borra también su archivo y no se puede deshacer.`)) return;
    setOcupado(true);
    try {
      await api.eliminarSgi(sel.id);
      cerrarSel();
      aviso(`${sel.codigo} eliminado`);
      await cargar();
    } catch (e) { aviso(e.detail ?? e.message); }
    setOcupado(false);
  };

  const descargar = async () => {
    try { const { url } = await api.descargarArchivoSgi(sel.id); window.open(url, "_blank", "noopener"); }
    catch (e) { aviso(e.detail ?? e.message); }
  };

  const tabla = (lista) => (
    <div className="tblwrap">
      <table className="tbl">
        <thead><tr><th>Código</th><th>Título</th><th>Ver.</th><th>Estado</th><th>Archivo</th><th>Próxima revisión</th></tr></thead>
        <tbody>
          {lista.map((f) => (
            <tr key={f.id + f.version} onClick={() => abrir(f.id)}>
              <td className="mono">{f.codigo}</td>
              <td>{f.titulo}</td>
              <td className="mono">{f.version}</td>
              <td><EstadoBadge estado={f.estado} mapa={ESTADO_CLS} /></td>
              <td>{f.tieneArchivo ? <span className="badge b-ok">sí</span> : <span className="sub" style={{ fontSize: 12 }}>—</span>}</td>
              <td>{fmtFecha(f.fechaRevision)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const bajarZip = async () => {
    setOcupado(true);
    try { await descargarZipSgi(procId, estado ?? "TODOS", procesoActual?.codigo ?? "sgi"); }
    catch (e) { aviso(e.message); }
    setOcupado(false);
  };

  // ── Grilla de sistemas (cajones/procesos) ───────────────────────────────
  if (!procId) {
    return (
      <>
        <PageHead eyebrow="Sistema de gestión" title={<>Sistemas <span className="mark">integrados</span></>}
          sub="Cada sistema (p. ej. SEG, calidad, medioambiente) agrupa sus propios documentos SGI.">
          {puede("sgi.crear") && (
            <button className="btn btn--red" onClick={() => setCreandoProceso(true)}><Plus size={15} /> Nuevo sistema</button>
          )}
        </PageHead>

        {creandoProceso && (
          <FormNuevoProceso aviso={aviso} ocupado={ocupado}
            cerrar={() => setCreandoProceso(false)} crear={crearSistema} />
        )}

        {procesos === null ? null : procesos.length === 0 ? (
          <Empty title="Todavía no hay sistemas" hint="Crea el primero (p. ej. SEG) con «Nuevo sistema»." />
        ) : (
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))" }}>
            {[...procesos].sort((a, b) => (b.codigo === "FORMATOS") - (a.codigo === "FORMATOS")).map((p) => {
              const base = p.codigo === "FORMATOS";
              return (
                <div key={p.id} className="card" style={{ cursor: "pointer", ...(base ? { background: "var(--red)", borderColor: "var(--red)", color: "#fff" } : {}) }}
                  {...clicable(() => setProcId(p.id))}>
                  <div className="card-b">
                    <div className="ic" style={{ marginBottom: 12, ...(base ? { background: "rgba(255,255,255,.18)", color: "#fff" } : {}) }}>
                      <FolderClosed size={15} />
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: base ? "rgba(255,255,255,.75)" : "var(--faint)", marginBottom: 2 }}>
                      {base ? "Sistema base" : p.codigo}
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 14.5 }}>{p.nombre}</div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </>
    );
  }

  // ── Documentos de un sistema puntual ────────────────────────────────────
  return (
    <>
      <PageHead eyebrow="Sistema de gestión" title={<>{procesoActual?.codigo} · {procesoActual?.nombre}</>}
        sub="Máquina de estados del SGI: EN PROCESO → PARA FIRMA → APROBADO.">
        <button className="btn btn--quiet" onClick={() => { setProcId(null); cerrarSel(); }}>
          <ChevronLeft size={15} /> Todos los sistemas
        </button>
        {puede("sgi.crear") && procesoActual && procesoActual.codigo !== "FORMATOS" && (
          <button className="btn btn--quiet" onClick={renombrarSistema}><Pencil size={15} /> Renombrar</button>
        )}
        {puede("sgi.crear") && procesoActual?.documentos === 0 && procesoActual.codigo !== "FORMATOS" && (
          <button className="btn btn--quiet" style={{ color: "var(--red)" }} onClick={eliminarSistema}>
            <Trash2 size={15} /> Eliminar sistema
          </button>
        )}
        <button className="btn" disabled={ocupado} onClick={bajarZip}
          title="Descarga un ZIP con los archivos del sistema, según el estado elegido (todos los estados si no hay filtro)">
          <Download size={15} /> {ocupado ? "Preparando ZIP…" : `Descargar ${estado ? estado.replace(/_/g, " ").toLowerCase() : "todo"} (ZIP)`}
        </button>
        {puede("sgi.crear") && (
          <button className="btn btn--red" onClick={() => setNuevo(true)}><Plus size={15} /> Nuevo documento</button>
        )}
      </PageHead>

      {nuevo && (
        <FormNuevoDocumento procesos={procesos} procesoInicial={procId} aviso={aviso}
          cerrar={() => setNuevo(false)}
          terminado={async () => { setNuevo(false); await cargar(); }} />
      )}

      <div className="card" style={{ padding: 16, marginBottom: 14 }}>
        <Chips valor={estado} onChange={setEstado}
          opciones={[{ valor: undefined, label: "Todos los estados" }, ...ESTADOS.map((e) => ({ valor: e, label: e.replace(/_/g, " ") }))]} />
      </div>

      {procesoActual?.codigo === SISTEMA_CAPITULOS && filas ? (
        // Un despliegue por capítulo; los documentos sin capítulo (no debería haber) caen en "Sin capítulo".
        [...CAPITULOS, null].map((n) => {
          const lista = filas.filter((f) => (f.capitulo ?? null) === n);
          if (n === null && !lista.length) return null;
          return (
            <details key={n ?? "sin"} className="card" style={{ marginBottom: 10 }}>
              <summary style={{ padding: "14px 16px", cursor: "pointer", fontWeight: 600, display: "flex", gap: 10, alignItems: "center" }}>
                {n ? `Capítulo ${n}` : "Sin capítulo"}
                <span className="badge b-perm">{lista.length}</span>
              </summary>
              {lista.length ? tabla(lista) : <div className="sub" style={{ padding: "0 16px 16px" }}>Sin documentos en este capítulo.</div>}
            </details>
          );
        })
      ) : (
        <div className="card">
          {filas === null ? (
            <div style={{ padding: 24 }} className="sub">Cargando…</div>
          ) : filas.length === 0 ? (
            <Empty title="Sin documentos" hint="Crea el primer documento de este sistema con «Nuevo documento»." />
          ) : tabla(filas)}
        </div>
      )}

      {sel && (
        <div className="drawer">
          <div className="drawer-h">
            <div className="grow">
              <div className="eyebrow">{sel.proceso?.codigo} · {sel.proceso?.nombre}</div>
              <h2 style={{ marginTop: 4 }}>{sel.codigo} — {sel.titulo}</h2>
              <div style={{ marginTop: 8 }}><EstadoBadge estado={sel.estado} mapa={ESTADO_CLS} /></div>
            </div>
            {puede("sgi.crear") && !edit && (
              <button className="btn btn--sm btn--quiet" disabled={ocupado} onClick={empezarEdicion}><Pencil size={14} /> Editar</button>
            )}
            {puede("sgi.obsoletizar") && sel.estado === "EN_PROCESO" && (
              <button className="btn btn--sm btn--quiet" style={{ color: "var(--red)" }} disabled={ocupado} onClick={eliminarDocumento}>
                <Trash2 size={14} /> Eliminar
              </button>
            )}
            <button className="btn btn--icon btn--quiet" onClick={cerrarSel} aria-label="Cerrar"><X size={16} /></button>
          </div>
          <div className="drawer-b">
            {edit && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 14, marginBottom: 14, borderRadius: 10, background: "var(--canvas)" }}>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, flex: 2, minWidth: 150 }}>Tipo
                    <select className="input" value={edit.tipo} onChange={(e) => setEdit({ ...edit, tipo: e.target.value })}>
                      {TIPOS_SGI.map(([k, l, c]) => <option key={k} value={k}>{c} · {l}</option>)}
                    </select>
                  </label>
                  <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, flex: 2, minWidth: 150 }}>Área
                    <select className="input" value={edit.area} onChange={(e) => setEdit({ ...edit, area: e.target.value })}>
                      {!AREAS_SGI.some(([c]) => c === edit.area) && edit.area && <option value={edit.area}>{edit.area}</option>}
                      {AREAS_SGI.map(([c, n]) => <option key={c} value={c}>{c} · {n}</option>)}
                    </select>
                  </label>
                  <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, flex: 1, minWidth: 80 }}>N°
                    <input className="input" type="number" min="1" max="999" value={edit.numero} onChange={(e) => setEdit({ ...edit, numero: e.target.value })} />
                  </label>
                </div>
                <div className="sub" style={{ fontSize: 11.5 }}>Código resultante: <b className="mono">{(TIPOS_SGI.find((t) => t[0] === edit.tipo)?.[2] ?? "")}-{edit.area}-{String(edit.numero || 0).padStart(3, "0")}</b></div>
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Título
                  <input className="input" value={edit.titulo} onChange={(e) => setEdit({ ...edit, titulo: e.target.value })} />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Próxima revisión
                  <input className="input" type="date" value={edit.fechaRevision} onChange={(e) => setEdit({ ...edit, fechaRevision: e.target.value })} />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Ciclo de revisión (meses)
                  <input className="input" type="number" min="1" max="120" style={{ maxWidth: 120 }} value={edit.ciclo}
                    onChange={(e) => setEdit({ ...edit, ciclo: e.target.value })} />
                </label>
                {sel.proceso?.codigo === SISTEMA_CAPITULOS && (
                  <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Capítulo
                    <select className="input" value={edit.capitulo} onChange={(e) => setEdit({ ...edit, capitulo: e.target.value })}>
                      <option value="">Sin capítulo</option>
                      {CAPITULOS.map((n) => <option key={n} value={n}>Capítulo {n}</option>)}
                    </select>
                  </label>
                )}
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Referencia legal
                  <input className="input" value={edit.referenciaLegal} onChange={(e) => setEdit({ ...edit, referenciaLegal: e.target.value })} />
                </label>
                <div style={{ display: "flex", gap: 8 }}>
                  <button className="btn btn--sm" disabled={ocupado} onClick={() => setEdit(null)}>Cancelar</button>
                  <button className="btn btn--sm btn--red" disabled={ocupado || edit.titulo.trim().length < 3} onClick={guardarEdicion}>Guardar cambios</button>
                </div>
                <div className="sub" style={{ fontSize: 11.5 }}>La versión no se puede cambiar. Con el documento firmado, el código tampoco.</div>
              </div>
            )}
            <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div><div className="eyebrow" style={{ fontSize: 10.5 }}>Versión</div><div className="mono">{sel.version}</div></div>
              <div><div className="eyebrow" style={{ fontSize: 10.5 }}>Ciclo de revisión</div><div>{sel.cicloRevisionMeses} meses</div></div>
              {sel.oficioNumero && (
                <div><div className="eyebrow" style={{ fontSize: 10.5 }}>Oficio de aprobación</div>
                  <div className="mono">GOS-{String(sel.oficioNumero).padStart(3, "0")}/{sel.oficioAnio}</div></div>
              )}
              {sel.firmadoEn && (
                <div><div className="eyebrow" style={{ fontSize: 10.5 }}>Firmado</div><div>{fmtFecha(sel.firmadoEn)}</div></div>
              )}
              {sel.proceso?.codigo === SISTEMA_CAPITULOS && (
                <div><div className="eyebrow" style={{ fontSize: 10.5 }}>Capítulo</div><div>{sel.capitulo ? `Capítulo ${sel.capitulo}` : "—"}</div></div>
              )}
              <div><div className="eyebrow" style={{ fontSize: 10.5 }}>Tipo</div><div>{sel.tipo}</div></div>
              <div><div className="eyebrow" style={{ fontSize: 10.5 }}>Elaboró</div><div>{sel.elaboradoPor ?? "—"}</div></div>
              <div><div className="eyebrow" style={{ fontSize: 10.5 }}>Aprobó</div><div>{sel.aprobadoPor ?? "—"}</div></div>
              <div><div className="eyebrow" style={{ fontSize: 10.5 }}>Aprobación</div><div>{fmtFecha(sel.fechaAprobacion)}</div></div>
              <div><div className="eyebrow" style={{ fontSize: 10.5 }}>Próxima revisión</div><div>{fmtFecha(sel.fechaRevision)}</div></div>
            </div>

            <div style={{ marginTop: 16 }}>
              <div className="eyebrow" style={{ fontSize: 10.5, marginBottom: 6 }}>Archivo</div>
              {sel.tieneArchivo && (
                <div style={{ marginBottom: 10 }}><VistaPrevia key={`${sel.id}-${rv}`} ruta={`/v1/sgi/${sel.id}/archivo/contenido`} /></div>
              )}
              {sel.tieneArchivo && (
                <button className="btn btn--sm" onClick={descargar}><Download size={13} /> {sel.nombreDescarga ?? "Descargar"}</button>
              )}
              {puede("sgi.crear") && (
                <label className="btn btn--sm btn--quiet" style={{ marginLeft: sel.tieneArchivo ? 8 : 0, cursor: "pointer" }}>
                  <Upload size={13} /> {sel.tieneArchivo ? "Reemplazar" : "Cargar archivo"}
                  <input ref={archivoRef} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx" style={{ display: "none" }}
                    disabled={ocupado} onChange={(e) => subirArchivo(e.target.files?.[0])} />
                </label>
              )}
              {!sel.tieneArchivo && !puede("sgi.crear") && <span className="sub" style={{ fontSize: 12 }}>Sin archivo.</span>}
            </div>

            {sel.referenciaLegal && (
              <div style={{ marginTop: 14 }}>
                <div className="eyebrow" style={{ fontSize: 10.5 }}>Referencia legal</div>
                <div className="sub">{sel.referenciaLegal}</div>
              </div>
            )}
          </div>
          <div className="drawer-f">
            {sel.puedeFirmar && (
              <button className="btn btn--sm btn--red" disabled={ocupado} onClick={firmarDocumento}>
                <PenLine size={14} /> Firmar
              </button>
            )}
            {sel.puedeQuitarFirma && (
              <button className="btn btn--sm btn--quiet" style={{ color: "var(--red)" }} disabled={ocupado} onClick={quitarFirma}>
                <Trash2 size={14} /> Quitar firma
              </button>
            )}
            {puede("sgi.aprobar")
              ? (sel.transiciones ?? []).map((t) => (
                  <button key={t} className={`btn btn--sm ${t === "EN_PROCESO" ? "" : "btn--red"}`}
                    disabled={ocupado} onClick={() => hacerTransicion(t)}>
                    {t.replace(/_/g, " ")}
                  </button>
                ))
              : <span className="sub">Tu rol no permite mover documentos del SGI.</span>}
            {puede("sgi.aprobar") && !(sel.transiciones ?? []).length && <span className="sub">Estado terminal.</span>}
          </div>
        </div>
      )}
    </>
  );
}

const AREAS_SGI = [
  ["COM", "Comercial"], ["RES", "Reclutamiento y Selección"], ["RHH", "Recursos Humanos"],
  ["POV", "Post Venta"], ["PARA", "Procesos de Apoyo"], ["GOS", "Sistema de Gestión de OSP"],
  ["OPE", "Operacional"], ["ADM", "Administrativo"], ["REG", "Regulatorio"],
  ["ING", "Ingeniería"], ["PRO", "Proyectos"], ["SER", "Servicios"],
  ["OSP", "Operaciones de Seguridad Privada"],
];

/** Alta de un documento SGI dentro del sistema abierto. El código sale de dos selectores en cascada: Tipo → Área. */
function FormNuevoDocumento({ procesos, procesoInicial, cerrar, terminado, aviso }) {
  const sistema = procesos.find((p) => p.id === procesoInicial) ?? procesos[0];
  const [tipo, setTipo] = useState("");
  const [area, setArea] = useState("");
  const [titulo, setTitulo] = useState("");
  const [ciclo, setCiclo] = useState(12);
  const [capitulo, setCapitulo] = useState("");
  const [opciones, setOpciones] = useState([]); // números libres cerca de los usados
  const [numero, setNumero] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const porCapitulos = sistema?.codigo === SISTEMA_CAPITULOS;
  useEffect(() => {
    setNumero(""); setOpciones([]);
    if (tipo && area) api.correlativosSgi(tipo, area, sistema.id).then((r) => setOpciones(r.opciones)).catch(() => {});
  }, [tipo, area]);

  const prefijo = TIPOS_SGI.find((t) => t[0] === tipo)?.[2];
  const codigo = prefijo && area && numero ? `${prefijo}-${area}-${String(numero).padStart(3, "0")}` : null;

  const crear = async () => {
    setOcupado(true);
    try {
      const d = await api.crearDocumentoSgi({
        procesoId: sistema.id, tipo, area, titulo, cicloRevisionMeses: Number(ciclo), correlativo: Number(numero),
        ...(porCapitulos ? { capitulo: Number(capitulo) } : {}),
      });
      aviso(`Creado ${d.codigo}`);
      await terminado();
    } catch (e) { aviso(e.detail ?? (e.errores ? e.errores.map((x) => x.mensaje).join(" · ") : e.message)); }
    setOcupado(false);
  };

  return (
    <>
      <div className="scrim" onClick={ocupado ? undefined : cerrar} />
      <aside className="drawer" role="dialog" aria-label="Nuevo documento SGI">
        <div className="drawer-h">
          <div className="grow"><div className="eyebrow">{sistema?.nombre}</div>
            <h2 style={{ fontSize: 17, marginTop: 4 }}>Nuevo documento</h2></div>
          <button className="btn btn--icon btn--quiet" onClick={cerrar} aria-label="Cerrar"><X size={17} /></button>
        </div>
        <div className="drawer-b" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>1. Tipo de documento
            <select className="input" value={tipo} onChange={(e) => setTipo(e.target.value)}>
              <option value="">Selecciona un tipo…</option>
              {TIPOS_SGI.map(([k, l, c]) => <option key={k} value={k}>{c} · {l}</option>)}
            </select>
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>2. Área o sistema responsable
            <select className="input" value={area} onChange={(e) => setArea(e.target.value)} disabled={!tipo}>
              <option value="">{tipo ? "Selecciona un área…" : "Primero elige el tipo"}</option>
              {AREAS_SGI.map(([c, n]) => <option key={c} value={c}>{c} · {n}</option>)}
            </select>
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>3. Número (libres cerca de los ya usados)
            <select className="input" value={numero} onChange={(e) => setNumero(e.target.value)} disabled={!tipo || !area}>
              <option value="">{tipo && area ? "Selecciona un número…" : "Primero elige tipo y área"}</option>
              {opciones.map((n) => <option key={n} value={n}>{String(n).padStart(3, "0")}</option>)}
            </select>
          </label>
          {porCapitulos && (
            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>4. Capítulo
              <select className="input" value={capitulo} onChange={(e) => setCapitulo(e.target.value)}>
                <option value="">Selecciona un capítulo…</option>
                {CAPITULOS.map((n) => <option key={n} value={n}>Capítulo {n}</option>)}
              </select>
            </label>
          )}
          <div style={{ padding: "10px 12px", borderRadius: 8, background: "var(--canvas)", fontSize: 12 }}>
            <div className="sub">Código resultante</div>
            <div className="mono" style={{ fontSize: 20, fontWeight: 600, marginTop: 2 }}>{codigo ?? "—"}</div>
          </div>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Título
            <input className="input" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Uso de la fuerza" />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Ciclo de revisión (meses)
            <input className="input" type="number" min="1" max="120" value={ciclo} onChange={(e) => setCiclo(e.target.value)} style={{ maxWidth: 120 }} />
          </label>
        </div>
        <div className="drawer-f">
          <button className="btn" onClick={cerrar} disabled={ocupado}>Cancelar</button>
          <button className="btn btn--red" onClick={crear} disabled={ocupado || !titulo || !tipo || !area || !numero || (porCapitulos && !capitulo)}>Crear documento</button>
        </div>
      </aside>
    </>
  );
}

/** Alta de un "sistema" (proceso SGI) desde la grilla, sin tener que crear un documento a la vez. */
function FormNuevoProceso({ cerrar, crear, ocupado }) {
  const [codigo, setCodigo] = useState("");
  const [nombre, setNombre] = useState("");
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-b" style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
        <div className="field" style={{ marginBottom: 0, maxWidth: 140 }}>
          <label>Código</label>
          <input className="input" placeholder="SEG" value={codigo} onChange={(e) => setCodigo(e.target.value)} />
        </div>
        <div className="field" style={{ flex: "1 1 260px", marginBottom: 0 }}>
          <label>Nombre del sistema</label>
          <input className="input" autoFocus placeholder="Seguridad y salud en el trabajo" value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && codigo && nombre && crear(codigo, nombre)} />
        </div>
        <button className="btn btn--red" disabled={ocupado || !codigo || !nombre}
          onClick={() => crear(codigo, nombre)}>Crear</button>
        <button className="btn btn--quiet" onClick={cerrar} disabled={ocupado}>Cancelar</button>
      </div>
    </div>
  );
}
