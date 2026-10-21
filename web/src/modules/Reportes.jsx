import React, { useEffect, useMemo, useState } from "react";
import { api, puede, exportarCsv } from "../datos.js";
import { PageHead, Empty, fmtFecha } from "./_comun.jsx";

const render = (valor, tipo) => {
  if (valor === null || valor === undefined || valor === "") return "—";
  if (tipo === "fecha") return fmtFecha(valor);
  return String(valor);
};

export default function Reportes({ aviso }) {
  const [catalogo, setCatalogo] = useState(null);
  const [codigo, setCodigo] = useState("");
  const [filtros, setFiltros] = useState({});
  const [data, setData] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    api.reportesCatalogo()
      .then((r) => { setCatalogo(r.reportes ?? []); if (r.reportes?.[0]) setCodigo(r.reportes[0].codigo); })
      .catch((e) => { aviso(e.message); setCatalogo([]); });
  }, [aviso]);

  const def = useMemo(() => (catalogo ?? []).find((r) => r.codigo === codigo), [catalogo, codigo]);

  useEffect(() => { setFiltros({}); setData(null); }, [codigo]);

  const consultar = async () => {
    if (!codigo) return;
    setOcupado(true);
    try { setData(await api.reporte(codigo, filtros)); }
    catch (e) { aviso(e.detail ?? e.message); }
    setOcupado(false);
  };

  const exportar = async () => {
    try {
      await exportarCsv(`/v1/reportes/${codigo}/export.csv`, filtros, codigo.toLowerCase());
    } catch (e) { aviso(e.message); }
  };

  if (catalogo === null) return <div className="card" style={{ padding: 24 }}><span className="sub">Cargando…</span></div>;
  if (catalogo.length === 0) return (
    <><PageHead eyebrow="Reportes" title={<>Reportes</>} />
      <div className="card"><Empty title="Sin reportes disponibles" hint="Tu rol no incluye el permiso reporte.ver." /></div></>
  );

  return (
    <>
      <PageHead eyebrow="Reportes" title={<>Motor de <span className="mark">reportes</span></>}
        sub="Los reportes son datos: columnas, filtros y totales salen de su definición.">
        {puede("reporte.exportar") && data && <button className="btn btn--red btn--sm" onClick={exportar}>Exportar CSV</button>}
      </PageHead>

      <div className="card" style={{ padding: 16, marginBottom: 14, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
          Reporte
          <select className="input" value={codigo} onChange={(e) => setCodigo(e.target.value)} style={{ minWidth: 220 }}>
            {catalogo.map((r) => <option key={r.codigo} value={r.codigo}>{r.nombre}</option>)}
          </select>
        </label>
        {(def?.filtros ?? []).map((f) => (
          <label key={f.clave} style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
            {f.etiqueta}
            {f.tipo === "seleccion" ? (
              <select className="input" value={filtros[f.clave] ?? ""} onChange={(e) => setFiltros({ ...filtros, [f.clave]: e.target.value })}>
                <option value="">Todos</option>
                {f.opciones?.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
              </select>
            ) : (
              <input className="input" type={f.tipo === "fecha" ? "date" : f.tipo === "numero" ? "number" : "text"}
                value={filtros[f.clave] ?? ""} onChange={(e) => setFiltros({ ...filtros, [f.clave]: e.target.value })} />
            )}
          </label>
        ))}
        <button className="btn btn--sm" disabled={ocupado} onClick={consultar}>Consultar</button>
      </div>

      {data && (
        <>
          {Object.keys(data.totales ?? {}).length > 0 && (
            <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", marginBottom: 14 }}>
              {data.columnas.filter((c) => c.totaliza).map((c) => (
                <div key={c.clave} className="kpi">
                  <div className="n mono">{data.totales[c.clave]}</div>
                  <div className="l">{c.etiqueta}</div>
                </div>
              ))}
            </div>
          )}
          <div className="card">
            <div className="tblwrap">
              <table className="tbl">
                <thead><tr>{data.columnas.map((c) => <th key={c.clave}>{c.etiqueta}</th>)}</tr></thead>
                <tbody>
                  {data.filas.map((row, i) => (
                    <tr key={i} style={{ cursor: "default" }}>
                      {data.columnas.map((c) => <td key={c.clave} className={c.tipo === "numero" ? "mono" : ""}>{render(row[c.clave], c.tipo)}</td>)}
                    </tr>
                  ))}
                  {data.filas.length === 0 && (
                    <tr style={{ cursor: "default" }}><td colSpan={data.columnas.length} className="sub">Sin resultados.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </>
  );
}
