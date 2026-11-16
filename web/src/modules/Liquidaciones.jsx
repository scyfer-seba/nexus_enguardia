/**
 * Liquidaciones de sueldo — independiente del expediente de personal.
 *
 * El usuario crea "lotes" (p.ej. LIQUIDACIONES ABRIL 2026) y carga archivos
 * sueltos dentro de cada uno, sin asignarlos a un trabajador puntual: acá
 * solo importa el archivo, no a quién pertenece. Por eso no vive dentro de
 * `Documentos` (que sí exige un trabajador) sino como módulo propio.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FolderClosed, Plus, Upload, Download, Trash2, ChevronLeft, FileText, Search, FolderDown, Pencil, Eye, X } from "lucide-react";
import { PageHead, Empty, fmtFecha, leerBase64, clicable, VistaPrevia, useGuardado } from "./_comun.jsx";
import { api, puede, pesoLegible, formatoLegible, descargarZipLiquidacion, confirmarDescargaMasiva } from "../datos.js";

/** Búsqueda sin mayúsculas ni tildes: "liquidacion" encuentra "LIQUIDACIÓN". */
const norm = (s) => String(s ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export default function Liquidaciones({ aviso }) {
  const [lotes, setLotes] = useState(null);
  const [loteId, setLoteId] = useGuardado("liq.lote", null);
  const [detalle, setDetalle] = useState(null);
  const [creando, setCreando] = useState(false);
  const [nombreNuevo, setNombreNuevo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [subiendo, setSubiendo] = useState(null); // { i, total } mientras carga
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(() => new Set());
  const [bajando, setBajando] = useState(false);
  const [arrastrando, setArrastrando] = useState(false);

  useEffect(() => { setQ(""); setSel(new Set()); }, [loteId]);

  const visibles = useMemo(
    () => (detalle?.archivos ?? []).filter((a) => norm(a.nombreArchivo).includes(norm(q.trim()))),
    [detalle, q],
  );
  const todosVisiblesMarcados = visibles.length > 0 && visibles.every((a) => sel.has(a.id));

  const alternar = (id) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const alternarVisibles = () => setSel((s) => {
    const n = new Set(s);
    visibles.forEach((a) => (todosVisiblesMarcados ? n.delete(a.id) : n.add(a.id)));
    return n;
  });

  const bajarZip = async (soloSeleccion) => {
    // Seleccionar todo el lote equivale a pedirlo completo (sin lista de ids en la URL).
    const ids = soloSeleccion && sel.size < detalle.archivos.length ? [...sel] : undefined;
    if (ids && ids.length > 200) return aviso("Máximo 200 archivos por selección. Descarga el lote completo.");
    const incluidos = ids ? detalle.archivos.filter((a) => sel.has(a.id)) : detalle.archivos;
    if (!confirmarDescargaMasiva(incluidos.length, incluidos.reduce((s, a) => s + a.pesoBytes, 0))) return;
    setBajando(true);
    try { await descargarZipLiquidacion(loteId, detalle.nombre, ids); }
    catch (e) { aviso(e.message); }
    finally { setBajando(false); }
  };

  const cargarLotes = useCallback(async () => {
    const r = await api.lotesLiquidacion();
    setLotes(r.lotes ?? []);
  }, []);

  const cargarDetalle = useCallback(async (id) => {
    const d = await api.loteLiquidacion(id);
    setDetalle(d);
  }, []);

  useEffect(() => { cargarLotes().catch((e) => aviso(e.message)); }, [cargarLotes]);
  useEffect(() => { if (loteId) cargarDetalle(loteId).catch((e) => { aviso(e.message); setLoteId(null); }); /* el lote recordado pudo haberse borrado */ }, [loteId, cargarDetalle]);

  const crearLote = async () => {
    if (!nombreNuevo.trim()) return;
    setOcupado(true);
    try {
      const l = await api.crearLoteLiquidacion({ nombre: nombreNuevo.trim() });
      setNombreNuevo(""); setCreando(false);
      await cargarLotes();
      aviso("Lote creado");
      // Entra directo al lote recién creado: si esto no navega, no queda
      // claro que la creación funcionó (el usuario se queda mirando la
      // misma grilla y piensa que no pasó nada).
      setLoteId(l.id);
    } catch (e) { aviso(e.message); } finally { setOcupado(false); }
  };

  const eliminarLote = async (id) => {
    if (!confirm("¿Eliminar este lote? Debe estar vacío.")) return;
    try {
      await api.eliminarLoteLiquidacion(id);
      setLoteId(null); setDetalle(null); // si no, se queda mirando un lote que ya no existe
      await cargarLotes();
      aviso("Lote eliminado");
    } catch (e) { aviso(e.message); }
  };

  const renombrarLote = async () => {
    const nombre = prompt("Nuevo nombre del lote:", detalle.nombre)?.trim();
    if (!nombre || nombre === detalle.nombre) return;
    try {
      await api.renombrarLoteLiquidacion(loteId, nombre);
      await Promise.all([cargarDetalle(loteId), cargarLotes()]);
      aviso("Lote renombrado");
    } catch (e) { aviso(e.message); }
  };

  const subirArchivos = async (files) => {
    const lista = Array.from(files);
    if (!lista.length) return;
    setSubiendo({ i: 0, total: lista.length });
    for (let i = 0; i < lista.length; i++) {
      const f = lista[i];
      setSubiendo({ i: i + 1, total: lista.length });
      try {
        const base64 = await leerBase64(f);
        await api.subirArchivoLiquidacion(loteId, { base64, nombre: f.name, mime: f.type });
      } catch (e) {
        aviso(`${f.name}: ${e.message}`);
      }
    }
    setSubiendo(null);
    await Promise.all([cargarDetalle(loteId), cargarLotes()]);
  };

  const descargar = async (archivoId) => {
    const { url } = await api.descargarArchivoLiquidacion(loteId, archivoId);
    window.open(url, "_blank", "noopener");
  };

  const [verArchivo, setVerArchivo] = useState(null);
  const reemplazarArchivo = async (a, file) => {
    if (!file) return;
    if (!confirm(`¿Reemplazar «${a.nombreArchivo}» por «${file.name}»?`)) return;
    try {
      await api.reemplazarArchivoLiquidacion(loteId, a.id, { base64: await leerBase64(file), nombre: file.name, mime: file.type });
      aviso("Archivo reemplazado");
      await Promise.all([cargarDetalle(loteId), cargarLotes()]);
    } catch (e) { aviso(e.detail ?? e.message); }
  };

  const renombrarArchivo = async (a) => {
    const nombre = prompt("Nuevo nombre del archivo:", a.nombreArchivo)?.trim();
    if (!nombre || nombre === a.nombreArchivo) return;
    try {
      await api.renombrarArchivoLiquidacion(loteId, a.id, nombre);
      await cargarDetalle(loteId);
    } catch (e) { aviso(e.detail ?? e.message); }
  };

  const moverSeleccion = async (destinoId) => {
    const destino = lotes?.find((l) => l.id === destinoId);
    if (!destino || !confirm(`¿Mover ${sel.size} archivo(s) al lote «${destino.nombre}»?`)) return;
    try {
      const r = await api.moverArchivosLiquidacion(loteId, { ids: [...sel], destinoId });
      setSel(new Set());
      aviso(`${r.movidos} archivo(s) movidos a «${destino.nombre}»`);
      await Promise.all([cargarDetalle(loteId), cargarLotes()]);
    } catch (e) { aviso(e.detail ?? e.message); }
  };

  const eliminarArchivo = async (archivoId) => {
    if (!confirm("¿Eliminar este archivo?")) return;
    try {
      await api.eliminarArchivoLiquidacion(loteId, archivoId);
      setSel((s) => { const n = new Set(s); n.delete(archivoId); return n; });
      await Promise.all([cargarDetalle(loteId), cargarLotes()]);
    } catch (e) { aviso(e.message); }
  };

  const eliminarVarios = async (todos) => {
    const n = todos ? detalle.archivos.length : sel.size;
    if (!confirm(todos
      ? `¿Eliminar TODAS las liquidaciones de este lote (${n})? No se puede deshacer; después podrás cargar otras.`
      : `¿Eliminar las ${n} liquidaciones seleccionadas? No se puede deshacer.`)) return;
    try {
      const r = await api.eliminarArchivosLiquidacion(loteId, todos ? { todos: true } : { ids: [...sel] });
      setSel(new Set());
      aviso(`${r.eliminados} liquidaciones eliminadas`);
      await Promise.all([cargarDetalle(loteId), cargarLotes()]);
    } catch (e) { aviso(e.detail ?? e.message); }
  };

  // ── Detalle de un lote ──────────────────────────────────────────────────
  if (loteId) {
    return (
      <>
        <PageHead
          eyebrow="Liquidaciones de sueldo"
          title={<>{detalle?.nombre ?? "Cargando…"}</>}
          sub="Archivos sueltos de este lote, sin asignar a un trabajador.">
          <button className="btn btn--quiet" onClick={() => { setLoteId(null); setDetalle(null); }}>
            <ChevronLeft size={15} /> Volver a lotes
          </button>
          {puede("liq.crear") && detalle && (
            <button className="btn btn--quiet" onClick={renombrarLote}><Pencil size={15} /> Renombrar</button>
          )}
          {puede("liq.eliminar") && detalle && detalle.archivos.length === 0 && (
            <button className="btn btn--quiet" style={{ color: "var(--red)" }} onClick={() => eliminarLote(loteId)}>
              <Trash2 size={15} /> Eliminar lote
            </button>
          )}
        </PageHead>

        {puede("liq.crear") && (
          <div className="card" style={{ marginBottom: 14 }}>
            <div className="card-b">
              <label className={`drop ${arrastrando ? "over" : ""}`} style={{ display: "block" }}
                onDragOver={(e) => { e.preventDefault(); setArrastrando(true); }}
                onDragLeave={() => setArrastrando(false)}
                onDrop={(e) => { e.preventDefault(); setArrastrando(false); if (!subiendo) subirArchivos(e.dataTransfer.files); }}>
                <input type="file" multiple style={{ display: "none" }}
                  disabled={!!subiendo}
                  onChange={(e) => { subirArchivos(e.target.files); e.target.value = ""; }} />
                <Upload size={20} style={{ color: "var(--faint)", marginBottom: 8 }} />
                <div style={{ fontWeight: 550, fontSize: 13.5 }}>
                  {subiendo ? `Subiendo ${subiendo.i}/${subiendo.total}…` : "Carga masiva de archivos"}
                </div>
                <div className="sub" style={{ marginTop: 3 }}>
                  Arrastra aquí varios PDF o imágenes, o haz clic para elegirlos. Cada uno queda tal cual, sin asignar a nadie.
                </div>
              </label>
            </div>
          </div>
        )}

        <div className="card">
          {!detalle ? null : detalle.archivos.length === 0 ? (
            <Empty title="Este lote todavía no tiene archivos" hint="Usa el recuadro de arriba para cargarlos." />
          ) : (
            <>
            <div className="card-h" style={{ flexWrap: "wrap", gap: 8 }}>
              <div style={{ position: "relative", flex: "1 1 240px", minWidth: 200 }}>
                <Search size={15} style={{ position: "absolute", left: 11, top: 10.5, color: "var(--faint)" }} />
                <input className="input" style={{ paddingLeft: 34 }} placeholder="Buscar por nombre de archivo…"
                  value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
              <button className="btn btn--sm" disabled={!sel.size || bajando} onClick={() => bajarZip(true)}>
                <Download size={14} /> Descargar selección{sel.size ? ` (${sel.size})` : ""}
              </button>
              {puede("liq.crear") && (
                <select className="input" style={{ width: 170, height: 32 }} disabled={!sel.size} value="" aria-label="Mover selección a otro lote"
                  onChange={(e) => e.target.value && moverSeleccion(e.target.value)}>
                  <option value="">Mover a…</option>
                  {(lotes ?? []).filter((l) => l.id !== loteId).map((l) => <option key={l.id} value={l.id}>{l.nombre}</option>)}
                </select>
              )}
              {puede("liq.eliminar") && (
                <>
                  <button className="btn btn--sm btn--quiet" style={{ color: "var(--red)" }} disabled={!sel.size} onClick={() => eliminarVarios(false)}>
                    <Trash2 size={14} /> Eliminar selección{sel.size ? ` (${sel.size})` : ""}
                  </button>
                  <button className="btn btn--sm btn--quiet" style={{ color: "var(--red)" }} onClick={() => eliminarVarios(true)}>
                    <Trash2 size={14} /> Vaciar lote
                  </button>
                </>
              )}
              <button className="btn btn--sm btn--ink" disabled={bajando} onClick={() => bajarZip(false)}>
                <FolderDown size={14} /> {bajando ? "Preparando ZIP…" : "Descargar lote (ZIP)"}
              </button>
            </div>
            {visibles.length === 0 ? (
              <Empty title="Ningún archivo coincide" hint={`No hay archivos cuyo nombre contenga «${q}».`} />
            ) : (
            <div className="tblwrap">
              <table className="tbl">
                <thead><tr>
                  <th style={{ width: 36 }}>
                    <input type="checkbox" aria-label="Seleccionar todos los visibles"
                      checked={todosVisiblesMarcados} onChange={alternarVisibles} />
                  </th>
                  <th>Archivo</th><th>Tipo</th><th>Peso</th><th>Cargado</th><th></th>
                </tr></thead>
                <tbody>
                  {visibles.map((a) => (
                    <tr key={a.id} style={{ cursor: "pointer" }} onClick={() => setVerArchivo(a)}>
                      <td onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" aria-label={`Seleccionar ${a.nombreArchivo}`}
                          checked={sel.has(a.id)} onChange={() => alternar(a.id)} />
                      </td>
                      <td>
                        <div className="who">
                          <div className="av light"><FileText size={14} /></div>
                          <b style={{ fontWeight: 550 }}>{a.nombreArchivo}</b>
                        </div>
                      </td>
                      <td style={{ fontSize: 13, color: "var(--muted)" }}>{formatoLegible(a.mimeArchivo)}</td>
                      <td className="mono" style={{ fontSize: 12.5, color: "var(--muted)" }}>{pesoLegible(a.pesoBytes)}</td>
                      <td className="mono" style={{ fontSize: 12.5, color: "var(--muted)" }}>{fmtFecha(a.createdAt)}</td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <button className="btn btn--sm btn--quiet" title="Vista previa" onClick={(e) => { e.stopPropagation(); setVerArchivo(a); }}>
                          <Eye size={13} />
                        </button>
                        <button className="btn btn--sm btn--quiet" title="Descargar" onClick={(e) => { e.stopPropagation(); descargar(a.id); }}>
                          <Download size={13} />
                        </button>
                        {puede("liq.crear") && (
                          <>
                            <button className="btn btn--sm btn--quiet" title="Renombrar" onClick={(e) => { e.stopPropagation(); renombrarArchivo(a); }}>
                              <Pencil size={13} />
                            </button>
                            <label className="btn btn--sm btn--quiet" title="Reemplazar archivo" onClick={(e) => e.stopPropagation()}>
                              <Upload size={13} />
                              <input type="file" style={{ display: "none" }} onChange={(e) => { reemplazarArchivo(a, e.target.files[0]); e.target.value = ""; }} />
                            </label>
                          </>
                        )}
                        {puede("liq.eliminar") && (
                          <button className="btn btn--sm btn--quiet" style={{ color: "var(--red)" }}
                            onClick={(e) => { e.stopPropagation(); eliminarArchivo(a.id); }}>
                            <Trash2 size={13} />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
            </>
          )}
        </div>
      {verArchivo && (
        <>
          <div className="scrim" onClick={() => setVerArchivo(null)} />
          <aside className="drawer" role="dialog" aria-label="Vista previa" style={{ width: "min(760px, 100vw)" }}>
            <div className="drawer-h">
              <div className="grow"><div className="eyebrow">Vista previa</div>
                <h2 style={{ fontSize: 16, marginTop: 4 }}>{verArchivo.nombreArchivo}</h2></div>
              <button className="btn btn--sm btn--quiet" onClick={() => descargar(verArchivo.id)}><Download size={13} /> Descargar</button>
              <button className="btn btn--icon btn--quiet" onClick={() => setVerArchivo(null)} aria-label="Cerrar"><X size={17} /></button>
            </div>
            <div className="drawer-b"><VistaPrevia alto={640} ruta={`/v1/liquidaciones/${loteId}/archivos/${verArchivo.id}/contenido`} /></div>
          </aside>
        </>
      )}
      </>
    );
  }

  // ── Grilla de lotes ─────────────────────────────────────────────────────
  return (
    <>
      <PageHead eyebrow="Remuneraciones" title={<>Liquidaciones de <span className="mark">sueldo</span></>}
        sub="Organizadas en lotes (p. ej. por mes), sin depender del expediente de cada trabajador.">
        {puede("liq.crear") && (
          <button className="btn btn--red" onClick={() => setCreando(true)}><Plus size={15} /> Nuevo lote</button>
        )}
      </PageHead>

      {creando && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-b" style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
            <div className="field" style={{ flex: "1 1 260px", marginBottom: 0 }}>
              <label>Nombre del lote</label>
              <input className="input" autoFocus placeholder="p. ej. LIQUIDACIONES ABRIL 2026"
                value={nombreNuevo} onChange={(e) => setNombreNuevo(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && crearLote()} />
            </div>
            <button className="btn btn--red" disabled={ocupado || !nombreNuevo.trim()} onClick={crearLote}>Crear</button>
            <button className="btn btn--quiet" onClick={() => { setCreando(false); setNombreNuevo(""); }}>Cancelar</button>
          </div>
        </div>
      )}

      {lotes === null ? null : lotes.length === 0 ? (
        <Empty title="Todavía no hay lotes de liquidaciones"
          hint="Crea uno con «Nuevo lote» (p. ej. por mes) y luego carga los archivos dentro." />
      ) : (
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))" }}>
          {lotes.map((l) => (
            <div key={l.id} className="card" style={{ cursor: "pointer" }} {...clicable(() => setLoteId(l.id))}>
              <div className="card-b">
                <div className="ic" style={{ marginBottom: 12 }}>
                  <FolderClosed size={15} />
                </div>
                <div style={{ fontWeight: 600, fontSize: 14.5, marginBottom: 3 }}>{l.nombre}</div>
                <div className="sub">
                  {l.cantidadArchivos} {l.cantidadArchivos === 1 ? "archivo" : "archivos"} · {fmtFecha(l.createdAt)}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
