/**
 * Cargar información — un usuario deja un archivo (hasta 100 MB, cualquier tipo) para OTRO usuario.
 * Solo el destinatario lo puede descargar y, al terminar la descarga, el archivo se elimina.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Upload, Download, Trash2, Send } from "lucide-react";
import { PageHead, Empty, fmtFecha } from "./_comun.jsx";
import { api, subirEnvio, pesoLegible, TOPE_ENVIO_BYTES, urlDescargaEnvio } from "../datos.js";

export default function Envios({ aviso }) {
  const [lista, setLista] = useState(null);
  const [destinatarios, setDestinatarios] = useState([]);
  const [destino, setDestino] = useState("");
  const [archivo, setArchivo] = useState(null);
  const [progreso, setProgreso] = useState(null); // 0-100 mientras sube
  const entrada = useRef(null);

  const cargar = useCallback(() => api.envios().then(setLista).catch((e) => aviso(e.message)), [aviso]);
  useEffect(() => { cargar(); api.destinatariosEnvio().then(setDestinatarios).catch((e) => aviso(e.message)); }, [cargar, aviso]);

  const elegir = (f) => {
    if (f && f.size > TOPE_ENVIO_BYTES) { aviso(`El archivo pesa ${pesoLegible(f.size)} y el máximo es 100 MB.`); return; }
    setArchivo(f ?? null);
  };

  const enviar = async () => {
    if (!archivo || !destino) return;
    setProgreso(0);
    try {
      await subirEnvio(archivo, destino, setProgreso);
      aviso("Archivo enviado. Se eliminará cuando el destinatario lo descargue.");
      setArchivo(null); setDestino(""); if (entrada.current) entrada.current.value = "";
      await cargar();
    } catch (e) { aviso(e.message); }
    setProgreso(null);
  };

  const quitar = async (e, txt) => {
    if (!window.confirm(txt)) return;
    try { await api.eliminarEnvio(e.id); await cargar(); } catch (err) { aviso(err.message); }
  };

  // La descarga la hace el navegador directo a disco; el archivo desaparece al terminar, así que se refresca la lista.
  const alDescargar = () => setTimeout(cargar, 4000);

  return (
    <>
      <PageHead eyebrow="Operación" title={<>Cargar <span className="mark">información</span></>}
        sub="Envía un archivo (hasta 100 MB, de cualquier tipo) a otro usuario. Solo esa persona puede descargarlo y, cuando lo hace, se elimina: no queda copia." />

      <div className="card" style={{ padding: 18, marginBottom: 18 }}>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
          <label style={{ display: "grid", gap: 6, minWidth: 220 }}>
            <span className="eyebrow">Destinatario</span>
            <select className="input" value={destino} onChange={(e) => setDestino(e.target.value)} disabled={progreso !== null}>
              <option value="">Elige a quién enviar…</option>
              {destinatarios.map((u) => <option key={u.id} value={u.id}>{u.nombre} · {u.rol}</option>)}
            </select>
          </label>
          <label style={{ display: "grid", gap: 6, flex: 1, minWidth: 240 }}>
            <span className="eyebrow">Archivo</span>
            <input ref={entrada} className="input" type="file" disabled={progreso !== null} onChange={(e) => elegir(e.target.files?.[0])} />
          </label>
          <button className="btn btn--red" disabled={!archivo || !destino || progreso !== null} onClick={enviar}>
            <Send size={14} /> {progreso !== null ? `Subiendo ${progreso}%` : "Enviar"}
          </button>
        </div>
        {archivo && <div className="sub" style={{ marginTop: 10 }}>{archivo.name} · {pesoLegible(archivo.size)}</div>}
      </div>

      {lista === null ? null : (
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(420px,1fr))" }}>
          <div className="card">
            <div className="card-h"><div className="grow"><h2>Para ti</h2><div className="sub">Se eliminan al terminar de descargarlos.</div></div></div>
            {lista.recibidos.length === 0 ? <Empty title="Nada por descargar" hint="Aquí aparecerán los archivos que te envíen." /> : (
              <div className="tblwrap"><table className="tbl">
                <thead><tr><th>Archivo</th><th>De</th><th></th></tr></thead>
                <tbody>
                  {lista.recibidos.map((e) => (
                    <tr key={e.id}>
                      <td><b style={{ fontWeight: 550 }}>{e.nombre}</b>
                        <div style={{ fontSize: 11.5, color: "var(--faint)" }}>{pesoLegible(e.tamanoBytes)} · {fmtFecha(e.createdAt)}</div></td>
                      <td style={{ fontSize: 13, color: "var(--muted)" }}>{e.remitente}</td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <a className="btn btn--sm btn--red" href={urlDescargaEnvio(e.id)} onClick={alDescargar}><Download size={13} /> Descargar</a>{" "}
                        <button className="btn btn--sm btn--quiet" title="Descartar sin descargar" onClick={() => quitar(e, `¿Descartar «${e.nombre}» sin descargarlo? Se eliminará.`)}><Trash2 size={13} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </div>

          <div className="card">
            <div className="card-h"><div className="grow"><h2>Enviados por ti</h2><div className="sub">Pendientes de descarga.</div></div></div>
            {lista.enviados.length === 0 ? <Empty title="Sin envíos pendientes" hint="Los archivos ya descargados desaparecen de aquí." /> : (
              <div className="tblwrap"><table className="tbl">
                <thead><tr><th>Archivo</th><th>Para</th><th></th></tr></thead>
                <tbody>
                  {lista.enviados.map((e) => (
                    <tr key={e.id}>
                      <td><b style={{ fontWeight: 550 }}>{e.nombre}</b>
                        <div style={{ fontSize: 11.5, color: "var(--faint)" }}>{pesoLegible(e.tamanoBytes)} · {fmtFecha(e.createdAt)}</div></td>
                      <td style={{ fontSize: 13, color: "var(--muted)" }}>{e.destinatario}</td>
                      <td style={{ textAlign: "right" }}>
                        <button className="btn btn--sm btn--quiet" onClick={() => quitar(e, `¿Retirar «${e.nombre}»? Se eliminará y ${e.destinatario} ya no podrá descargarlo.`)}><Trash2 size={13} /> Retirar</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
