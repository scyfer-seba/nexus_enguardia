/**
 * ENGUARDIA — Preview autocontenido
 * ---------------------------------------------------------------------
 * Vista de la interfaz REAL con datos de ejemplo en memoria: ningún
 * fetch, ninguna dependencia del backend. Sirve para mostrar el diseño
 * y la navegación sin tener la API, Postgres ni MinIO levantados.
 *
 * No es el código de producción — ese vive en web/src/App.jsx y habla
 * con la API de verdad. Este archivo reutiliza el CSS real de la
 * aplicación tal cual, tomado de App.jsx, para que el aspecto visual
 * coincida. El sidebar no colapsa solo en pantallas angostas: en la
 * app real tampoco lo hace automáticamente, así que aquí se deja el
 * mismo comportamiento — colapsar con el botón de abajo.
 *
 * Cómo usarlo:
 *   · Como artifact de Claude: se ve tal cual, ya interactivo.
 *   · Copiado a un proyecto Vite/CRA con "lucide-react" instalado:
 *       import PreviewEnguardia from "./PreviewEnguardia";
 *       export default function App() { return <PreviewEnguardia />; }
 *
 * Qué se puede recorrer: Panel, Personal (tabla + ficha), Documentos
 * (control documental + panel de un documento) y Alertas. El resto de
 * módulos de la aplicación real (Instalaciones, Cargos, Usuarios,
 * Roles, Bitácora, Configuración) siguen el mismo lenguaje visual y no
 * están aquí para mantener el archivo manejable como preview.
 */

import { useMemo, useState } from "react";
import {
  LayoutDashboard, Users, FolderOpen, Bell,
  Search, Plus, Upload, Download, Eye, AlertTriangle,
  CheckCircle2, X, Mail, Menu, ArrowUpRight, Trash2,
  RotateCcw, UserCog, FolderDown,
} from "lucide-react";

/* ═══════════════════════════════════════════════════════════════════
   SISTEMA DE DISEÑO — idéntico al de la aplicación real
   ═══════════════════════════════════════════════════════════════════ */

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=Inter:wght@400;450;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap');

.eg, .eg *, .eg *::before, .eg *::after { box-sizing: border-box; }
.eg {
  --red:#D8232A; --red-700:#B0151C; --red-tint:rgba(216,35,42,.08); --red-line:rgba(216,35,42,.28);
  --ink:#0B0B0C; --ink-2:#141416; --ink-3:#1E1E21; --ink-line:rgba(255,255,255,.08);
  --paper:#FFFFFF; --canvas:#F4F4F5; --line:#E6E6E9; --line-2:#F0F0F2;
  --text:#161618; --muted:#67676F; --faint:#9C9CA5;
  --r-sm:8px; --r:12px; --r-lg:16px;
  --sh-1:0 1px 2px rgba(11,11,12,.05);
  --sh-2:0 2px 6px rgba(11,11,12,.06), 0 1px 2px rgba(11,11,12,.04);
  --sh-3:0 12px 32px rgba(11,11,12,.14), 0 2px 8px rgba(11,11,12,.08);
  font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
  color:var(--text); background:var(--canvas);
  font-size:14px; line-height:1.5; -webkit-font-smoothing:antialiased;
  height:100%; display:flex; overflow:hidden;
}
.eg button, .eg input, .eg select, .eg textarea { font:inherit; color:inherit; }
.eg h1, .eg h2 { font-family:'Barlow Condensed',sans-serif; text-transform:uppercase;
  letter-spacing:.01em; font-weight:640; margin:0; }
.eg .mono { font-family:'JetBrains Mono',monospace; font-variant-numeric:tabular-nums; }
.eg .mark { color:var(--red); }
.eg .eyebrow { font-family:'Barlow Condensed',sans-serif; font-size:11.5px; font-weight:600;
  letter-spacing:.08em; text-transform:uppercase; color:var(--muted); }
