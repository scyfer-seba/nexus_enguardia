import React, { useEffect, useState } from "react";
import { api } from "../datos.js";
import { PageHead } from "./_comun.jsx";

/**
 * Módulo «Correos» (solo administrador): cada cuánto y en qué horario revisa la plataforma, a quién
 * escribe, de qué documentos y cómo le fue a cada envío. Lee el registro de correos enviados.
 */
const ESTADO = {
  ENVIADO: { t: "Enviado", cls: "b-ok" },
  ERROR: { t: "Error", cls: "b-vencido" },
  SIN_SMTP: { t: "Sin servidor (no salió)", cls: "b-perm" },
};
const TIPO = { AVISO: "Aviso de vencimiento", LICENCIA: "Término de licencia", PRUEBA: "Prueba", MANUAL: "Manual" };
const fechaHora = (s) => new Date(s).toLocaleString("es-CL", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

function Ranking({ titulo, items, vacio }) {
  const max = Math.max(1, ...items.map((i) => i.n));
  return (
    <div className="card" style={{ flex: "1 1 260px", minWidth: 0 }}>
      <div className="card-h"><div className="grow"><h2>{titulo}</h2></div></div>
      <div className="card-b" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {items.length === 0 && <span className="sub" style={{ fontSize: 12 }}>{vacio}</span>}
        {items.slice(0, 8).map((i) => (
          <div key={i.nombre} style={{ fontSize: 12.5 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{i.nombre}</span>
              <b className="mono">{i.n}</b>
            </div>
            <div style={{ height: 5, background: "var(--line-2)", borderRadius: 3, marginTop: 3 }}>
              <div style={{ width: `${(100 * i.n) / max}%`, height: "100%", background: "var(--red)", borderRadius: 3 }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Correos({ aviso }) {
  const [dias, setDias] = useState(30);
  const [r, setR] = useState(null);
  useEffect(() => { setR(null); api.correos(dias).then(setR).catch((e) => aviso(e.detail ?? e.message)); /* eslint-disable-next-line */ }, [dias]);

  const c = r?.configuracion;
  const promedio = r && r.porDia.length ? (r.total / dias).toFixed(1) : "0";
  return (
    <>
      <PageHead eyebrow="Administración" title={<>Registro de <span className="mark">correos</span></>}
        sub="Qué correos salen de la plataforma, cada cuánto, a quién y de qué documentos." />

      {!r ? <div className="card"><div className="card-b"><span className="sub">Cargando…</span></div></div> : (
        <>
          <div className="card" style={{ marginBottom: 14 }}>
            <div className="card-h"><div className="grow"><h2>Cómo funciona hoy</h2></div></div>
            <div className="card-b" style={{ display: "flex", flexWrap: "wrap", gap: "10px 28px", fontSize: 13 }}>
              <div><span className="sub">Avisos automáticos</span><br /><b style={{ color: c.activo ? "var(--ok, #2e7d32)" : "var(--red)" }}>{c.activo ? "Encendidos" : "Apagados"}</b>
                {!c.activo && <div className="sub" style={{ fontSize: 11.5 }}>Se encienden en Configuración → Notificaciones</div>}</div>
              <div><span className="sub">Frecuencia</span><br /><b>Revisa cada {c.revisionCadaMinutos} min</b>
                <div className="sub" style={{ fontSize: 11.5 }}>Solo entre las {c.horario.desde}:00 y las {c.horario.hasta}:00 (hora de Chile)</div></div>
              <div><span className="sub">Regla</span><br /><b>Un correo por documento</b>
                <div className="sub" style={{ fontSize: 11.5 }}>Cuando entra a su ventana de aviso; no repite</div></div>
              <div><span className="sub">Destinatarios fijos</span><br /><b>{c.destinatarios.length ? c.destinatarios.join(", ") : "Ninguno"}</b>
                <div className="sub" style={{ fontSize: 11.5 }}>Más el responsable de cada documento</div></div>
              <div><span className="sub">Servidor y remitente</span><br /><b>{c.smtp ? (c.remitente ?? "Configurado") : "Sin servidor de correo"}</b></div>
            </div>
          </div>

          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
            <label style={{ fontSize: 12 }}>Período{" "}
              <select className="input" style={{ width: "auto" }} value={dias} onChange={(e) => setDias(Number(e.target.value))}>
                {[7, 30, 90, 365].map((d) => <option key={d} value={d}>Últimos {d} días</option>)}
              </select>
            </label>
            <span className="sub" style={{ fontSize: 13 }}><b>{r.total}</b> correos · {promedio} por día en promedio
              {r.porEstado.map((e) => ` · ${e.n} ${(ESTADO[e.nombre]?.t ?? e.nombre).toLowerCase()}`).join("")}</span>
          </div>

          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 14 }}>
            <Ranking titulo="Por día" items={[...r.porDia].reverse().map((d) => ({ ...d, nombre: d.nombre.split("-").reverse().join("-") }))} vacio="Sin correos en el período." />
            <Ranking titulo="A quién" items={r.porDestinatario} vacio="Sin correos en el período." />
            <Ranking titulo="De qué documentos" items={r.porDocumento} vacio="Sin avisos de documentos." />
          </div>

          <div className="card">
            <div className="card-h"><div className="grow"><h2>Detalle</h2><div className="sub">Los {Math.min(r.filas.length, 300)} más recientes del período</div></div></div>
            <div className="tblwrap">
              <table className="tbl">
                <thead><tr><th>Fecha</th><th>Tipo</th><th>Para</th><th>Documento</th><th>Trabajador</th><th>Estado</th></tr></thead>
                <tbody>
                  {r.filas.length === 0 && <tr><td colSpan={6} className="sub">Sin correos en el período.</td></tr>}
                  {r.filas.map((f) => (
                    <tr key={f.id}>
                      <td className="mono" style={{ fontSize: 12, whiteSpace: "nowrap" }}>{fechaHora(f.createdAt)}</td>
                      <td style={{ fontSize: 12.5 }}>{TIPO[f.tipo] ?? f.tipo}</td>
                      <td style={{ fontSize: 12.5 }}>{f.para.join(", ")}</td>
                      <td style={{ fontSize: 12.5 }}>{f.documento ?? <span className="sub">{f.asunto}</span>}</td>
                      <td style={{ fontSize: 12.5 }}>{f.trabajador ?? "—"}</td>
                      <td><span className={`badge ${ESTADO[f.estado]?.cls ?? "b-perm"}`} title={f.error ?? ""}>{ESTADO[f.estado]?.t ?? f.estado}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </>
  );
}
