import React, { useEffect, useState } from "react";
import { X, Plus, Check, Trash2 } from "lucide-react";
import { api, puede } from "../datos.js";
import { PageHead, Empty, fmtFecha } from "./_comun.jsx";

const REQ_CLS = {
  COMPLETADO: "b-ok", EN_PROCESO: "b-pronto", PENDIENTE: "b-perm",
  NO_CONFORME: "b-vencido", NO_APLICA: "b-perm",
};

/** Cinta de cumplimiento: un tramo por requisito, coloreado por su estado.
 *  Reutiliza el patrón de color de .b-ok / .b-pronto / .b-critico, sin
 *  introducir ningún componente de gráfico nuevo. */
function Cinta({ detalle }) {
  if (!detalle?.length) return <div className="sub" style={{ fontSize: 12 }}>Sin requisitos</div>;
  return (
    <div style={{ display: "flex", gap: 2, borderRadius: 6, overflow: "hidden" }}>
      {detalle.map((r) => (
        <span key={r.id} title={`${r.nombre}: ${r.estado}`}
          className={`badge ${REQ_CLS[r.estado]}`}
          style={{ flex: r.criticidad, height: 8, padding: 0, borderRadius: 0 }} />
      ))}
    </div>
  );
}

export default function Auditorias({ aviso }) {
  const [filas, setFilas] = useState(null);
  const [sel, setSel] = useState(null);
  const [nuevo, setNuevo] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  const cargar = async () => {
    try { setFilas((await api.auditorias()).filas ?? []); }
    catch (e) { aviso(e.message); setFilas([]); }
  };
  useEffect(() => { cargar(); /* eslint-disable-next-line */ }, []);

  const abrir = async (id) => {
    try { setSel(await api.auditoria(id)); } catch (e) { aviso(e.message); }
  };
  const refrescarSel = async () => { if (sel) setSel(await api.auditoria(sel.id)); await cargar(); };

  const eliminar = async () => {
    if (!confirm(`¿Eliminar la auditoría ${sel.codigo} · ${sel.nombre}${sel.cerrada ? " (cerrada)" : ""}? Se borran sus requisitos; los documentos del SGI no se tocan.`)) return;
    try { await api.eliminarAuditoria(sel.id); aviso("Auditoría eliminada"); setSel(null); await cargar(); }
    catch (e) { aviso(e.detail ?? e.message); }
  };

  const cerrar = async () => {
    try { await api.cerrarAuditoria(sel.id); aviso("Auditoría cerrada"); await refrescarSel(); }
    catch (e) { aviso(e.detail ?? e.message); }
  };

  const aprobar = async (reqId) => {
    setOcupado(true);
    try { await api.aprobarRequisito(sel.id, reqId); aviso("Documento aprobado"); await refrescarSel(); }
    catch (e) { aviso(e.detail ?? e.message); }
    setOcupado(false);
  };

  return (
    <>
      <PageHead eyebrow="Auditorías" title={<>Procesos de <span className="mark">auditoría</span></>}
        sub="Un proceso genera un ítem por cada documento del SGI vigente; los apruebas uno a uno.">
        {puede("audit.crear") && (
          <button className="btn btn--red" onClick={() => setNuevo(true)}><Plus size={15} /> Nuevo proceso de auditoría</button>
        )}
      </PageHead>

      {nuevo && (
        <FormProceso aviso={aviso} cerrar={() => setNuevo(false)}
          terminado={async (id) => { setNuevo(false); await cargar(); if (id) abrir(id); }} />
      )}

      {filas === null ? (
        <div className="card" style={{ padding: 24 }}><span className="sub">Cargando…</span></div>
      ) : filas.length === 0 ? (
        <div className="card"><Empty title="Sin auditorías" hint="Crea una auditoría para empezar a cargar requisitos." /></div>
      ) : (
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))" }}>
          {filas.map((a) => (
            <div key={a.id} className="card" style={{ padding: 16, cursor: "pointer" }} onClick={() => abrir(a.id)}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span className="mono" style={{ fontSize: 12, color: "var(--faint)" }}>{a.codigo}</span>
                {a.cerrada && <span className="badge b-perm" style={{ marginLeft: "auto" }}>Cerrada</span>}
              </div>
              <h2 style={{ marginTop: 6 }}>{a.nombre}</h2>
              <div className="sub" style={{ marginTop: 4 }}>{a.tipo} · {fmtFecha(a.fecha)}</div>
              <div className="mono" style={{ fontSize: 22, fontWeight: 640, margin: "10px 0 8px" }}>{a.nivelPreparacion}%</div>
              <CintaResumen a={a} />
              <div className="sub" style={{ fontSize: 12, marginTop: 6 }}>
                {a.requisitos} requisito(s) · {a.noConformes} no conforme(s)
              </div>
            </div>
          ))}
        </div>
      )}

      {sel && (
        <div className="drawer">
          <div className="drawer-h">
            <div className="grow">
              <div className="eyebrow">{sel.codigo} · {sel.tipo}</div>
              <h2 style={{ marginTop: 4 }}>{sel.nombre}</h2>
              <div className="sub" style={{ marginTop: 4 }}>{fmtFecha(sel.fecha)} · preparación {sel.nivelPreparacion}%</div>
            </div>
            <button className="btn btn--icon btn--quiet" onClick={() => setSel(null)} aria-label="Cerrar"><X size={16} /></button>
          </div>
          <div className="drawer-b">
            <Cinta detalle={sel.requisitosDetalle} />
            {sel.planCierre?.length > 0 && (
              <div className="sub" style={{ fontSize: 12, marginTop: 6 }}>
                {sel.planCierre.length} documento(s) pendiente(s) de aprobación.
              </div>
            )}
            <div className="eyebrow" style={{ margin: "18px 0 8px" }}>Documentos a aprobar</div>
            <div className="tblwrap">
              <table className="tbl">
                <thead><tr><th>Documento</th><th>Estado</th><th></th></tr></thead>
                <tbody>
                  {(sel.requisitosDetalle ?? []).map((r) => (
                    <tr key={r.id} style={{ cursor: "default" }}>
                      <td>{r.nombre}</td>
                      <td><span className={`badge ${REQ_CLS[r.estado]}`}>{r.estado.replace(/_/g, " ")}</span></td>
                      <td style={{ textAlign: "right" }}>
                        {r.estado === "COMPLETADO"
                          ? <span className="badge b-ok"><Check size={12} /> Aprobado</span>
                          : puede("audit.requisitos") && !sel.cerrada
                            ? <button className="btn btn--sm btn--red" disabled={ocupado} onClick={() => aprobar(r.id)}>Aprobar</button>
                            : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="drawer-f">
            {puede("audit.cerrar") && !sel.cerrada
              ? <button className="btn btn--sm btn--red" onClick={cerrar}>Cerrar proceso</button>
              : <span className="sub">{sel.cerrada ? "Proceso cerrado." : "Tu rol no permite cerrar procesos."}</span>}
            {puede("audit.cerrar") && (
              <button className="btn btn--sm btn--quiet" style={{ color: "var(--red)", marginLeft: 8 }} onClick={eliminar}>
                <Trash2 size={14} /> Eliminar
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** Alta de un proceso de auditoría: el backend crea un requisito por cada
 *  documento SGI en estado APROBADO. */
function FormProceso({ cerrar, terminado, aviso }) {
  const hoy = new Date().toISOString().slice(0, 10);
  const [codigo, setCodigo] = useState("");
  const [nombre, setNombre] = useState("");
  const [fecha, setFecha] = useState(hoy);
  const [ocupado, setOcupado] = useState(false);

  const crear = async () => {
    setOcupado(true);
    try {
      const r = await api.crearProcesoAuditoriaSgi({ codigo, nombre, fecha });
      aviso(`Proceso ${r.codigo}: ${r.requisitos} documento(s) a aprobar`);
      await terminado(r.id);
    } catch (e) { aviso(e.detail ?? e.message); }
    setOcupado(false);
  };

  return (
    <>
      <div className="scrim" onClick={ocupado ? undefined : cerrar} />
      <aside className="drawer" role="dialog" aria-label="Nuevo proceso de auditoría">
        <div className="drawer-h">
          <div className="grow"><div className="eyebrow">Auditorías</div>
            <h2 style={{ fontSize: 17, marginTop: 4 }}>Nuevo proceso de auditoría</h2>
            <div className="sub" style={{ marginTop: 3 }}>Se añade un ítem por cada documento del SGI en estado APROBADO.</div></div>
          <button className="btn btn--icon btn--quiet" onClick={cerrar} aria-label="Cerrar"><X size={17} /></button>
        </div>
        <div className="drawer-b" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Código
            <input className="input" value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="AUD-2026-01" style={{ maxWidth: 200 }} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Nombre
            <input className="input" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Revisión documental Q1" />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Fecha
            <input className="input" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} style={{ maxWidth: 170 }} />
          </label>
        </div>
        <div className="drawer-f">
          <button className="btn" onClick={cerrar} disabled={ocupado}>Cancelar</button>
          <button className="btn btn--red" onClick={crear} disabled={ocupado || !codigo || !nombre}>Crear proceso</button>
        </div>
      </aside>
    </>
  );
}

/** En el listado no viene el detalle por requisito; se muestra una cinta
 *  aproximada a partir de los conteos. */
function CintaResumen({ a }) {
  const ok = Math.max(0, a.requisitos - a.noConformes);
  return (
    <div style={{ display: "flex", gap: 2, borderRadius: 6, overflow: "hidden" }}>
      {ok > 0 && <span className="badge b-ok" style={{ flex: ok, height: 8, padding: 0, borderRadius: 0 }} />}
      {a.noConformes > 0 && <span className="badge b-vencido" style={{ flex: a.noConformes, height: 8, padding: 0, borderRadius: 0 }} />}
      {a.requisitos === 0 && <span className="badge b-perm" style={{ flex: 1, height: 8, padding: 0, borderRadius: 0 }} />}
    </div>
  );
}