.eg .sub { font-size:13px; color:var(--muted); }
.eg a { color:inherit; }
.eg ::-webkit-scrollbar { width:9px; height:9px; }
.eg ::-webkit-scrollbar-thumb { background:#D9D9DC; border-radius:8px; border:2px solid var(--canvas); }

.eg .side { width:236px; flex:0 0 auto; background:var(--ink); color:#fff; display:flex;
  flex-direction:column; height:100%; }
.eg .side.collapsed { width:64px; }
.eg .side-brand { display:flex; align-items:center; gap:9px; padding:18px 16px; }
.eg .side-brand .logo { font-family:'Barlow Condensed',sans-serif; font-weight:700; font-size:19px;
  letter-spacing:.01em; white-space:nowrap; }
.eg .side-brand .logo b { background:var(--red); padding:1px 5px; margin-left:1px; }
.eg .side-nav { flex:1; overflow-y:auto; padding:6px 10px; }
.eg .side-group { margin-top:14px; }
.eg .side-group:first-child { margin-top:2px; }
.eg .side-label { font-family:'Barlow Condensed',sans-serif; font-size:10.5px; font-weight:600;
  letter-spacing:.1em; text-transform:uppercase; color:rgba(255,255,255,.38); padding:0 10px 6px; }
.eg .side-item { display:flex; align-items:center; gap:10px; padding:8px 10px; border-radius:8px;
  cursor:pointer; font-size:13px; color:rgba(255,255,255,.72); transition:background .12s,color .12s;
  white-space:nowrap; position:relative; }
.eg .side-item:hover { background:rgba(255,255,255,.06); color:#fff; }
.eg .side-item.on { background:rgba(255,255,255,.09); color:#fff; }
.eg .side-item.on::before { content:''; position:absolute; left:-10px; top:6px; bottom:6px; width:3px;
  background:var(--red); border-radius:0 3px 3px 0; }
.eg .side-item .n { margin-left:auto; font-family:'JetBrains Mono',monospace; font-size:10.5px;
  background:rgba(255,255,255,.1); padding:1px 6px; border-radius:20px; }
.eg .side-item.on .n { background:var(--red); }
.eg .side-foot { padding:12px; border-top:1px solid var(--ink-line); }
.eg .side-toggle { display:flex; align-items:center; justify-content:center; width:100%; padding:8px;
  border-radius:8px; color:rgba(255,255,255,.5); cursor:pointer; background:transparent; border:none; }
.eg .side-toggle:hover { background:rgba(255,255,255,.06); color:#fff; }

.eg main { flex:1; min-width:0; display:flex; flex-direction:column; height:100%; }
.eg .topbar { flex:0 0 auto; height:58px; display:flex; align-items:center; gap:12px;
  padding:0 22px; background:var(--paper); border-bottom:1px solid var(--line); }
.eg .content { flex:1; overflow-y:auto; padding:22px 26px 60px; }

.eg .btn { display:inline-flex; align-items:center; gap:7px; padding:0 13px; height:34px;
  border-radius:var(--r-sm); border:1px solid var(--line); background:#fff; color:var(--text);
  font-size:13px; font-weight:500; cursor:pointer; transition:all .12s; white-space:nowrap; }
.eg .btn:hover { border-color:#D3D3D7; background:#FAFAFB; }
.eg .btn:disabled { opacity:.5; cursor:not-allowed; }
.eg .btn--sm { height:29px; padding:0 10px; font-size:12.5px; }
.eg .btn--red { background:var(--red); border-color:var(--red); color:#fff; }
.eg .btn--red:hover { background:var(--red-700); border-color:var(--red-700); }
.eg .btn--ink { background:var(--ink); border-color:var(--ink); color:#fff; }
.eg .btn--ink:hover { background:var(--ink-3); border-color:var(--ink-3); }
.eg .btn--quiet { border-color:transparent; background:transparent; }
.eg .btn--quiet:hover { background:var(--line-2); }
.eg .btn--icon { width:34px; padding:0; justify-content:center; }

.eg .input { width:100%; height:36px; padding:0 12px; border-radius:var(--r-sm);
  border:1px solid var(--line); background:#fff; font-size:13.5px; outline:none; transition:border-color .12s; }
.eg .input:focus { border-color:var(--ink); }
.eg .field label { display:block; font-size:12px; font-weight:550; color:var(--muted); margin-bottom:6px; }

.eg .card { background:var(--paper); border:1px solid var(--line); border-radius:var(--r-lg);
  box-shadow:var(--sh-1); }
.eg .card-h { display:flex; align-items:center; gap:10px; padding:15px 18px; border-bottom:1px solid var(--line-2); }
.eg .card-h .grow { flex:1; min-width:0; }
.eg .card-h h2 { font-size:16px; }
.eg .card-b { padding:16px 18px; }

.eg .grid { display:grid; gap:14px; }

.eg .kpi { padding:16px 18px; }
.eg .kpi .eyebrow { display:flex; align-items:center; gap:6px; }
.eg .kpi .val { font-family:'Barlow Condensed',sans-serif; font-size:34px; font-weight:640;
  line-height:1.05; margin-top:6px; }
.eg .kpi .delta { font-size:12px; margin-top:5px; display:flex; align-items:center; gap:4px; }

.eg .badge { display:inline-flex; align-items:center; gap:4px; padding:2px 8px; height:22px;
  border-radius:20px; font-size:11.5px; font-weight:550; white-space:nowrap; }
.eg .b-ok { background:#EAF6EC; color:#1C7A32; }
.eg .b-pronto { background:#FFF3E0; color:#B5690A; }
.eg .b-critico { background:#FFE9E5; color:var(--red-700); }
.eg .b-vencido { background:var(--red); color:#fff; }
.eg .b-perm { background:var(--line-2); color:var(--muted); }

.eg .tblwrap { overflow-x:auto; }
.eg .tbl { width:100%; border-collapse:collapse; font-size:13px; }
.eg .tbl th { text-align:left; font-size:11px; font-weight:600; letter-spacing:.04em; text-transform:uppercase;
  color:var(--faint); padding:9px 14px; border-bottom:1px solid var(--line); white-space:nowrap; }
.eg .tbl td { padding:11px 14px; border-bottom:1px solid var(--line-2); vertical-align:middle; }
.eg .tbl tbody tr { cursor:pointer; transition:background .1s; }
.eg .tbl tbody tr:hover { background:#FAFAFB; }
.eg .tbl tbody tr:last-child td { border-bottom:none; }

.eg .who { display:flex; align-items:center; gap:10px; min-width:0; }
.eg .who b { display:block; font-weight:550; }
.eg .who span { display:block; font-size:12px; color:var(--faint); font-family:'JetBrains Mono',monospace; }
.eg .av { width:32px; height:32px; border-radius:50%; background:var(--ink-3); color:#fff;
  display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:600;
  flex:0 0 auto; border:1px solid transparent; }
.eg .av.lg { width:72px; height:72px; font-size:22px; border-radius:14px; }
.eg .av.light { background:#EFEFF1; color:var(--ink); border-color:var(--line); }

.eg .chip { display:inline-flex; align-items:center; gap:5px; padding:0 12px; height:30px;
  border-radius:20px; border:1px solid var(--line); background:#fff; font-size:12.5px; font-weight:500;
  cursor:pointer; white-space:nowrap; }
.eg .chip.on { background:var(--ink); border-color:var(--ink); color:#fff; }
.eg .chip.on.red { background:var(--red); border-color:var(--red); }

.eg .scrim { position:fixed; inset:0; background:rgba(11,11,12,.4); z-index:40; animation:fade .15s; }
.eg .drawer { position:fixed; top:0; right:0; bottom:0; width:min(560px,100%); background:#fff;
  box-shadow:var(--sh-3); z-index:41; display:flex; flex-direction:column; animation:slide .18s; }
.eg .drawer-h { display:flex; align-items:flex-start; gap:12px; padding:18px 20px; border-bottom:1px solid var(--line); }
.eg .drawer-b { flex:1; overflow-y:auto; padding:20px; }
.eg .drawer-f { display:flex; gap:8px; padding:14px 20px; border-top:1px solid var(--line); justify-content:flex-end; }
@keyframes fade { from{opacity:0} to{opacity:1} }
@keyframes slide { from{transform:translateX(24px);opacity:0} to{transform:translateX(0);opacity:1} }

.eg .tabs { display:flex; gap:2px; border-bottom:1px solid var(--line); margin-bottom:16px; }
.eg .tab { padding:9px 4px; font-size:13px; font-weight:500; color:var(--muted); cursor:pointer;
  border-bottom:2px solid transparent; margin-right:18px; }
.eg .tab.on { color:var(--ink); border-color:var(--red); font-weight:600; }

.eg .tl { position:relative; padding-left:2px; }
.eg .tl-i { position:relative; padding:0 0 16px 18px; border-left:2px solid var(--line-2); }
.eg .tl-i:last-child { border-color:transparent; padding-bottom:0; }
.eg .tl-i::before { content:''; position:absolute; left:-5px; top:2px; width:8px; height:8px;
  border-radius:50%; background:var(--faint); }
.eg .tl-i.red::before { background:var(--red); }

.eg .empty { padding:44px 20px; text-align:center; color:var(--muted); }
.eg .empty svg { color:var(--faint); margin-bottom:10px; }

.eg .toast { position:fixed; bottom:20px; left:50%; transform:translateX(-50%); background:var(--ink);
  color:#fff; padding:11px 18px; border-radius:10px; font-size:13px; box-shadow:var(--sh-3); z-index:60;
  display:flex; align-items:center; gap:8px; animation:toastIn .18s; }
@keyframes toastIn { from{opacity:0; transform:translate(-50%,8px)} to{opacity:1; transform:translate(-50%,0)} }

.eg .ficha-h__banda { height:64px; background:var(--ink); position:relative; z-index:0; }
.eg .ficha-h__acento { position:absolute; right:0; top:0; bottom:0; width:132px;
  background:linear-gradient(100deg, transparent, var(--red) 42%); opacity:.92; }
.eg .ficha-h__cuerpo { padding:0 22px 20px; display:flex; flex-wrap:wrap; align-items:flex-start; gap:0 18px; }
.eg .ficha-h__av { flex:0 0 auto; margin-top:-30px; position:relative; z-index:1; }
.eg .ficha-h__av .av.lg { background:#fff; color:var(--ink); border:3px solid #fff; box-shadow:var(--sh-2); }
.eg .ficha-h__id { flex:1 1 300px; min-width:0; padding-top:14px; }
.eg .ficha-h__nombre { font-size:30px; line-height:1.12; letter-spacing:-.02em; font-weight:640;
  color:var(--ink); margin:0; overflow-wrap:break-word; }
.eg .ficha-h__insignias { display:flex; gap:7px; flex-wrap:wrap; margin-top:9px; }
.eg .ficha-h__meta { display:flex; align-items:center; gap:7px; flex-wrap:wrap; margin-top:9px;
  font-size:12.5px; color:var(--muted); }
.eg .ficha-h__meta i { width:3px; height:3px; border-radius:50%; background:var(--faint); display:inline-block; }
.eg .ficha-h__acciones { flex:0 1 auto; min-width:0; display:flex; gap:8px; margin-left:auto;
  padding-top:14px; flex-wrap:wrap; justify-content:flex-end; }
@media (max-width:860px) {
  .eg .ficha-h__nombre { font-size:23px; }
  .eg .ficha-h__acciones { margin-left:0; justify-content:flex-start; padding-top:16px; }
}
`;

/* ═══════════════════════════════════════════════════════════════════
   DATOS DE EJEMPLO — en memoria, no hay backend detrás de este preview
   ═══════════════════════════════════════════════════════════════════ */

const INSTALACIONES = [
  { id: "i1", nombre: "Mall Plaza Maule", cliente: "Plaza S.A." },
  { id: "i2", nombre: "Edificio Corporativo Apoquindo", cliente: "Grupo Falcon" },
  { id: "i3", nombre: "Planta Industrial Rancagua", cliente: "Cementos Bío Bío" },
];

const CARGOS = [
  { id: "c1", nombre: "Guardia de seguridad" },
  { id: "c2", nombre: "Supervisor de turno" },
  { id: "c3", nombre: "Nochero" },
];

const TIPOS_DOC = {
  os10: { nombre: "Credencial OS-10", categoria: "Acreditación", critico: true },
  contrato: { nombre: "Contrato de trabajo", categoria: "Contractual", critico: true },
  reentrena: { nombre: "Curso de reentrenamiento", categoria: "Capacitación", critico: true },
  antecedentes: { nombre: "Certificado de antecedentes", categoria: "Legal", critico: false },
  salud: { nombre: "Certificado de salud", categoria: "Previsional", critico: false },
  liquidacion: { nombre: "Liquidación de sueldo", categoria: "Remuneraciones", critico: false },
};

const hoy = new Date();
const dia = (n) => { const d = new Date(hoy); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const fmt = (iso) => iso ? new Date(iso + "T00:00:00").toLocaleDateString("es-CL", { day: "2-digit", month: "short", year: "numeric" }) : "—";

const TRABAJADORES = [
  { id: "t1", rut: "33.333.333-3", nombres: "Juan Andrés", apellidos: "Pérez Soto",
    cargoId: "c1", instalacionId: "i1", estado: "Activo", ingreso: dia(-4), email: "juan.perez@correo.cl",
    telefono: "+56 9 5123 4455", comuna: "Talca" },
  { id: "t2", rut: "12.345.678-5", nombres: "María de los Ángeles", apellidos: "Bustamante Villaseñor",
    cargoId: "c2", instalacionId: "i1", estado: "Activo", ingreso: dia(-2190), email: "mbustamante@correo.cl",
    telefono: "+56 9 8877 2211", comuna: "Curicó" },
  { id: "t3", rut: "9.876.543-K", nombres: "José María", apellidos: "Ñuñez O'Higgins",
    cargoId: "c1", instalacionId: "i2", estado: "Licencia médica", ingreso: dia(-980), email: "jnunez@correo.cl",
    telefono: "+56 9 3344 5566", comuna: "Providencia" },
  { id: "t4", rut: "17.222.111-9", nombres: "Carla Andrea", apellidos: "Muñoz Sepúlveda",
    cargoId: "c3", instalacionId: "i3", estado: "Activo", ingreso: dia(-45), email: "carla.munoz@correo.cl",
    telefono: "+56 9 6677 8899", comuna: "Rancagua" },
  { id: "t5", rut: "14.998.221-7", nombres: "Pedro Pablo", apellidos: "Fuentealba Rojas",
    cargoId: "c2", instalacionId: "i2", estado: "Activo", ingreso: dia(-1500), email: "pfuentealba@correo.cl",
    telefono: "+56 9 1122 3344", comuna: "Ñuñoa" },
];

const DOCUMENTOS = [
  { id: "d1", trabajadorId: "t1", clave: "contrato", vencimiento: null, emision: dia(-4), version: 1, favorito: false },
  { id: "d2", trabajadorId: "t2", clave: "os10", vencimiento: dia(4), emision: dia(-720), version: 3, favorito: true },
  { id: "d3", trabajadorId: "t2", clave: "contrato", vencimiento: null, emision: dia(-2190), version: 1, favorito: false },
  { id: "d4", trabajadorId: "t2", clave: "liquidacion", vencimiento: null, emision: dia(-30), version: 1, favorito: false },
  { id: "d5", trabajadorId: "t3", clave: "os10", vencimiento: dia(-6), emision: dia(-1100), version: 2, favorito: false },
  { id: "d6", trabajadorId: "t3", clave: "antecedentes", vencimiento: dia(-1), emision: dia(-360), version: 1, favorito: false },
  { id: "d7", trabajadorId: "t4", clave: "contrato", vencimiento: null, emision: dia(-45), version: 1, favorito: false },
  { id: "d8", trabajadorId: "t4", clave: "salud", vencimiento: dia(18), emision: dia(-347), version: 1, favorito: false },
  { id: "d9", trabajadorId: "t5", clave: "os10", vencimiento: dia(55), emision: dia(-660), version: 2, favorito: false },
  { id: "d10", trabajadorId: "t5", clave: "reentrena", vencimiento: dia(9), emision: dia(-356), version: 1, favorito: true },
];

const trabajador = (id) => TRABAJADORES.find((t) => t.id === id);
const cargoDe = (t) => CARGOS.find((c) => c.id === t.cargoId)?.nombre ?? "—";
const instDe = (t) => INSTALACIONES.find((i) => i.id === t.instalacionId)?.nombre ?? "—";
const iniciales = (t) => (t.nombres[0] ?? "") + (t.apellidos[0] ?? "");

function estadoDoc(d) {
  if (!d.vencimiento) return "permanente";
  const dias = Math.round((new Date(d.vencimiento) - hoy) / 86400000);
  if (dias < 0) return "vencido";
  if (dias === 0) return "hoy";
  if (dias <= 7) return "critico";
  if (dias <= 30) return "pronto";
  return "vigente";
}
const ESTADO_META = {
  permanente: { label: "Sin vencimiento", clase: "b-perm" },
  vigente: { label: "Vigente", clase: "b-ok" },
  pronto: { label: "Por vencer", clase: "b-pronto" },
  critico: { label: "Crítico", clase: "b-critico" },
  hoy: { label: "Vence hoy", clase: "b-vencido" },
  vencido: { label: "Vencido", clase: "b-vencido" },
};

const NAV = [
  { grupo: "General", items: [
    { id: "panel", label: "Panel", icon: LayoutDashboard },
    { id: "alertas", label: "Alertas", icon: Bell, n: DOCUMENTOS.filter((d) => ["vencido", "hoy", "critico"].includes(estadoDoc(d))).length },
  ]},
  { grupo: "Gestión", items: [
    { id: "personal", label: "Personal", icon: Users, n: TRABAJADORES.length },
    { id: "control", label: "Control documental", icon: FolderOpen, n: DOCUMENTOS.length },
  ]},
];

/* ═══════════════════════════════════════════════════════════════════
   PRIMITIVAS
   ═══════════════════════════════════════════════════════════════════ */

function PageHead({ eyebrow, title, sub, children }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 16, marginBottom: 20, flexWrap: "wrap" }}>
      <div style={{ flex: 1, minWidth: 240 }}>
        <div className="eyebrow" style={{ marginBottom: 4 }}>{eyebrow}</div>
        <h1 style={{ fontSize: 25 }}>{title}</h1>
        {sub && <div className="sub" style={{ marginTop: 5, maxWidth: 560 }}>{sub}</div>}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{children}</div>
    </div>
  );
}

function Empty({ icon: Icon, title, hint }) {
  return (
    <div className="empty">
      <Icon size={26} />
      <div style={{ fontWeight: 550, fontSize: 14, color: "var(--text)", marginTop: 6 }}>{title}</div>
      {hint && <div className="sub" style={{ marginTop: 3 }}>{hint}</div>}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   VISTA: PANEL
   ═══════════════════════════════════════════════════════════════════ */

function Panel({ ir, aviso }) {
  const conteo = useMemo(() => {
    const c = { vencido: 0, hoy: 0, critico: 0, pronto: 0, vigente: 0, permanente: 0 };
    DOCUMENTOS.forEach((d) => c[estadoDoc(d)]++);
    return c;
  }, []);
  const malos = conteo.vencido + conteo.hoy + conteo.critico;

  return (
    <>
      <PageHead eyebrow="Preview" title={<>Panel de <span className="mark">control</span></>}
        sub="Vista general del cumplimiento documental de la dotación, con datos de ejemplo.">
        <button className="btn" onClick={() => aviso("En la aplicación real esto exporta un CSV")}>
          <Download size={15} /> Exportar reporte
        </button>
        <button className="btn btn--red" onClick={() => aviso("Abriría el formulario de alta")}>
          <Plus size={15} /> Nuevo trabajador
        </button>
      </PageHead>

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", marginBottom: 16 }}>
        <div className="card kpi">
          <div className="eyebrow">Dotación activa</div>
          <div className="val mono">{TRABAJADORES.filter((t) => t.estado === "Activo").length}</div>
          <div className="delta" style={{ color: "var(--muted)" }}>de {TRABAJADORES.length} en total</div>
        </div>
        <div className="card kpi">
          <div className="eyebrow">Documentos vencidos</div>
          <div className="val mono" style={{ color: "var(--red)" }}>{conteo.vencido + conteo.hoy}</div>
          <div className="delta" style={{ color: "var(--red-700)" }}><AlertTriangle size={12} /> requieren acción hoy</div>
        </div>
        <div className="card kpi">
          <div className="eyebrow">Por vencer (30 días)</div>
          <div className="val mono">{conteo.critico + conteo.pronto}</div>
          <div className="delta" style={{ color: "var(--muted)" }}>{conteo.critico} en los próximos 7 días</div>
        </div>
        <div className="card kpi">
          <div className="eyebrow">Cumplimiento</div>
          <div className="val mono">{Math.round(((DOCUMENTOS.length - malos) / DOCUMENTOS.length) * 100)}%</div>
          <div className="delta" style={{ color: "#1C7A32" }}><CheckCircle2 size={12} /> del archivo al día</div>
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: "1.4fr 1fr" }}>
        <div className="card">
          <div className="card-h"><div className="grow"><h2>Instalaciones</h2>
            <div className="sub">Dotación y estado documental por punto de servicio</div></div></div>
          <div className="tblwrap">
            <table className="tbl">
              <thead><tr><th>Instalación</th><th>Cliente</th><th>Dotación</th><th>Estado</th></tr></thead>
              <tbody>
                {INSTALACIONES.map((i) => {
                  const gente = TRABAJADORES.filter((t) => t.instalacionId === i.id);
                  const docs = DOCUMENTOS.filter((d) => gente.some((t) => t.id === d.trabajadorId));
                  const malo = docs.some((d) => ["vencido", "hoy"].includes(estadoDoc(d)));
                  return (
                    <tr key={i.id} onClick={() => ir("personal")}>
                      <td><b style={{ fontWeight: 550 }}>{i.nombre}</b></td>
                      <td style={{ color: "var(--muted)" }}>{i.cliente}</td>
                      <td className="mono">{gente.length}</td>
                      <td>{malo
                        ? <span className="badge b-vencido">Requiere atención</span>
                        : <span className="badge b-ok">Al día</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-h"><div className="grow"><h2>Documentación faltante</h2>
            <div className="sub">Exigida por el cargo y ausente en el archivo</div></div></div>
          <div className="card-b">
            <Empty icon={CheckCircle2} title="Sin faltantes en este ejemplo"
              hint="En datos reales, aquí aparece quién no tiene un documento que su cargo exige." />
          </div>
        </div>
      </div>
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   VISTA: ALERTAS
   ═══════════════════════════════════════════════════════════════════ */

function Alertas({ verDoc, aviso }) {
  const grupos = useMemo(() => {
    const g = { vencido: [], hoy: [], critico: [], pronto: [] };
    DOCUMENTOS.forEach((d) => { const e = estadoDoc(d); if (g[e]) g[e].push(d); });
    return g;
  }, []);

  return (
    <>
      <PageHead eyebrow="Preview" title={<>Vencimientos y <span className="mark">avisos</span></>}
        sub="Documentos agrupados por urgencia. En la aplicación real, cada tarjeta dispara un correo por responsable.">
        <button className="btn" onClick={() => aviso("Enviaría el digesto por correo")}>
          <Mail size={15} /> Enviar digesto ahora
        </button>
      </PageHead>

      <div className="grid" style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 4 }}>
        {[
          ["vencido", "Vencidos", "b-vencido"],
          ["hoy", "Vencen hoy", "b-vencido"],
          ["critico", "Críticos (≤7 días)", "b-critico"],
          ["pronto", "Por vencer (≤30 días)", "b-pronto"],
        ].map(([k, label, clase]) => (
          <div key={k} className="card" style={{ padding: "14px 16px" }}>
            <div className="eyebrow">{label}</div>
            <div className="mono" style={{ fontSize: 26, fontWeight: 700, marginTop: 4 }}>{grupos[k].length}</div>
          </div>
        ))}
      </div>

      {["vencido", "hoy", "critico", "pronto"].map((k) => grupos[k].length > 0 && (
        <div className="card" key={k} style={{ marginTop: 16 }}>
          <div className="card-h"><span className={`badge ${ESTADO_META[k].clase}`}>{ESTADO_META[k].label}</span>
            <div className="grow" /></div>
          <div className="tblwrap">
            <table className="tbl">
              <thead><tr><th>Documento</th><th>Trabajador</th><th>Instalación</th><th>Vence</th><th></th></tr></thead>
              <tbody>
                {grupos[k].map((d) => {
                  const t = trabajador(d.trabajadorId);
                  const tp = TIPOS_DOC[d.clave];
                  return (
                    <tr key={d.id} onClick={() => verDoc(d)}>
                      <td><b style={{ fontWeight: 550 }}>{tp.nombre}</b>
                        {tp.critico && <span className="badge b-critico" style={{ marginLeft: 8, height: 18, fontSize: 10 }}>CRÍTICO</span>}</td>
                      <td>{t.nombres} {t.apellidos}</td>
                      <td style={{ color: "var(--muted)" }}>{instDe(t)}</td>
                      <td className="mono">{fmt(d.vencimiento)}</td>
                      <td><button className="btn btn--sm btn--red" onClick={(e) => { e.stopPropagation(); verDoc(d); }}>
                        <Upload size={13} /> Renovar</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   VISTA: PERSONAL
   ═══════════════════════════════════════════════════════════════════ */

function Personal({ verFicha, aviso }) {
  const [q, setQ] = useState("");
  const filtrados = TRABAJADORES.filter((t) =>
    `${t.nombres} ${t.apellidos} ${t.rut}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <PageHead eyebrow="Preview" title={<>Personal en <span className="mark">dotación</span></>}
        sub="Ficha completa de cada trabajador, con su estado documental resumido.">
        <button className="btn" onClick={() => aviso("Descargaría la nómina en CSV")}>
          <Download size={15} /> Exportar nómina
        </button>
        <button className="btn" onClick={() => aviso("Generaría un ZIP con el expediente de cada trabajador")}>
          <FolderDown size={15} /> Expedientes ZIP
        </button>
        <button className="btn btn--red" onClick={() => aviso("Abriría el formulario de alta")}>
          <Plus size={15} /> Nuevo trabajador
        </button>
      </PageHead>

      <div className="card">
        <div className="card-h">
          <div style={{ position: "relative", flex: "1 1 260px" }}>
            <Search size={15} style={{ position: "absolute", left: 11, top: 10.5, color: "var(--faint)" }} />
            <input className="input" style={{ paddingLeft: 34 }} placeholder="Buscar por nombre o RUT…"
              value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        <div className="tblwrap">
          <table className="tbl">
            <thead><tr><th>Trabajador</th><th>Cargo</th><th>Instalación</th><th>Estado</th><th>Documentos</th></tr></thead>
            <tbody>
              {filtrados.map((t) => {
                const docs = DOCUMENTOS.filter((d) => d.trabajadorId === t.id);
                const malos = docs.filter((d) => ["vencido", "hoy"].includes(estadoDoc(d))).length;
                return (
                  <tr key={t.id} onClick={() => verFicha(t.id)}>
                    <td><div className="who"><div className="av">{iniciales(t)}</div>
                      <div><b>{t.nombres} {t.apellidos}</b><span>{t.rut}</span></div></div></td>
                    <td>{cargoDe(t)}</td>
                    <td style={{ color: "var(--muted)" }}>{instDe(t)}</td>
                    <td><span className={`badge ${t.estado === "Activo" ? "b-ok" : "b-pronto"}`}>{t.estado}</span></td>
                    <td>{malos > 0
                      ? <span className="badge b-vencido">{malos} vencido(s)</span>
                      : <span className="badge b-ok">Al día</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   FICHA DEL TRABAJADOR (drawer)
   ═══════════════════════════════════════════════════════════════════ */

function antiguedadTexto(ingreso) {
  const d = Math.floor((hoy - new Date(ingreso + "T00:00:00")) / 86400000);
  if (d < 31) return `${d} día(s) en la empresa`;
  if (d < 365) return `${Math.floor(d / 30)} mes(es) en la empresa`;
  return `${Math.floor(d / 365)} año(s) de antigüedad`;
}

function FichaDrawer({ id, cerrar, verDoc, aviso }) {
  const t = trabajador(id);
  const docs = DOCUMENTOS.filter((d) => d.trabajadorId === id);
  const malos = docs.filter((d) => ["vencido", "hoy"].includes(estadoDoc(d))).length;
  const proximos = docs.filter((d) => estadoDoc(d) === "critico").length;

  return (
    <>
      <div className="scrim" onClick={cerrar} />
      <aside className="drawer" style={{ width: "min(680px,100%)" }}>
        <button className="btn btn--icon btn--quiet" onClick={cerrar}
          style={{ position: "absolute", top: 14, right: 14, zIndex: 2, background: "rgba(255,255,255,.9)" }}>
          <X size={17} />
        </button>

        <div className="drawer-b" style={{ padding: 0 }}>
          <div className="ficha-h__banda"><div className="ficha-h__acento" /></div>
          <div className="ficha-h__cuerpo">
            <div className="ficha-h__av"><div className="av lg">{iniciales(t)}</div></div>
            <div className="ficha-h__id">
              <h1 className="ficha-h__nombre">{t.nombres} {t.apellidos}</h1>
              <div className="ficha-h__insignias">
                <span className={`badge ${t.estado === "Activo" ? "b-ok" : "b-pronto"}`}>{t.estado}</span>
                {malos > 0 && <span className="badge b-vencido"><AlertTriangle size={12} /> {malos} documento(s) vencido(s)</span>}
                {proximos > 0 && <span className="badge b-critico">{proximos} por vencer</span>}
              </div>
              <div className="ficha-h__meta">
                <span className="mono">{t.rut}</span>
                <i />{cargoDe(t)}<i />{instDe(t)}<i />{antiguedadTexto(t.ingreso)}
              </div>
            </div>
            <div className="ficha-h__acciones">
              <button className="btn" onClick={() => aviso(`Abriría el correo a ${t.email}`)}><Mail size={15} /> Escribir</button>
              <button className="btn" onClick={() => aviso("Abriría el formulario de edición")}><UserCog size={15} /> Editar ficha</button>
              <button className="btn" onClick={() => aviso("Descargaría un ZIP con el expediente completo")}><FolderDown size={15} /> Expediente ZIP</button>
              <button className="btn btn--red" onClick={() => aviso("Abriría el selector de archivo")}><Upload size={15} /> Cargar documento</button>
            </div>
          </div>

          <div style={{ padding: "0 22px 22px" }}>
            <div className="eyebrow" style={{ margin: "4px 0 10px" }}>Documentos</div>
            <div className="tblwrap" style={{ border: "1px solid var(--line)", borderRadius: "var(--r)" }}>
              <table className="tbl">
                <thead><tr><th>Documento</th><th>Vence</th><th>Estado</th></tr></thead>
                <tbody>
                  {docs.map((d) => {
                    const tp = TIPOS_DOC[d.clave]; const e = estadoDoc(d);
                    return (
                      <tr key={d.id} onClick={() => verDoc(d)}>
                        <td><b style={{ fontWeight: 550 }}>{tp.nombre}</b></td>
                        <td className="mono">{fmt(d.vencimiento)}</td>
                        <td><span className={`badge ${ESTADO_META[e].clase}`}>{ESTADO_META[e].label}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   PANEL DE UN DOCUMENTO (drawer)
   ═══════════════════════════════════════════════════════════════════ */

function DocDrawer({ doc, cerrar, aviso }) {
  const t = trabajador(doc.trabajadorId);
  const tp = TIPOS_DOC[doc.clave];
  const e = estadoDoc(doc);
  const [fav, setFav] = useState(doc.favorito);

  return (
    <>
      <div className="scrim" onClick={cerrar} />
      <aside className="drawer">
        <div className="drawer-h">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="eyebrow" style={{ marginBottom: 4 }}>{tp.categoria}</div>
            <h2 style={{ fontSize: 18 }}>{tp.nombre}</h2>
            <div className="sub" style={{ marginTop: 3 }}>{t.nombres} {t.apellidos} · {t.rut}</div>
          </div>
          <button className="btn btn--icon btn--quiet" onClick={() => { setFav(!fav); aviso(!fav ? "Agregado a favoritos" : "Quitado de favoritos"); }}>
            <Eye size={16} style={{ opacity: fav ? 1 : .4 }} />
          </button>
          <button className="btn btn--icon btn--quiet" onClick={cerrar}><X size={17} /></button>
        </div>

        <div className="drawer-b">
          <div style={{ display: "flex", gap: 8, marginBottom: 18 }}>
            <span className={`badge ${ESTADO_META[e].clase}`}>{ESTADO_META[e].label}</span>
            <span className="badge b-perm mono">v{doc.version}</span>
            {tp.critico && <span className="badge b-critico">Crítico</span>}
          </div>

          <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 14 }}>
            <div className="field"><label>Emisión</label><div className="mono">{fmt(doc.emision)}</div></div>
            <div className="field"><label>Vencimiento</label><div className="mono">{fmt(doc.vencimiento)}</div></div>
            <div className="field"><label>Instalación</label><div>{instDe(t)}</div></div>
            <div className="field"><label>Cargo</label><div>{cargoDe(t)}</div></div>
          </div>

          <div className="eyebrow" style={{ margin: "22px 0 10px" }}>Versionado</div>
          <div className="tl">
            {Array.from({ length: doc.version }, (_, i) => doc.version - i).map((v, i) => (
              <div key={v} className={`tl-i ${i === 0 ? "red" : ""}`}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <b className="mono" style={{ fontSize: 13 }}>v{v}</b>
                  {i === 0 && <span className="badge b-vencido" style={{ height: 19, fontSize: 10 }}>VIGENTE</span>}
                </div>
                <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>
                  {i === 0 ? "Versión vigente" : "Carga anterior"}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="drawer-f">
          <button className="btn btn--quiet" onClick={() => aviso("Daría de baja el documento (no lo borra)")}>
            <Trash2 size={15} /> Dar de baja
          </button>
          <button className="btn" onClick={cerrar}>Cerrar</button>
          {tp && doc.vencimiento && (
            <button className="btn" onClick={() => aviso("Abriría el campo de nuevo vencimiento")}>
              <RotateCcw size={15} /> Renovar
            </button>
          )}
          <button className="btn btn--red" onClick={() => aviso("Abriría el selector de archivo para v" + (doc.version + 1))}>
            <Upload size={15} /> Cargar versión nueva
          </button>
        </div>
      </aside>
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   CONTROL DOCUMENTAL
   ═══════════════════════════════════════════════════════════════════ */

function Control({ verDoc, aviso }) {
  const [filtro, setFiltro] = useState("todos");
  const lista = DOCUMENTOS.filter((d) => filtro === "todos" || estadoDoc(d) === filtro);

  return (
    <>
      <PageHead eyebrow="Preview" title={<>Control <span className="mark">documental</span></>}
        sub="Todo el archivo, filtrable por estado de vencimiento.">
        <button className="btn" onClick={() => aviso("Descargaría el informe en CSV")}>
          <Download size={15} /> Exportar informe
        </button>
      </PageHead>

      <div className="card">
        <div className="card-h" style={{ gap: 7, flexWrap: "wrap" }}>
          {["todos", "vencido", "hoy", "critico", "pronto", "vigente", "permanente"].map((k) => (
            <button key={k} className={`chip ${filtro === k ? "on red" : ""}`} onClick={() => setFiltro(k)}>
              {k === "todos" ? "Todos" : ESTADO_META[k].label}
            </button>
          ))}
        </div>
        {lista.length === 0
          ? <Empty icon={FolderOpen} title="Sin documentos en este estado" />
          : (
            <div className="tblwrap">
              <table className="tbl">
                <thead><tr><th>Documento</th><th>Trabajador</th><th>Categoría</th><th>Vence</th><th>Estado</th></tr></thead>
                <tbody>
                  {lista.map((d) => {
                    const t = trabajador(d.trabajadorId); const tp = TIPOS_DOC[d.clave]; const e = estadoDoc(d);
                    return (
                      <tr key={d.id} onClick={() => verDoc(d)}>
                        <td><b style={{ fontWeight: 550 }}>{tp.nombre}</b></td>
                        <td>{t.nombres} {t.apellidos}</td>
                        <td style={{ color: "var(--muted)" }}>{tp.categoria}</td>
                        <td className="mono">{fmt(d.vencimiento)}</td>
                        <td><span className={`badge ${ESTADO_META[e].clase}`}>{ESTADO_META[e].label}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
      </div>
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   SHELL
   ═══════════════════════════════════════════════════════════════════ */

export default function PreviewEnguardia() {
  const [vista, setVista] = useState("panel");
  const [colapsado, setColapsado] = useState(false);
  const [fichaId, setFichaId] = useState(null);
  const [doc, setDoc] = useState(null);
  const [toast, setToast] = useState(null);

  const aviso = (msg) => { setToast(msg); setTimeout(() => setToast(null), 2600); };
  const verFicha = (id) => { setDoc(null); setFichaId(id); };
  const verDoc = (d) => setDoc(d);

  const vistas = {
    panel: <Panel ir={setVista} aviso={aviso} />,
    alertas: <Alertas verDoc={verDoc} aviso={aviso} />,
    personal: <Personal verFicha={verFicha} aviso={aviso} />,
    control: <Control verDoc={verDoc} aviso={aviso} />,
  };

  return (
    <div className="eg">
      <style>{CSS}</style>

      <aside className={`side ${colapsado ? "collapsed" : ""}`}>
        <div className="side-brand">
          <div className="logo">{colapsado ? <b>E</b> : <>EN<b>GUARDIA</b></>}</div>
        </div>
        <nav className="side-nav">
          {NAV.map((g) => (
            <div className="side-group" key={g.grupo}>
              {!colapsado && <div className="side-label">{g.grupo}</div>}
              {g.items.map((it) => (
                <div key={it.id} className={`side-item ${vista === it.id ? "on" : ""}`}
                  onClick={() => setVista(it.id)} title={colapsado ? it.label : undefined}>
                  <it.icon size={16} />
                  {!colapsado && <span>{it.label}</span>}
                  {!colapsado && it.n != null && <span className="n">{it.n}</span>}
                </div>
              ))}
            </div>
          ))}
        </nav>
        <div className="side-foot">
          <button className="side-toggle" onClick={() => setColapsado(!colapsado)}>
            <Menu size={16} />
          </button>
        </div>
      </aside>

      <main>
        <div className="topbar">
          <div style={{ position: "relative", width: 280 }}>
            <Search size={15} style={{ position: "absolute", left: 11, top: 10.5, color: "var(--faint)" }} />
            <input className="input" style={{ paddingLeft: 34 }} placeholder="Buscar personas, documentos…" readOnly
              onClick={() => aviso("Abriría el buscador global (⌘K)")} />
          </div>
          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>
            <span className="badge b-perm">Vista previa · datos de ejemplo</span>
            <div className="av" style={{ background: "var(--red)" }}>RH</div>
          </div>
        </div>

        <div className="content">
          {vistas[vista]}
        </div>
      </main>

      {fichaId && <FichaDrawer id={fichaId} cerrar={() => setFichaId(null)} verDoc={verDoc} aviso={aviso} />}
      {doc && <DocDrawer doc={doc} cerrar={() => setDoc(null)} aviso={aviso} />}

      {toast && (
        <div className="toast">
          <ArrowUpRight size={14} style={{ opacity: .6 }} />
          {toast}
        </div>
      )}
    </div>
  );
}
