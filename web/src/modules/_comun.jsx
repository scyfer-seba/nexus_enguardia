/**
 * Piezas compartidas por las pantallas de Guardia Core. Solo reutilizan clases
 * y variables que ya existen en el sistema de diseño de App.jsx: no añaden CSS.
 */
import React, { useEffect, useRef, useState } from "react";

/**
 * Como `useState`, pero el valor sobrevive a una recarga de la página (queda en
 * `sessionStorage`, que es por pestaña): así F5 devuelve al mismo sector.
 */
export function useGuardado(clave, inicial) {
  const k = "eg:" + clave;
  const [v, setV] = useState(() => {
    try { const s = sessionStorage.getItem(k); return s == null ? inicial : JSON.parse(s); } catch { return inicial; }
  });
  useEffect(() => {
    try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento: no se recuerda */ }
  }, [k, v]);
  return [v, setV];
}

export function PageHead({ eyebrow, title, sub, children }) {
  return (
    <div className="pagehead">
      <div className="grow">
        <div className="eyebrow" style={{ marginBottom: 7 }}>{eyebrow}</div>
        <h1>{title}</h1>
        {sub && <div className="sub" style={{ marginTop: 7 }}>{sub}</div>}
      </div>
      {children && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{children}</div>}
    </div>
  );
}

export function Empty({ title, hint, action }) {
  return (
    <div className="empty">
      <div style={{ fontWeight: 600, color: "var(--text)", marginBottom: 4 }}>{title}</div>
      {hint && <div style={{ fontSize: 13 }}>{hint}</div>}
      {action && <div style={{ marginTop: 14 }}>{action}</div>}
    </div>
  );
}

/** Fila de filtros con las mismas .chip que usa Documentos en App.jsx. */
export function Chips({ valor, onChange, opciones }) {
  return (
    <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
      {opciones.map((o) => (
        <button
          key={o.valor ?? "todos"}
          className={`chip ${valor === o.valor ? "on" : ""}`}
          onClick={() => onChange(o.valor)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Props para que un div clicable (tarjeta) también se use con teclado: Tab + Enter/Espacio. */
export const clicable = (fn) => ({
  role: "button",
  tabIndex: 0,
  onClick: fn,
  onKeyDown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); } },
});

export const fmtFecha =(v) => (v ? new Date(v).toLocaleDateString("es-CL") : "—");

/** Lee un File y devuelve su contenido en base64 (sin el prefijo data:...). */
export function leerBase64(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",", 2)[1] ?? "");
    r.onerror = () => rej(new Error("No se pudo leer el archivo"));
    r.readAsDataURL(file);
  });
}

/** Insignia de estado reutilizando .badge y sus variantes de color existentes. */
export function EstadoBadge({ estado, mapa }) {
  const cls = mapa[estado] ?? "b-perm";
  return <span className={`badge ${cls}`}>{estado?.replace(/_/g, " ") ?? "—"}</span>;
}


