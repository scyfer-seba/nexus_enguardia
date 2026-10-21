import React, { useEffect, useState } from "react";
import { api, puede } from "../datos.js";
import { PageHead, Empty, fmtFecha } from "./_comun.jsx";

const ESTADOS = [
  { valor: "PENDIENTE", label: "Pendiente" },
  { valor: "EN_REVISION", label: "En revisión" },
  { valor: "CARGADO", label: "Cargado" },
];

async function descargarReporte() {
  const r = await fetch("/api/v1/pronexo/exportar", { credentials: "include" });
  if (!r.ok) throw new Error("No se pudo generar el reporte");
  const blob = await r.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `reporte-pronexo-${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

function FormNuevo({ aviso, recargar }) {
  const vacio = { persona: "", documento: "", categoria: "RRHH", fechaLimite: "", observacion: "" };
  const [d, setD] = useState(vacio);
  const [guardando, setGuardando] = useState(false);
  const campo = (k) => (e) => setD((s) => ({ ...s, [k]: e.target.value }));

  const agregar = async () => {
    if (!d.persona.trim() || !d.documento.trim()) { aviso("Falta la persona o el documento."); return; }
    setGuardando(true);
    try {
      await api.pronexoCrear({ ...d, fechaLimite: d.fechaLimite || null, observacion: d.observacion || null });
      setD(vacio);
      recargar();
    } catch (e) { aviso(e.detail ?? e.message); }
    setGuardando(false);
  };

  return (
    <div className="card" style={{ padding: 16, marginBottom: 14, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}>
      <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
        Persona
        <input className="input" value={d.persona} onChange={campo("persona")} placeholder="Nombre completo" style={{ minWidth: 200 }} />
      </label>
      <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
        Documento
        <input className="input" value={d.documento} onChange={campo("documento")} placeholder="Qué documento se necesita" style={{ minWidth: 220 }} />
      </label>
      <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
        Categoría
        <select className="input" value={d.categoria} onChange={campo("categoria")} style={{ minWidth: 180 }}>
          <option value="RRHH">RR.HH.</option>
          <option value="Prevención de Riesgos">Prevención de Riesgos</option>
        </select>
      </label>
      <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
        Fecha límite
        <input className="input" type="date" value={d.fechaLimite} onChange={campo("fechaLimite")} style={{ minWidth: 140 }} />
      </label>
      <button className="btn btn--red btn--sm" disabled={guardando} onClick={agregar}>Agregar</button>
    </div>
  );
}

function FilaEditable({ fila, aviso, recargar }) {
  const [estado, setEstado] = useState(fila.estado);
  const [fechaLimite, setFechaLimite] = useState(fila.fechaLimite ? fila.fechaLimite.slice(0, 10) : "");
  const [observacion, setObservacion] = useState(fila.observacion ?? "");
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    setGuardando(true);
    try {
      await api.pronexoActualizar(fila.id, { estado, fechaLimite: fechaLimite || null, observacion: observacion || null });
      recargar();
    } catch (e) { aviso(e.detail ?? e.message); }
    setGuardando(false);
  };

  const eliminar = async () => {
    if (!confirm(`¿Quitar «${fila.documento}» de ${fila.persona}?`)) return;
    try { await api.pronexoEliminar(fila.id); recargar(); } catch (e) { aviso(e.detail ?? e.message); }
  };

  return (
    <tr style={{ cursor: "default" }}>
      <td>{fila.persona}</td>
      <td>{fila.documento}<div className="sub">{fila.categoria}</div></td>
      <td>
        <input className="input" type="date" value={fechaLimite}
          onChange={(e) => setFechaLimite(e.target.value)} style={{ minWidth: 140 }} />
      </td>
      <td>
        <select className="input" value={estado} onChange={(e) => setEstado(e.target.value)}
          disabled={!puede("pronexo.editar")} style={{ minWidth: 130 }}>
          {ESTADOS.map((o) => <option key={o.valor} value={o.valor}>{o.label}</option>)}
        </select>
      </td>
      <td>
        <input className="input" value={observacion} onChange={(e) => setObservacion(e.target.value)}
          placeholder="Observación" disabled={!puede("pronexo.editar")} style={{ minWidth: 180 }} />
      </td>
      <td style={{ display: "flex", gap: 6 }}>
        {puede("pronexo.editar") && <>
          <button className="btn btn--sm" disabled={guardando} onClick={guardar}>Guardar</button>
          <button className="btn btn--sm btn--quiet" onClick={eliminar}>Quitar</button>
        </>}
      </td>
    </tr>
  );
}

export default function Pronexo({ aviso }) {
  const [resumen, setResumen] = useState(null);
  const [filas, setFilas] = useState(null);
  const [categoria, setCategoria] = useState("");
  const [estado, setEstado] = useState("");
  const [q, setQ] = useState("");

  const cargar = () => {
    api.pronexoResumen().then(setResumen).catch((e) => aviso(e.message));
    api.pronexo({ categoria, estado, q, soloPendientes: !estado })
      .then((r) => setFilas(r.filas))
      .catch((e) => aviso(e.detail ?? e.message));
  };

  useEffect(cargar, [categoria, estado, q]);

  const exportar = async () => {
    try { await descargarReporte(); } catch (e) { aviso(e.message); }
  };

  return (
    <>
      <PageHead eyebrow="Pronexo" title={<>Carga documental <span className="mark">Pronexo</span></>}
        sub="Lista de trabajo independiente: qué falta subir a la plataforma del cliente, por persona y documento, con fecha límite propia.">
        {puede("pronexo.exportar") && <button className="btn btn--red btn--sm" onClick={exportar}>Exportar reporte</button>}
      </PageHead>

      {resumen && (
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", marginBottom: 14 }}>
          <div className="kpi"><div className="n mono">{resumen.totalPendientes}</div><div className="l">Total pendientes</div></div>
          <div className="kpi"><div className="n mono">{resumen.pendientesRRHH}</div><div className="l">RR.HH.</div></div>
          <div className="kpi"><div className="n mono">{resumen.pendientesPrevencion}</div><div className="l">Prevención de riesgos</div></div>
          <div className="kpi"><div className="n mono" style={{ color: resumen.vencidosSinCargar > 0 ? "var(--red)" : undefined }}>{resumen.vencidosSinCargar}</div><div className="l">Fuera de fecha límite</div></div>
        </div>
      )}

      {puede("pronexo.editar") && <FormNuevo aviso={aviso} recargar={cargar} />}

      <div className="card" style={{ padding: 16, marginBottom: 14, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
          Categoría
          <select className="input" value={categoria} onChange={(e) => setCategoria(e.target.value)} style={{ minWidth: 180 }}>
            <option value="">Todas</option>
            <option value="RRHH">RR.HH.</option>
            <option value="Prevención de Riesgos">Prevención de Riesgos</option>
          </select>
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
          Estado
          <select className="input" value={estado} onChange={(e) => setEstado(e.target.value)} style={{ minWidth: 160 }}>
            <option value="">Solo pendientes</option>
            {ESTADOS.map((o) => <option key={o.valor} value={o.valor}>{o.label}</option>)}
          </select>
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
          Buscar
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Persona o documento" />
        </label>
      </div>

      <div className="card">
        <div className="tblwrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Persona</th><th>Documento</th>
                <th>Fecha límite Pronexo</th><th>Estado</th><th>Observación</th><th></th>
              </tr>
            </thead>
            <tbody>
              {filas === null && <tr style={{ cursor: "default" }}><td colSpan={6} className="sub">Cargando…</td></tr>}
              {filas?.length === 0 && <tr style={{ cursor: "default" }}><td colSpan={6}><Empty title="Sin pendientes" hint="Agrega una persona y un documento arriba para empezar a hacer seguimiento." /></td></tr>}
              {filas?.map((f) => <FilaEditable key={f.id} fila={f} aviso={aviso} recargar={cargar} />)}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