const esc = (t) => String(t ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const tablaHtml = (data) =>
  `<table border="1" cellspacing="0" cellpadding="4" style="border-collapse:collapse;font:12px sans-serif;color:#111;background:#fff;border-color:#bbb">${
    data.map((f) => `<tr>${f.map((c) => `<td style="color:#111;background:#fff;white-space:nowrap">${esc(c instanceof Date ? c.toLocaleDateString("es-CL") : c)}</td>`).join("")}</tr>`).join("")
  }</table>`;

/**
 * Vista previa REAL del archivo, sin descargarlo. `ruta` es un endpoint de la
 * API que devuelve los bytes inline (p. ej. /v1/documentos/:id/contenido).
 * PDF e imágenes los muestra el navegador; Word y Excel se dibujan aquí mismo
 * (librerías cargadas solo cuando hace falta). Lo demás se ofrece descargar.
 */
export function VistaPrevia({ ruta, alto = 460 }) {
  const [e, setE] = useState({ fase: "cargando" });
  const [hoja, setHoja] = useState(0);
  const cont = useRef(null);

  useEffect(() => {
    let vivo = true;
    let url = null;
    setE({ fase: "cargando" });
    setHoja(0);
    if (cont.current) cont.current.innerHTML = "";
    (async () => {
      const r = await fetch("/api" + ruta, { credentials: "include", cache: "no-store" });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail ?? "No se pudo cargar la vista previa");
      const mime = (r.headers.get("content-type") ?? "").split(";")[0];
      const blob = await r.blob();
      if (!vivo) return;
      if (mime === "application/pdf" || mime.startsWith("image/")) {
        url = URL.createObjectURL(blob);
        setE({ fase: "ok", tipo: mime === "application/pdf" ? "pdf" : "img", url });
      } else if (mime.includes("wordprocessingml")) {
        const { renderAsync } = await import("docx-preview");
        if (!vivo) return;
        setE({ fase: "ok", tipo: "docx" });
        await new Promise((res) => setTimeout(res, 0));
        await renderAsync(blob, cont.current, undefined, { inWrapper: true, ignoreLastRenderedPageBreak: true });
        // Las páginas Word miden ~794 px: se reduce el zoom para que quepan en el panel.
        const hoja = cont.current.querySelector("section.docx");
        const marco = cont.current.querySelector(".docx-wrapper");
        if (hoja && marco) marco.style.zoom = Math.min(1, (cont.current.clientWidth - 16) / (hoja.offsetWidth + 60));
      } else if (mime.includes("spreadsheetml")) {
        const { default: leerExcel } = await import("read-excel-file/browser");
        const hojas = await leerExcel(blob);
        if (!vivo) return;
        setE({ fase: "ok", tipo: "xlsx", hojas });
      } else {
        setE({ fase: "noSoportado", mime });
      }
    })().catch((err) => vivo && setE({ fase: "error", msg: err.message }));
    return () => { vivo = false; if (url) URL.revokeObjectURL(url); };
  }, [ruta]);

  const abrirAparte = () => {
    let u = e.url;
    if (e.tipo === "docx") {
      u = URL.createObjectURL(new Blob([`<!doctype html><meta charset="utf-8"><body style="margin:0;background:#e5e5e5">${cont.current.innerHTML}</body>`], { type: "text/html" }));
    } else if (e.tipo === "xlsx") {
      u = URL.createObjectURL(new Blob([`<!doctype html><meta charset="utf-8"><body style="margin:16px">${
        e.hojas.map((h) => `<h3 style="font:600 14px sans-serif">${esc(h.sheet)}</h3>${tablaHtml(h.data)}`).join("")}</body>`], { type: "text/html" }));
    }
    window.open(u, "_blank", "noopener");
  };

  const marco = { border: "1px solid var(--line)", borderRadius: "var(--r)", background: "var(--canvas)", overflow: "hidden" };
  return (
    <div style={marco}>
      {e.fase === "cargando" && <div className="sub" style={{ padding: 28, textAlign: "center" }}>Cargando vista previa…</div>}
      {e.fase === "error" && <div className="sub" style={{ padding: 28, textAlign: "center" }}>{e.msg}</div>}
      {e.fase === "noSoportado" && (
        <div className="sub" style={{ padding: 28, textAlign: "center" }}>Este formato no se puede previsualizar en el navegador. Descárgalo para verlo.</div>
      )}
      {e.tipo === "pdf" && <iframe title="Vista previa" src={e.url} style={{ width: "100%", height: alto, border: 0, display: "block" }} />}
      {e.tipo === "img" && <img alt="Vista previa" src={e.url} style={{ maxWidth: "100%", maxHeight: alto, display: "block", margin: "0 auto" }} />}
      {e.tipo === "xlsx" && (
        <div>
          {e.hojas.length > 1 && (
            <div className="tabs" style={{ margin: 8, overflowX: "auto", overflowY: "hidden", flexWrap: "nowrap", whiteSpace: "nowrap", paddingBottom: 6 }}
              onWheel={(ev) => { ev.currentTarget.scrollLeft += ev.deltaY; }}>
              {e.hojas.map((h, i) => <button key={i} className={`tab ${hoja === i ? "on" : ""}`} style={{ flex: "0 0 auto" }} onClick={() => setHoja(i)}>{h.sheet}</button>)}
            </div>
          )}
          <div className="tblwrap" style={{ maxHeight: alto, overflow: "auto", background: "#fff", color: "#111" }}
            dangerouslySetInnerHTML={{ __html: tablaHtml(e.hojas[hoja]?.data ?? []) }} />
        </div>
      )}
      <div ref={cont} style={{ display: e.tipo === "docx" ? "block" : "none", maxHeight: alto, overflow: "auto" }} />
      {e.fase === "ok" && (
        <div style={{ padding: 8, textAlign: "center", borderTop: "1px solid var(--line)", background: "var(--paper)" }}>
          <button className="btn btn--sm" onClick={abrirAparte}>Abrir en el navegador</button>
        </div>
      )}
    </div>
  );
}
