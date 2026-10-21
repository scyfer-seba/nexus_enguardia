/**
 * ENGUARDIA SPA — Plataforma de Gestión de Personal y Control Documental
 * -------------------------------------------------------------------------
 * Prototipo funcional de alta fidelidad (una sola pieza, datos en memoria).
 *
 * Identidad: negro (estructura), blanco (lienzo), rojo (acción y riesgo).
 * El elemento firma es el "bloque rojo" del logotipo, reutilizado como
 * marcador de navegación activa, antetítulo de sección y sello de estado.
 *
 * Arquitectura del prototipo:
 *   tokens/CSS  → sistema de diseño
 *   dominio     → catálogos, trabajadores, documentos, permisos, bitácora
 *   primitivas  → Badge, Card, Btn, Field, Tabla, Drawer
 *   vistas      → Panel, Alertas, Documentos (genérica), Personal, Ficha,
 *                 Instalaciones, Cargos, Usuarios, Roles, Bitácora, Config
 *   shell       → Sidebar + Topbar + Buscador global (⌘K)
 */

import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import {
  INSTALACIONES, CARGOS, TIPOS_DOC, TIPO, CLAVE_TIPO, TRABAJADORES, DOCUMENTOS, USUARIOS,
  BITACORA, ENTIDADES_BITACORA, ROLES, GRUPOS_PERMISO, PANEL, CONFIG,
  sesion, alPerderSesion, refrescarSesion, puede, api, cargarTodo, recargarBitacora, subirDocumento, subirVersion,
  exportarCsv, abrirDocumento, descargarExpediente, pesoLegible, formatoLegible,
  formatearRut, motivoRechazo, TAMANO_MAXIMO_LEGIBLE, TOPE_DOCUMENTOS,
} from "./datos.js";
import {
  FormTrabajador, FormInstalacion, FormCargo, FormTipoDocumento, FormUsuario, FormClaveUsuario, FormRol,
} from "./formularios.jsx";
import SistemaGestion from "./modules/SistemaGestion.jsx";
import Auditorias from "./modules/Auditorias.jsx";
import Generador from "./modules/Generador.jsx";
import Reportes from "./modules/Reportes.jsx";
import Liquidaciones from "./modules/Liquidaciones.jsx";
import Pronexo from "./modules/Pronexo.jsx";
import { clicable, VistaPrevia } from "./modules/_comun.jsx";
import {
  LayoutDashboard, Users, FileText, FolderOpen, Bell, Building2, BadgeCheck,
  Shield, UserCog, ScrollText, Settings, Search, Plus, Filter, ChevronRight,
  Upload, Download, FolderDown, Eye, Star, Clock, AlertTriangle, CheckCircle2,
  X, Mail, Phone, MapPin, Briefcase, CalendarDays,
  FileCheck2, FileClock, FileX2, Menu, LogOut, ArrowUpRight, Paperclip,
  CircleDot, Landmark, HeartPulse, PiggyBank, Trash2, RotateCcw, Check,
  Moon, Sun, CloudUpload, HardDrive,
} from "lucide-react";

/** Preferencia de tema, guardada en este equipo (no viaja con la sesión ni
 *  con el usuario: cada navegador/equipo recuerda la suya). */
const CLAVE_TEMA = "eg-tema";
function leerTemaGuardado() {
  try { return localStorage.getItem(CLAVE_TEMA) === "oscuro" ? "oscuro" : "claro"; }
  catch { return "claro"; }
}

/* ═══════════════════════════════════════════════════════════════════════
   SISTEMA DE DISEÑO
   ═══════════════════════════════════════════════════════════════════════ */

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=Inter:wght@400;450;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap');

.eg, .eg *, .eg *::before, .eg *::after { box-sizing: border-box; }
.eg {
  --red:#D8232A; --red-700:#B0151C; --red-tint:rgba(216,35,42,.08); --red-line:rgba(216,35,42,.28);
  --red-text:#B0151C;
  --ink:#0B0B0C; --ink-2:#141416; --ink-3:#1E1E21; --ink-line:rgba(255,255,255,.08);
  --paper:#FFFFFF; --canvas:#F4F4F5; --line:#E6E6E9; --line-2:#F0F0F2; --line-strong:#D6D6DA;
  --surface-hover:#FBFBFC; --av-light-bg:#EFEFF1;
  --ok-bg:#F1F1F3; --ok-fg:#4A4A52;
  --activo-bg:#E7F6EC; --activo-fg:#0F7A3D; --activo-line:#BFE6CD;
  --text:#161618; --muted:#67676F; --faint:#9C9CA5;
  --r-sm:8px; --r:12px; --r-lg:16px;
  --sh-1:0 1px 2px rgba(11,11,12,.05);
  --sh-2:0 2px 6px rgba(11,11,12,.06), 0 1px 2px rgba(11,11,12,.04);
  --sh-3:0 12px 32px rgba(11,11,12,.14), 0 2px 8px rgba(11,11,12,.08);
  font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
  color:var(--text); background:var(--canvas);
  font-size:14px; line-height:1.5; -webkit-font-smoothing:antialiased;
  height:100%; display:flex; overflow:hidden;
  transition:background .18s, color .18s;
}
/* Modo oscuro: preferencia local del equipo (no viaja con la sesión ni con
   el usuario). Solo redefine tokens de superficie/texto — el rojo e --ink de
   la marca se mantienen intactos en ambos modos. */
.eg[data-theme="dark"] {
  --paper:#18181B; --canvas:#0E0E10; --line:rgba(255,255,255,.10); --line-2:rgba(255,255,255,.06);
  --line-strong:rgba(255,255,255,.18); --surface-hover:#212125; --av-light-bg:#232327;
  --ok-bg:#232327; --ok-fg:#C7C7CE;
  --activo-bg:rgba(74,222,128,.14); --activo-fg:#4ADE80; --activo-line:rgba(74,222,128,.35);
  --red-tint:rgba(216,35,42,.16); --red-line:rgba(216,35,42,.4); --red-text:#F87171;
  --text:#F2F2F3; --muted:#9A9AA2; --faint:#6E6E76;
  --sh-1:0 1px 2px rgba(0,0,0,.5);
  --sh-2:0 2px 10px rgba(0,0,0,.55), 0 1px 2px rgba(0,0,0,.4);
  --sh-3:0 20px 44px rgba(0,0,0,.65), 0 2px 10px rgba(0,0,0,.5);
}
.eg button, .eg input, .eg select, .eg textarea { font:inherit; color:inherit; }
.eg ::selection { background:var(--red); color:#fff; }
.eg :focus-visible { outline:2px solid var(--red); outline-offset:2px; border-radius:4px; }

/* — tipografía — */
.eg .display { font-family:'Barlow Condensed',Impact,sans-serif; font-weight:700;
  text-transform:uppercase; letter-spacing:.01em; line-height:1; }
.eg .mono { font-family:'JetBrains Mono',ui-monospace,monospace; font-variant-numeric:tabular-nums; }
.eg .eyebrow { font-family:'Barlow Condensed',sans-serif; font-weight:600; text-transform:uppercase;
  letter-spacing:.12em; font-size:12px; color:var(--faint); }
.eg h1 { font-family:'Barlow Condensed',sans-serif; font-weight:700; text-transform:uppercase;
  font-size:30px; line-height:1.05; letter-spacing:.005em; margin:0; }
.eg h2 { font-size:15px; font-weight:600; margin:0; letter-spacing:-.01em; }
.eg .sub { color:var(--muted); font-size:13px; }

/* — bloque rojo: elemento firma — */
.eg .mark { background:var(--red); color:#fff; padding:0 .3em; display:inline-block; }

/* ── SIDEBAR ───────────────────────────────────────────────────────── */
.eg .sidebar { width:252px; flex:0 0 252px; background:var(--ink); color:#fff;
  display:flex; flex-direction:column; height:100%; z-index:60; }
.eg .brand { padding:20px 18px 16px; display:flex; align-items:center; gap:10px; }
.eg .logo { font-family:'Barlow Condensed',sans-serif; font-weight:700; font-size:21px;
  letter-spacing:.02em; text-transform:uppercase; display:flex; }
.eg .logo span:first-child { padding-right:5px; }
.eg .logo span:last-child { background:var(--red); padding:0 6px; }
.eg .brand small { display:block; font-size:10px; letter-spacing:.16em; color:rgba(255,255,255,.35);
  text-transform:uppercase; margin-top:4px; font-family:'Barlow Condensed',sans-serif; }
.eg .nav { flex:1; overflow-y:auto; padding:6px 10px 18px; }
.eg .nav::-webkit-scrollbar { width:6px; }
.eg .nav::-webkit-scrollbar-thumb { background:rgba(255,255,255,.12); border-radius:3px; }
.eg .nav-label { font-family:'Barlow Condensed',sans-serif; font-size:11px; letter-spacing:.16em;
  text-transform:uppercase; color:rgba(255,255,255,.32); padding:16px 10px 7px; font-weight:600; }
.eg .nav-item { display:flex; align-items:center; gap:11px; width:100%; padding:8px 10px;
  border:0; background:none; color:rgba(255,255,255,.62); border-radius:var(--r-sm);
  cursor:pointer; font-size:13.5px; font-weight:450; text-align:left; position:relative;
  transition:background .14s ease, color .14s ease; }
.eg .nav-item:hover { background:rgba(255,255,255,.06); color:#fff; }
.eg .nav-item.on { background:var(--ink-3); color:#fff; font-weight:550; }
.eg .nav-item.on::before { content:''; position:absolute; left:-10px; top:50%; transform:translateY(-50%);
  width:3px; height:18px; background:var(--red); border-radius:0 2px 2px 0; }
.eg .nav-item .count { margin-left:auto; font-size:11px; font-weight:600; padding:1px 6px;
  border-radius:99px; background:var(--red); color:#fff; font-family:'JetBrains Mono',monospace; }
.eg .nav-item .count.mute { background:rgba(255,255,255,.1); color:rgba(255,255,255,.6); }
.eg .side-foot { border-top:1px solid var(--ink-line); padding:12px 14px; display:flex;
  align-items:center; gap:10px; }
.eg .side-foot .who { flex:1; min-width:0; }
.eg .side-foot .who b { display:block; font-size:13px; font-weight:550; }
.eg .side-foot .who span { font-size:11px; color:rgba(255,255,255,.4); }
.eg .av { width:32px; height:32px; border-radius:50%; background:var(--ink-3); color:#fff;
  display:grid; place-items:center; font-size:11.5px; font-weight:600; flex:0 0 auto;
  border:1px solid rgba(255,255,255,.1); font-family:'JetBrains Mono',monospace; }
.eg .av.lg { width:72px; height:72px; font-size:22px; border-radius:14px; }
.eg .av.red { background:var(--red); border-color:transparent; }

/* ── Cabecera de la ficha del trabajador ──────────────────────────────────
   El nombre es el dato que se busca al abrir esta pantalla, así que manda en
   la jerarquía visual. La banda oscura es decorativa y NO contiene texto:
   solo el avatar la invade, mediante un margen negativo aplicado a un
   contenedor propio. Así el bloque del nombre no puede subir dentro de ella
   por mucho que crezca, que es lo que rompía el diseño antes. */
/* La banda va al fondo del apilado. Está posicionada para poder alojar el
   acento rojo, y eso la hacía pintarse ENCIMA del avatar, que es estático:
   le comía la mitad superior. El z-index explícito lo ordena. */
.eg .ficha-h__banda { height:64px; background:var(--ink); position:relative; z-index:0; }
.eg .ficha-h__acento { position:absolute; right:0; top:0; bottom:0; width:132px;
  background:linear-gradient(100deg, transparent, var(--red) 42%); opacity:.92; }

/* Contenedor flexible, no rejilla de tres columnas fijas.
   Con rejilla, la columna del nombre era minmax(0,1fr) y podía encogerse
   hasta cero: al juntarse un nombre largo con los cuatro botones, el nombre
   se partía letra a letra en una tira vertical. Aquí el bloque del nombre
   reclama 300 px y, cuando no caben junto a los botones, son los BOTONES los
   que bajan de línea. El nombre nunca cede espacio. */
.eg .ficha-h__cuerpo { padding:0 22px 20px; display:flex; flex-wrap:wrap;
  align-items:flex-start; gap:0 18px; }

/* Solo el avatar sube. El resto arranca bajo la banda, sobre blanco. */
/* El avatar sube sobre la banda: necesita estar posicionado para que el
   z-index cuente. */
.eg .ficha-h__av { flex:0 0 auto; margin-top:-30px; position:relative; z-index:1; }
.eg .ficha-h__av .av.lg { background:#fff; color:var(--ink);
  border:3px solid #fff; box-shadow:var(--sh-2); }

.eg .ficha-h__id { flex:1 1 300px; min-width:0; padding-top:14px; }

/* El nombre envuelve; nunca se recorta con puntos suspensivos. Es un dato
   legal y se lee entero, aunque ocupe dos líneas. */
/* break-word y no anywhere: solo parte una palabra si ella sola no cabe.
   Con anywhere el navegador troceaba el nombre en cuanto había presión de
   espacio, aunque hubiera un hueco natural donde envolver. */
.eg .ficha-h__nombre { font-size:30px; line-height:1.12; letter-spacing:-.02em;
  font-weight:640; color:var(--text); margin:0; overflow-wrap:break-word; }

.eg .ficha-h__insignias { display:flex; gap:7px; flex-wrap:wrap; margin-top:9px; }

.eg .ficha-h__meta { display:flex; align-items:center; gap:7px; flex-wrap:wrap;
  margin-top:9px; font-size:12.5px; color:var(--muted); }
/* Separadores como elementos, no como texto: al envolver no queda un punto
   medio huérfano al principio de la línea. */
.eg .ficha-h__meta i { width:3px; height:3px; border-radius:50%;
  background:var(--faint); display:inline-block; }

/* '0 1 auto' y no '0 0 auto': al caer a su propia fila en pantalla estrecha,
   la fila de botones debe poder encogerse hasta el ancho disponible para que
   su flex-wrap interno los reparta en varias líneas. Sin capacidad de
   encoger, conservaba su ancho natural y se salía de la tarjeta. */
.eg .ficha-h__acciones { flex:0 1 auto; min-width:0; display:flex; gap:8px;
  margin-left:auto; padding-top:14px; flex-wrap:wrap; justify-content:flex-end; }

@media (max-width:860px) {
  /* Los botones ya bajan solos por el flex-wrap; aquí solo se ajusta el
     tamaño del nombre y se alinean las acciones a la izquierda al quedar en
     su propia fila. */
  .eg .ficha-h__nombre { font-size:23px; }
  .eg .ficha-h__acciones { margin-left:0; justify-content:flex-start; padding-top:16px; }
}

.eg .av.light { background:var(--av-light-bg); color:var(--text); border-color:var(--line); }

/* ── MAIN ──────────────────────────────────────────────────────────── */
.eg .main { flex:1; min-width:0; display:flex; flex-direction:column; height:100%; }
.eg .topbar { height:60px; flex:0 0 60px; background:var(--paper); border-bottom:1px solid var(--line);
  display:flex; align-items:center; gap:12px; padding:0 22px; }
.eg .searchbtn { flex:1; max-width:460px; display:flex; align-items:center; gap:9px; height:36px;
  padding:0 12px; border:1px solid var(--line); border-radius:var(--r-sm); background:var(--canvas);
  color:var(--faint); cursor:pointer; transition:border-color .15s, background .15s; }
.eg .searchbtn:hover { background:var(--paper); border-color:var(--line-strong); }
.eg .searchbtn kbd { margin-left:auto; font-family:'JetBrains Mono',monospace; font-size:10.5px;
  border:1px solid var(--line); border-radius:5px; padding:2px 5px; background:var(--paper); color:var(--faint); }
.eg .content { flex:1; overflow-y:auto; padding:26px 26px 60px; }
.eg .content-in { max-width:1240px; margin:0 auto; animation:rise .32s cubic-bezier(.2,.7,.3,1); }
@keyframes rise { from { opacity:0; transform:translateY(6px); } to { opacity:1; transform:none; } }
.eg .pagehead { display:flex; align-items:flex-end; gap:16px; margin-bottom:20px; flex-wrap:wrap; }
.eg .pagehead .grow { flex:1; min-width:220px; }

/* ── PRIMITIVAS ────────────────────────────────────────────────────── */
.eg .card { background:var(--paper); border:1px solid var(--line); border-radius:var(--r-lg);
  box-shadow:var(--sh-1); }
.eg .card-h { display:flex; align-items:center; gap:10px; padding:15px 18px; border-bottom:1px solid var(--line-2); }
.eg .card-h .grow { flex:1; min-width:0; }
.eg .card-b { padding:18px; }
.eg .grid { display:grid; gap:14px; }

.eg .btn { display:inline-flex; align-items:center; justify-content:center; gap:7px; height:36px;
  padding:0 14px; border-radius:var(--r-sm); border:1px solid var(--line); background:var(--paper);
  color:var(--text); font-size:13.5px; font-weight:550; cursor:pointer; white-space:nowrap;
  transition:background .14s, border-color .14s, transform .1s, box-shadow .14s; }
.eg .btn:hover { background:var(--surface-hover); border-color:var(--line-strong); }
.eg .btn:active { transform:translateY(1px); }
.eg .btn--red { background:var(--red); border-color:var(--red); color:#fff; box-shadow:0 1px 2px rgba(176,21,28,.3); }
.eg .btn--red:hover { background:var(--red-700); border-color:var(--red-700); }
.eg .btn--ink { background:var(--ink); border-color:var(--ink); color:#fff; }
.eg .btn--ink:hover { background:var(--ink-3); border-color:var(--ink-3); }
.eg .btn--sm { height:30px; padding:0 10px; font-size:12.5px; }
.eg .btn--icon { width:34px; padding:0; }
.eg .btn--quiet { border-color:transparent; background:transparent; color:var(--muted); }
.eg .btn--quiet:hover { background:var(--canvas); color:var(--text); }

.eg .badge { display:inline-flex; align-items:center; gap:5px; height:22px; padding:0 8px;
  border-radius:6px; font-size:11.5px; font-weight:600; letter-spacing:.01em; white-space:nowrap; }
.eg .b-vencido { background:var(--red); color:#fff; }
.eg .b-hoy { background:var(--ink); color:#fff; }
.eg .b-pronto { background:var(--red-tint); color:var(--red-text); box-shadow:inset 0 0 0 1px var(--red-line); }
.eg .b-ok { background:var(--ok-bg); color:var(--ok-fg); }
.eg .b-activo { background:var(--activo-bg); color:var(--activo-fg); box-shadow:inset 0 0 0 1px var(--activo-line); }
.eg .b-perm { background:var(--paper); color:var(--faint); box-shadow:inset 0 0 0 1px var(--line); }
.eg .dot { width:6px; height:6px; border-radius:50%; background:currentColor; }

.eg .chip { height:30px; padding:0 11px; border-radius:99px; border:1px solid var(--line);
  background:var(--paper); font-size:12.5px; font-weight:500; color:var(--muted); cursor:pointer;
  display:inline-flex; align-items:center; gap:6px; transition:all .14s; }
.eg .chip:hover { border-color:var(--line-strong); color:var(--text); }
.eg .chip.on { background:var(--ink); border-color:var(--ink); color:#fff; }
.eg .chip.on.red { background:var(--red); border-color:var(--red); }

.eg .input { height:36px; width:100%; padding:0 12px; border:1px solid var(--line);
  border-radius:var(--r-sm); background:var(--paper); color:var(--text); transition:border-color .15s, box-shadow .15s; }
.eg .input:focus { outline:none; border-color:var(--ink); box-shadow:0 0 0 3px rgba(11,11,12,.06); }
.eg .field label { display:block; font-size:11.5px; font-weight:600; color:var(--muted);
  text-transform:uppercase; letter-spacing:.06em; margin-bottom:6px; }

/* ── TABLA ─────────────────────────────────────────────────────────── */
.eg .tbl { width:100%; border-collapse:separate; border-spacing:0; }
.eg .tbl th { text-align:left; font-size:11px; font-weight:600; color:var(--faint);
  text-transform:uppercase; letter-spacing:.08em; padding:10px 14px; background:var(--surface-hover);
  border-bottom:1px solid var(--line); white-space:nowrap; position:sticky; top:0; z-index:2; }
.eg .tbl td { padding:12px 14px; border-bottom:1px solid var(--line-2); vertical-align:middle; }
.eg .tbl tbody tr { cursor:pointer; transition:background .12s; }
.eg .tbl tbody tr:hover { background:var(--surface-hover); }
.eg .tbl tbody tr:hover .rowgo { opacity:1; }
.eg .rowgo { opacity:0; transition:opacity .14s; color:var(--faint); }
.eg .tbl .who { display:flex; align-items:center; gap:10px; }
.eg .tbl .who b { font-weight:550; display:block; }
.eg .tbl .who span { font-size:11.5px; color:var(--faint); }
.eg .tblwrap { max-height:none; overflow:auto; border-radius:0 0 var(--r-lg) var(--r-lg); }

/* ── KPI ───────────────────────────────────────────────────────────── */
.eg .kpi { background:var(--paper); border:1px solid var(--line); border-radius:var(--r-lg);
  padding:16px 18px; position:relative; overflow:hidden; transition:box-shadow .18s, transform .18s; }
.eg .kpi:hover { box-shadow:var(--sh-2); transform:translateY(-1px); }
.eg .kpi .n { font-family:'Barlow Condensed',sans-serif; font-weight:700; font-size:40px;
  line-height:.95; letter-spacing:-.01em; margin:10px 0 2px; }
.eg .kpi .l { font-size:12px; color:var(--muted); font-weight:500; }
.eg .ic { width:30px; height:30px; border-radius:8px; display:grid; place-items:center;
  background:var(--canvas); color:var(--muted); }
.eg .kpi.hot { background:var(--ink); border-color:var(--ink); color:#fff; }
.eg .kpi.hot .l { color:rgba(255,255,255,.55); }
.eg .kpi.hot .n { color:#fff; }
.eg .kpi.hot .ic { background:var(--red); color:#fff; }
.eg .kpi .trend { font-size:11.5px; color:var(--faint); display:flex; align-items:center; gap:4px; }

/* ── DRAWER / MODAL ────────────────────────────────────────────────── */
.eg .scrim { position:fixed; inset:0; background:rgba(11,11,12,.42); z-index:90;
  animation:fade .18s ease; backdrop-filter:blur(2px); }
@keyframes fade { from { opacity:0 } to { opacity:1 } }
.eg .drawer { position:fixed; top:0; right:0; bottom:0; width:min(560px,100%); background:var(--paper);
  z-index:95; box-shadow:var(--sh-3); display:flex; flex-direction:column;
  animation:slide .28s cubic-bezier(.2,.7,.3,1); }
@keyframes slide { from { transform:translateX(28px); opacity:.4 } to { transform:none; opacity:1 } }
.eg .drawer-h { padding:18px 20px; border-bottom:1px solid var(--line); display:flex; gap:12px; align-items:flex-start; }
.eg .drawer-b { flex:1; overflow-y:auto; padding:20px; }
.eg .drawer-f { border-top:1px solid var(--line); padding:14px 20px; display:flex; gap:10px; justify-content:flex-end; }

/* ── BUSCADOR GLOBAL ───────────────────────────────────────────────── */
.eg .cmd { position:fixed; inset:0; z-index:100; display:flex; justify-content:center;
  padding-top:12vh; background:rgba(11,11,12,.42); backdrop-filter:blur(3px); animation:fade .16s; }
.eg .cmd-panel { width:min(620px,92vw); max-height:70vh; background:var(--paper); border-radius:var(--r-lg);
  box-shadow:var(--sh-3); display:flex; flex-direction:column; overflow:hidden;
  animation:pop .2s cubic-bezier(.2,.7,.3,1); }
@keyframes pop { from { transform:scale(.98) translateY(-6px); opacity:0 } to { transform:none; opacity:1 } }
.eg .cmd-in { display:flex; align-items:center; gap:11px; padding:15px 18px; border-bottom:1px solid var(--line); }
.eg .cmd-in input { flex:1; border:0; outline:none; font-size:15.5px; background:transparent; }
.eg .cmd-list { overflow-y:auto; padding:6px; }
.eg .cmd-sec { font-size:10.5px; font-weight:600; letter-spacing:.12em; text-transform:uppercase;
  color:var(--faint); padding:10px 12px 5px; font-family:'Barlow Condensed',sans-serif; }
.eg .cmd-item { display:flex; align-items:center; gap:11px; padding:9px 12px; border-radius:var(--r-sm);
  cursor:pointer; }
.eg .cmd-item.on { background:var(--canvas); }
.eg .cmd-item.on .go { opacity:1; }
.eg .cmd-item b { font-weight:550; font-size:13.5px; }
.eg .cmd-item span { font-size:11.5px; color:var(--faint); }
.eg .cmd-foot { border-top:1px solid var(--line); padding:9px 14px; display:flex; gap:16px;
  font-size:11px; color:var(--faint); }

/* ── VARIOS ────────────────────────────────────────────────────────── */
.eg .drop { border:1.5px dashed var(--line); border-radius:var(--r); padding:26px; text-align:center;
  background:var(--surface-hover); transition:all .18s; cursor:pointer; }
.eg .drop:hover, .eg .drop.over { border-color:var(--red); background:var(--red-tint); }
.eg .tabs { display:flex; gap:2px; border-bottom:1px solid var(--line); margin-bottom:18px; }
.eg .tab { padding:9px 14px; border:0; background:none; cursor:pointer; font-size:13.5px; font-weight:500;
  color:var(--muted); border-bottom:2px solid transparent; margin-bottom:-1px; transition:all .14s; }
.eg .tab:hover { color:var(--text); }
.eg .tab.on { color:var(--text); font-weight:600; border-bottom-color:var(--red); }
.eg .bar { height:7px; border-radius:99px; background:var(--line-2); overflow:hidden; }
.eg .bar i { display:block; height:100%; border-radius:99px; background:var(--ink); transition:width .5s cubic-bezier(.2,.7,.3,1); }
.eg .bar i.red { background:var(--red); }
.eg .tl { position:relative; padding-left:22px; }
.eg .tl::before { content:''; position:absolute; left:5px; top:6px; bottom:6px; width:1px; background:var(--line); }
.eg .tl-i { position:relative; padding:0 0 18px; }
.eg .tl-i::before { content:''; position:absolute; left:-21px; top:5px; width:9px; height:9px;
  border-radius:50%; background:var(--paper); box-shadow:0 0 0 2px var(--line); }
.eg .tl-i.red::before { background:var(--red); box-shadow:0 0 0 3px var(--red-tint); }
.eg .empty { text-align:center; padding:44px 20px; color:var(--muted); }
.eg .empty .ic { width:44px; height:44px; border-radius:12px; background:var(--canvas); display:grid;
  place-items:center; margin:0 auto 12px; color:var(--faint); }
.eg .toast { position:fixed; bottom:22px; left:50%; transform:translateX(-50%); z-index:120;
  background:var(--ink); color:#fff; padding:11px 16px; border-radius:var(--r); font-size:13.5px;
  display:flex; align-items:center; gap:9px; box-shadow:var(--sh-3); animation:rise .24s; }
.eg .sw { display:inline-flex; width:36px; height:20px; border-radius:99px; background:var(--line);
  border:0; padding:2px; cursor:pointer; transition:background .16s; }
.eg .sw i { width:16px; height:16px; border-radius:50%; background:#fff; box-shadow:var(--sh-1);
  transition:transform .16s cubic-bezier(.2,.7,.3,1); }
.eg .sw.on { background:var(--red); }
.eg .sw.on i { transform:translateX(16px); }
.eg .mtx td, .eg .mtx th { text-align:center; }
.eg .mtx td:first-child, .eg .mtx th:first-child { text-align:left; }
.eg .burger { display:none; }

@media (max-width:1000px) {
  .eg .sidebar { position:fixed; left:0; top:0; bottom:0; transform:translateX(-100%);
    transition:transform .24s cubic-bezier(.2,.7,.3,1); box-shadow:var(--sh-3); }
  .eg .sidebar.open { transform:none; }
  .eg .burger { display:inline-flex; }
  .eg .content { padding:18px 16px 60px; }
  .eg h1 { font-size:24px; }
}
@media (prefers-reduced-motion:reduce) {
  .eg *, .eg *::before, .eg *::after { animation-duration:.001ms !important; transition-duration:.001ms !important; }
}
`;

/* ═══════════════════════════════════════════════════════════════════════
   DOMINIO — catálogos y datos de demostración
   ═══════════════════════════════════════════════════════════════════════ */

const HOY = new Date();
const iso = (d) => d.toISOString().slice(0, 10);
const offset = (n) => { const d = new Date(HOY); d.setDate(d.getDate() + n); return iso(d); };
const fmt = (s) => s ? new Date(s + "T00:00:00").toLocaleDateString("es-CL", { day: "2-digit", month: "short", year: "numeric" }) : "—";
const dias = (s) => Math.round((new Date(s + "T00:00:00") - new Date(iso(HOY) + "T00:00:00")) / 864e5);

/* Los catálogos, trabajadores y documentos ya no viven aquí: los carga
   datos.js desde la API y se llenan en sitio antes del primer render. */

const estadoDoc = (d) => {
  if (!d.vencimiento) return "permanente";
  const n = dias(d.vencimiento);
  if (n < 0) return "vencido";
  if (n === 0) return "hoy";
  if (n <= 7) return "critico";
  if (n <= 30) return "pronto";
  return "vigente";
};
/** Los estados que devuelve la API vienen calculados por la vista SQL; la
 *  pantalla solo los traduce, nunca los recalcula. */
const ETIQUETA_ESTADO_API = {
  PERMANENTE: "Sin vencimiento", VIGENTE: "Vigente", POR_VENCER: "Por vencer",
  CRITICO: "Crítico", VENCE_HOY: "Vence hoy", VENCIDO: "Vencido",
};

const ESTADO_META = {
  vencido: { label: "Vencido", cls: "b-vencido" },
  hoy: { label: "Vence hoy", cls: "b-hoy" },
  critico: { label: "Crítico", cls: "b-pronto" },
  pronto: { label: "Por vencer", cls: "b-pronto" },
  vigente: { label: "Vigente", cls: "b-ok" },
  permanente: { label: "Sin vencimiento", cls: "b-perm" },
};

/* Los roles, el catálogo de permisos y la matriz ya no se declaran aquí: los
   trae `/v1/roles`, que lee las mismas filas de `rol_permisos` que consulta el
   login para armar el token. Tenerlos escritos a mano en el frontend
   significaba que la pantalla podía mostrar una matriz que el servidor no
   estaba aplicando. */

const trabajador = (id) => TRABAJADORES.find((t) => t.id === id);
// Un trabajador puede no tener cargo o instalación asignada todavía; la
// pantalla no debe caerse por eso.
const cargoDe = (t) =>
  CARGOS.find((c) => c.id === t.cargoId) ??
  { nombre: t.cargoNombre ?? "Sin cargo", familia: "—", os10: false };
const instDe = (t) =>
  INSTALACIONES.find((i) => i.id === t.instalacionId) ??
  { nombre: t.instalacionNombre ?? "Sin instalación", cliente: "—", comuna: "", direccion: "", turnos: "—" };
const norm = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

function Estado({ doc, dense }) {
  const e = estadoDoc(doc);
  const m = ESTADO_META[e];
  const n = doc.vencimiento ? dias(doc.vencimiento) : null;
  let txt = m.label;
  if (!dense) {
    if (e === "vencido") txt = `Vencido hace ${Math.abs(n)} d`;
    else if (e === "critico" || e === "pronto") txt = `${n} d restantes`;
  }
  return (
    <span className={`badge ${m.cls}`}>
      {e === "vencido" || e === "hoy" ? <AlertTriangle size={12} /> : null}
      {txt}
    </span>
  );
}

function PageHead({ eyebrow, title, sub, children }) {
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

function Kpi({ icon: Icon, n, l, hot, foot, onClick }) {
  return (
    <div className={`kpi ${hot ? "hot" : ""}`} {...(onClick ? clicable(onClick) : {})}
      style={onClick ? { cursor: "pointer" } : undefined}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div className="ic"><Icon size={15} /></div>
        {onClick && <ChevronRight size={14} style={{ color: hot ? "rgba(255,255,255,.5)" : "var(--faint)" }} />}
      </div>
      <div className="n mono">{n}</div>
      <div className="l">{l}</div>
      {foot && <div className="trend" style={{ marginTop: 9 }}>{foot}</div>}
    </div>
  );
}

function Empty({ icon: Icon, title, hint, action }) {
  return (
    <div className="empty">
      <div className="ic"><Icon size={20} /></div>
      <div style={{ fontWeight: 600, color: "var(--text)", marginBottom: 4 }}>{title}</div>
      <div style={{ fontSize: 13 }}>{hint}</div>
      {action && <div style={{ marginTop: 14 }}>{action}</div>}
    </div>
  );
}

function Campo({ label, children, icon: Icon }) {
  return (
    <div>
      <div className="eyebrow" style={{ fontSize: 10.5, marginBottom: 5 }}>{label}</div>
      <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13.5, fontWeight: 450 }}>
        {Icon && <Icon size={14} style={{ color: "var(--faint)", flex: "0 0 auto" }} />}
        <span>{children || "—"}</span>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   PANEL PRINCIPAL
   ═══════════════════════════════════════════════════════════════════════ */

function AlmacenamientoConfig({ aviso }) {
  const [a, setA] = useState(null);
  const [limite, setLimite] = useState("");
  const [umbral, setUmbral] = useState(80);
  const [guardando, setGuardando] = useState(false);
  const aplicar = (r) => { setA(r); setLimite(r.limiteGb); setUmbral(r.alertaPct); };
  useEffect(() => { api.almacenamiento().then(aplicar).catch((e) => aviso(e.detail ?? e.message)); }, []);
  if (!a) return <div className="card"><div className="card-b sub">Calculando…</div></div>;
  const guardar = async () => {
    setGuardando(true);
    try {
      aplicar(await api.fijarAlmacenamiento({ limiteGb: Number(limite), alertaPct: Number(umbral) }));
      aviso("Límite de almacenamiento guardado");
    } catch (e) { aviso(e.detail ?? e.message); }
    setGuardando(false);
  };
  const fila = (l, v) => <div style={{ display: "flex", justifyContent: "space-between", padding: "6px 0" }}><span className="sub">{l}</span><span className="mono">{v}</span></div>;
  return (
    <div className="card">
      <div className="card-h"><div className="grow"><h2>Almacenamiento del equipo central</h2>
        <div className="sub">Se mide lo que ocupa la plataforma (archivos y base de datos) contra el límite fijado.</div></div>
        <span className={`badge ${a.enAlerta ? "b-vencido" : "b-ok"}`}>{a.porcentaje.toFixed(1)}%{a.enAlerta ? " · sobre el umbral" : ""}</span></div>
      <div className="card-b">
        <div style={{ height: 10, borderRadius: 6, background: "var(--canvas)", overflow: "hidden", marginBottom: 12 }}>
          <div style={{ width: `${Math.min(100, a.porcentaje)}%`, height: "100%", background: a.enAlerta ? "var(--red)" : "var(--ink)" }} />
        </div>
        {fila("Límite", `${a.limiteGb} GB`)}
        {fila("Archivos de la plataforma", pesoLegible(a.plataforma.archivosBytes))}
        {fila("Base de datos", pesoLegible(a.plataforma.baseBytes))}
        {fila("Total plataforma", pesoLegible(a.plataforma.totalBytes))}
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end", marginTop: 14 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Límite (GB)
            <input className="input" type="number" min="1" value={limite} onChange={(e) => setLimite(e.target.value)} style={{ width: 200 }} /></label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>Alertar desde (%)
            <input className="input" type="number" min="1" max="100" value={umbral} onChange={(e) => setUmbral(e.target.value)} style={{ width: 120 }} /></label>
          <button className="btn btn--red btn--sm" disabled={guardando} onClick={guardar}>Guardar</button>
        </div>
      </div>
    </div>
  );
}

function Panel({ ir, verDoc, verFicha, aviso, nuevoTrabajador }) {
  const [alm, setAlm] = useState(null);
  useEffect(() => { if (puede("adm.config")) api.almacenamiento().then(setAlm).catch(() => {}); }, []);
  const stats = useMemo(() => {
    const g = { vencido: 0, hoy: 0, critico: 0, pronto: 0, vigente: 0, permanente: 0 };
    DOCUMENTOS.forEach((d) => { g[estadoDoc(d)]++; });
    return g;
  }, []);
  const activos = TRABAJADORES.filter((t) => t.estado !== "Finiquitado");
  const urgentes = useMemo(() =>
    DOCUMENTOS.filter((d) => ["vencido", "hoy", "critico"].includes(estadoDoc(d)))
      .sort((a, b) => dias(a.vencimiento) - dias(b.vencimiento)), []);

  // La curva de vencimientos y el cumplimiento por instalación los calcula
  // PostgreSQL sobre v_documento_estado. Contar 35.000 documentos en el
  // navegador funciona con datos de prueba y se cae con los de un cliente.
  const tramos = PANEL.tramos?.length
    ? PANEL.tramos
    : Array.from({ length: 8 }, (_, i) => ({ desde: i * 15, hasta: i * 15 + 14, n: 0 }));

  const cumplimiento = useMemo(
    () => [...(PANEL.cumplimiento ?? [])].sort((a, b) => a.pct - b.pct),
    [],
  );

  return (
    <>
      <PageHead
        eyebrow={`Panel de control · ${HOY.toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long" })}`}
        title={<>Estado de la <span className="mark">operación</span></>}
        sub="Cumplimiento documental de toda la dotación, actualizado al minuto.">
        <button className="btn"
          onClick={() => exportarCsv("/v1/documentos/exportar", {}, "control-documental").catch((e) => aviso(e.message))}>
          <Download size={15} /> Exportar reporte
        </button>
        {puede("personal.crear") && (
          <button className="btn btn--red" onClick={nuevoTrabajador}><Plus size={15} /> Nuevo trabajador</button>
        )}
      </PageHead>

      {/* 3 columnas (6 tarjetas = 3×2, sin una huérfana en segunda fila); baja a 2 y 1 en pantallas chicas. */}
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(max(168px,calc((100% - 28px) / 3)),1fr))", marginBottom: 14 }}>
        <Kpi icon={AlertTriangle} n={stats.vencido} l="Documentos vencidos" hot
          onClick={() => ir("control", { estado: "vencido" })}
          foot={<span style={{ color: "rgba(255,255,255,.6)" }}>Requieren acción inmediata</span>} />
        <Kpi icon={FileClock} n={stats.hoy + stats.critico} l="Vencen esta semana"
          onClick={() => ir("control", { estado: "semana" })} foot={<><CircleDot size={11} /> {stats.hoy} vencen hoy</>} />
        <Kpi icon={Clock} n={stats.pronto} l="Por vencer en 30 días"
          onClick={() => ir("control", { estado: "pronto" })} foot={<>Alertas ya programadas</>} />
        <Kpi icon={Users} n={activos.length} l="Trabajadores activos"
          onClick={() => ir("personal")} foot={<>{TRABAJADORES.length - activos.length} desvinculado(s)</>} />
        <Kpi icon={Building2} n={INSTALACIONES.length} l="Instalaciones"
          onClick={() => ir("instalaciones")} foot={<>{INSTALACIONES.filter((i) => i.turnos === "24/7").length} operan 24/7</>} />
        <Kpi icon={FileCheck2} n={DOCUMENTOS.length} l="Documentos en archivo"
          onClick={() => ir("control")} foot={<>{stats.vigente + stats.permanente} sin observaciones</>} />
        {alm && <Kpi icon={HardDrive} n={`${Math.round(alm.porcentaje)}%`} l="Almacenamiento" hot={alm.enAlerta}
          onClick={() => ir("config")} foot={<>{pesoLegible(alm.usadoBytes)} de {pesoLegible(alm.limiteBytes)}{alm.enAlerta ? " · sobre el umbral" : ""}</>} />}
      </div>

      <div className="grid" style={{ gridTemplateColumns: "minmax(0,1.35fr) minmax(0,1fr)", alignItems: "start" }}>
        <div className="grid">
          {/* Vencimientos por tramo, en tarjetas */}
          <div className="card">
            <div className="card-h">
              <div className="grow">
                <h2>Vencimientos de los próximos 120 días</h2>
                <div className="sub">Agrupados en tramos de 15 días para planificar renovaciones</div>
              </div>
            </div>
            <div className="card-b">
              <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(96px,1fr))", gap: 10 }}>
                {tramos.map((t, i) => (
                  <div key={i} className="kpi" style={{ padding: "12px 14px" }}>
                    <div className="n mono" style={{ fontSize: 26, color: i === 0 ? "var(--red)" : "var(--text)" }}>{t.n}</div>
                    <div className="l">{t.desde}–{t.hasta} d</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Cumplimiento por instalación */}
          <div className="card">
            <div className="card-h">
              <div className="grow">
                <h2>Cumplimiento por instalación</h2>
                <div className="sub">Porcentaje de documentos al día sobre el total de la dotación</div>
              </div>
              <button className="btn btn--sm btn--quiet" onClick={() => ir("instalaciones")}>Ver todas <ChevronRight size={14} /></button>
            </div>
            <div className="card-b" style={{ display: "grid", gap: 15 }}>
              {cumplimiento.map((i) => (
                <div key={i.id}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 7 }}>
                    <b style={{ fontWeight: 550, fontSize: 13.5 }}>{i.nombre}</b>
                    <span style={{ fontSize: 12, color: "var(--faint)" }}>{i.dotacion} personas · {i.docs} documentos</span>
                    {/* 0 documentos no es "100% al día": sería tranquilidad falsa. */}
                    {i.docs === 0
                      ? <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--faint)" }}>Sin documentos</span>
                      : <span className="mono" style={{ marginLeft: "auto", fontSize: 13, fontWeight: 600, color: i.pct < 85 ? "var(--red)" : "var(--text)" }}>{i.pct}%</span>}
                  </div>
                  <div className="bar"><i className={i.pct < 85 ? "red" : ""} style={{ width: `${i.docs === 0 ? 0 : i.pct}%` }} /></div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="grid">
          {/* Cola de acción */}
          <div className="card">
            <div className="card-h">
              <div className="grow">
                <h2>Cola de acción</h2>
                <div className="sub">Lo que hay que resolver hoy</div>
              </div>
              <span className="badge b-vencido mono">{urgentes.length}</span>
            </div>
            <div style={{ maxHeight: 340, overflowY: "auto" }}>
              {urgentes.slice(0, 9).map((d) => {
                const t = trabajador(d.trabajadorId);
                return (
                  <div key={d.id} onClick={() => verDoc(d)}
                    style={{ display: "flex", gap: 11, padding: "12px 18px", borderBottom: "1px solid var(--line-2)", cursor: "pointer", alignItems: "center" }}>
                    <div className="av light">{t.iniciales}</div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 550, fontSize: 13.3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {TIPO[d.tipoId].nombre}
                      </div>
                      <div style={{ fontSize: 11.5, color: "var(--faint)" }}>{t.nombres} {t.apellidos} · {instDe(t).nombre}</div>
                    </div>
                    <Estado doc={d} dense />
                  </div>
                );
              })}
            </div>
            <div style={{ padding: 12 }}>
              <button className="btn" style={{ width: "100%" }} onClick={() => ir("alertas")}>Ir a alertas <ArrowUpRight size={14} /></button>
            </div>
          </div>

          {/* Últimos ingresos */}
          <div className="card">
            <div className="card-h"><div className="grow"><h2>Últimas incorporaciones</h2></div></div>
            <div className="card-b" style={{ display: "grid", gap: 12 }}>
              {[...TRABAJADORES].sort((a, b) => b.ingreso.localeCompare(a.ingreso)).slice(0, 4).map((t) => (
                <div key={t.id} onClick={() => verFicha(t.id)} style={{ display: "flex", gap: 10, alignItems: "center", cursor: "pointer" }}>
                  <div className="av light">{t.iniciales}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 550, fontSize: 13.3 }}>{t.nombres} {t.apellidos}</div>
                    <div style={{ fontSize: 11.5, color: "var(--faint)" }}>{cargoDe(t).nombre}</div>
                  </div>
                  <span className="mono" style={{ fontSize: 11.5, color: "var(--faint)" }}>{fmt(t.ingreso)}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Actividad */}
          <div className="card">
            <div className="card-h">
              <div className="grow"><h2>Actividad reciente</h2></div>
              <button className="btn btn--sm btn--quiet" onClick={() => ir("bitacora")}>Bitácora</button>
            </div>
            <div className="card-b">
              <div className="tl">
                {BITACORA.length === 0 && <div className="sub" style={{ fontSize: 12.5 }}>Sin actividad todavía.</div>}
                {BITACORA.slice(0, 5).map((b) => (
                  <div key={b.id} className={`tl-i ${b.rojo ? "red" : ""}`}>
                    <div style={{ fontSize: 13, lineHeight: 1.45 }}>{b.frase}</div>
                    <div className="mono" style={{ fontSize: 11, color: "var(--faint)", marginTop: 2 }}>{b.dia} {b.hora}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   DOCUMENTOS — vista genérica reutilizada por 6 módulos
   ═══════════════════════════════════════════════════════════════════════ */

/** Traduce los filtros de la pantalla al vocabulario de la API. */
const ESTADO_API = {
  vencido: "VENCIDO", hoy: "VENCE_HOY", critico: "CRITICO",
  pronto: "POR_VENCER", vigente: "VIGENTE",
};
const filtrosApi = ({ est, inst, q, tipos }) => ({
  ...(ESTADO_API[est] ? { estado: ESTADO_API[est] } : {}),
  ...(inst && inst !== "todas" ? { instalacionId: inst } : {}),
  ...(q ? { q } : {}),
  // La API filtra por un tipo a la vez. Las vistas de un solo tipo
  // (Contratos, Anexos, Finiquitos, Liquidaciones) lo aprovechan; la de
  // Certificados agrupa seis, así que exporta el archivo completo y el
  // usuario filtra en Excel. Mejor eso que un informe silenciosamente
  // recortado al primero de los seis.
  ...(tipos?.length === 1 && CLAVE_TIPO[tipos[0]] ? { tipoDocumentoId: CLAVE_TIPO[tipos[0]] } : {}),
});

const FILTROS_ESTADO = [
  { id: "todos", label: "Todos" },
  { id: "vencido", label: "Vencidos", red: true },
  { id: "hoy", label: "Vencen hoy", red: true },
  { id: "critico", label: "7 días" },
  { id: "pronto", label: "30 días" },
  { id: "vigente", label: "Vigentes" },
];
/** Los cuadros de alerta del panel y el badge del topbar agrupan más de un
 *  estado (p.ej. "vencidos" = vencido+hoy). No son chips propios —para no
 *  tocar los filtros que ya se usan todos los días— pero sí necesitan un
 *  `estadoInicial` válido al llegar desde el enlace: se resuelven aquí. */
const FILTROS_COMPUESTOS = { vencido_hoy: ["vencido", "hoy"], semana: ["hoy", "critico"] };
const cumpleFiltroEstado = (d, id) => {
  if (id === "todos") return true;
  const compuesto = FILTROS_COMPUESTOS[id];
  return compuesto ? compuesto.includes(estadoDoc(d)) : estadoDoc(d) === id;
};

function Documentos({ eyebrow, titulo, sub, tipos, verDoc, verFicha, aviso, estadoInicial = "todos" }) {
  const [q, setQ] = useState("");
  const [est, setEst] = useState(estadoInicial);
  const [inst, setInst] = useState("todas");
  const [orden, setOrden] = useState("vencimiento");
  const [soloFav, setSoloFav] = useState(false);

  // FALLO ORIGINAL: se comparaba `tipos` (claves como "contrato") contra
  // `d.tipoId`, que desde que existe la API es un UUID. Ninguna fila casaba y
  // seis módulos salían vacíos. Ahora se compara contra la clave del tipo.
  const base = useMemo(
    () => (tipos ? DOCUMENTOS.filter((d) => tipos.includes(d.clave)) : DOCUMENTOS),
    [tipos],
  );

  const lista = useMemo(() => {
    let r = base.filter((d) => {
      const t = trabajador(d.trabajadorId);
      if (!cumpleFiltroEstado(d, est)) return false;
      // Los identificadores son uuid: `Number(inst)` daba NaN y el filtro
      // por instalación no descartaba nunca nada.
      if (inst !== "todas" && t.instalacionId !== inst) return false;
      if (soloFav && !d.favorito) return false;
      if (q) {
        const hay = norm(`${d.nombre} ${TIPO[d.tipoId].nombre} ${t.nombres} ${t.apellidos} ${t.rut} ${d.responsable}`);
        if (!hay.includes(norm(q))) return false;
      }
      return true;
    });
    r.sort((a, b) => {
      if (orden === "vencimiento") {
        if (!a.vencimiento) return 1;
        if (!b.vencimiento) return -1;
        return a.vencimiento.localeCompare(b.vencimiento);
      }
      if (orden === "trabajador") return trabajador(a.trabajadorId).apellidos.localeCompare(trabajador(b.trabajadorId).apellidos);
      return b.emision.localeCompare(a.emision);
    });
    return r;
  }, [base, q, est, inst, soloFav, orden]);

  return (
    <>
      <PageHead eyebrow={eyebrow} title={titulo} sub={sub}>
        <button className="btn"
          onClick={() => exportarCsv("/v1/documentos/exportar", filtrosApi({ est, inst, q, tipos }), "control-documental")
            .catch((e) => aviso(e.message))}>
          <Download size={15} /> Exportar informe
        </button>
      </PageHead>

      {DOCUMENTOS.truncado && (
        <div className="card" style={{ marginBottom: 12, borderColor: "var(--red-line)" }}>
          <div className="card-b" style={{ display: "flex", gap: 9, alignItems: "flex-start", fontSize: 13 }}>
            <AlertTriangle size={16} style={{ color: "var(--red)", flex: "0 0 auto", marginTop: 1 }} />
            <span>
              Se alcanzó el tope de {TOPE_DOCUMENTOS.toLocaleString("es-CL")} documentos por carga: esta pantalla
              muestra solo una parte del archivo. Los informes en CSV y ZIP sí incluyen todo.
            </span>
          </div>
        </div>
      )}


      <div className="card">
        <div className="card-h" style={{ flexWrap: "wrap", gap: 8 }}>
          <div style={{ position: "relative", flex: "1 1 240px", minWidth: 200 }}>
            <Search size={15} style={{ position: "absolute", left: 11, top: 10.5, color: "var(--faint)" }} />
            <input className="input" style={{ paddingLeft: 34 }} placeholder="Buscar por documento, trabajador o RUT…"
              value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="input" style={{ width: "auto" }} value={inst} onChange={(e) => setInst(e.target.value)}>
            <option value="todas">Todas las instalaciones</option>
            {INSTALACIONES.map((i) => <option key={i.id} value={i.id}>{i.nombre}</option>)}
          </select>
          <select className="input" style={{ width: "auto" }} value={orden} onChange={(e) => setOrden(e.target.value)}>
            <option value="vencimiento">Ordenar por vencimiento</option>
            <option value="trabajador">Ordenar por trabajador</option>
            <option value="emision">Ordenar por emisión</option>
          </select>
          <button className={`chip ${soloFav ? "on red" : ""}`} onClick={() => setSoloFav(!soloFav)}>
            <Star size={13} fill={soloFav ? "currentColor" : "none"} /> Favoritos
          </button>
        </div>

        <div style={{ display: "flex", gap: 7, padding: "12px 18px", borderBottom: "1px solid var(--line-2)", flexWrap: "wrap", alignItems: "center" }}>
          <Filter size={14} style={{ color: "var(--faint)", marginRight: 2 }} />
          {FILTROS_ESTADO.map((f) => {
            const n = f.id === "todos" ? base.length : base.filter((d) => cumpleFiltroEstado(d, f.id)).length;
            return (
              <button key={f.id} className={`chip ${est === f.id ? `on ${f.red ? "red" : ""}` : ""}`} onClick={() => setEst(f.id)}>
                {f.label} <span className="mono" style={{ opacity: .65 }}>{n}</span>
              </button>
            );
          })}
          <span className="mono" style={{ marginLeft: "auto", fontSize: 12, color: "var(--faint)" }}>{lista.length} resultados</span>
        </div>

        {lista.length === 0 ? (
          <Empty icon={FolderOpen} title="No hay documentos con estos filtros"
            hint="Ajusta los filtros o carga un documento nuevo para este grupo."
            action={<button className="btn btn--red btn--sm" onClick={() => { setQ(""); setEst("todos"); setInst("todas"); setSoloFav(false); }}><RotateCcw size={14} /> Limpiar filtros</button>} />
        ) : (
          <div className="tblwrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Documento</th><th>Trabajador</th><th>Instalación</th>
                  <th>Emisión</th><th>Vencimiento</th><th>Estado</th><th>Responsable</th><th></th>
                </tr>
              </thead>
              <tbody>
                {lista.slice(0, 60).map((d) => {
                  const t = trabajador(d.trabajadorId);
                  const tp = TIPO[d.tipoId];
                  return (
                    <tr key={d.id} onClick={() => verDoc(d)}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <div style={{ width: 28, height: 28, borderRadius: 7, background: "var(--canvas)", display: "grid", placeItems: "center", color: "var(--muted)", flex: "0 0 auto" }}>
                            <FileText size={14} />
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <b style={{ fontWeight: 550, display: "flex", alignItems: "center", gap: 6 }}>
                              {tp.nombre}
                              {d.favorito && <Star size={12} fill="var(--red)" color="var(--red)" />}
                              {tp.critico && <span className="badge b-perm" style={{ height: 18, fontSize: 10 }}>CRÍTICO</span>}
                            </b>
                            <span style={{ fontSize: 11.5, color: "var(--faint)" }}>{tp.categoria} · v{d.version}</span>
                          </div>
                        </div>
                      </td>
                      <td onClick={(e) => { e.stopPropagation(); verFicha(t.id); }}>
                        <div className="who">
                          <div className="av light" style={{ width: 26, height: 26, fontSize: 10 }}>{t.iniciales}</div>
                          <div><b>{t.nombres} {t.apellidos.split(" ")[0]}</b><span className="mono">{t.rut}</span></div>
                        </div>
                      </td>
                      <td style={{ fontSize: 13, color: "var(--muted)" }}>{instDe(t).nombre}</td>
                      <td className="mono" style={{ fontSize: 12.5, color: "var(--muted)" }}>{fmt(d.emision)}</td>
                      <td className="mono" style={{ fontSize: 12.5 }}>{fmt(d.vencimiento)}</td>
                      <td><Estado doc={d} /></td>
                      <td style={{ fontSize: 12.5, color: "var(--muted)" }}>{d.responsable}</td>
                      <td><ChevronRight size={15} className="rowgo" /></td>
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

/* ── Panel lateral de documento ─────────────────────────────────────── */

function DocDrawer({ doc, cerrar, verFicha, aviso, recargar }) {
  const t = trabajador(doc.trabajadorId);
  const tp = TIPO[doc.tipoId];
  const [tab, setTab] = useState("detalle");
  const [verVersion, setVerVersion] = useState(null);
  const [fav, setFav] = useState(doc.favorito);
  const [detalle, setDetalle] = useState(null);
  const [error, setError] = useState(null);
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [renovando, setRenovando] = useState(false);
  const archivoRef = useRef(null);

  /* FALLO ORIGINAL: el versionado se fabricaba en el cliente a partir del
     número de versión, con autores sacados de una constante que ni siquiera
     existía (`RESPONSABLES`), de modo que abrir cualquier documento lanzaba un
     ReferenceError. Ahora se pide el detalle real a la API. */
  const cargar = useCallback(async () => {
    try {
      setDetalle(await api.documento(doc.id));
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, [doc.id]);
  useEffect(() => { cargar(); }, [cargar]);

  const versiones = detalle?.versiones ?? [];
  const archivo = detalle?.archivo ?? null;

  const alternarFavorito = async () => {
    const siguiente = !fav;
    setFav(siguiente); // optimista: si falla, se revierte
    try {
      await api.favorito(doc.id, siguiente);
      doc.favorito = siguiente;
      aviso(siguiente ? "Agregado a favoritos" : "Quitado de favoritos");
    } catch (e) {
      setFav(!siguiente);
      aviso(e.message);
    }
  };

  const comentar = async () => {
    if (!texto.trim()) return;
    setOcupado(true);
    try {
      await api.comentar(doc.id, texto);
      setTexto("");
      await cargar();
      aviso("Comentario publicado");
    } catch (e) { aviso(e.message); }
    setOcupado(false);
  };

  const eliminar = async () => {
    if (!confirm(`¿Retirar "${tp.nombre}" del archivo de ${t.nombres} ${t.apellidos}?\n\nNo se borra: queda con fecha de baja y sigue siendo recuperable en una fiscalización.`)) return;
    setOcupado(true);
    try {
      await api.eliminarDocumento(doc.id);
      aviso("Documento dado de baja");
      cerrar();
      await recargar();
    } catch (e) { aviso(e.message); setOcupado(false); }
  };

  const cargarVersion = async (archivoNuevo) => {
    const rechazo = motivoRechazo(archivoNuevo);
    if (rechazo) return aviso(rechazo);
    setOcupado(true);
    try {
      const r = await subirVersion(doc.id, archivoNuevo, { nuevoVencimiento: renovando || undefined });
      aviso(r.duplicado ? "Ese archivo ya estaba cargado: no se duplicó" : `Versión v${r.version} cargada`);
      setRenovando(false);
      await cargar();
      await recargar();
    } catch (e) { aviso(e.message); }
    setOcupado(false);
  };

  return (
    <>
      <div className="scrim" onClick={cerrar} />
      <aside className="drawer" role="dialog" aria-label="Detalle del documento">
        <div className="drawer-h">
          <div style={{ width: 38, height: 38, borderRadius: 10, background: "var(--ink)", color: "#fff", display: "grid", placeItems: "center", flex: "0 0 auto" }}>
            <FileText size={17} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="eyebrow" style={{ marginBottom: 4 }}>{tp.categoria}</div>
            <h2 style={{ fontSize: 17 }}>{tp.nombre}</h2>
            <div className="sub" style={{ marginTop: 3 }}>
              <span onClick={() => { cerrar(); verFicha(t.id); }} style={{ cursor: "pointer", textDecoration: "underline", textUnderlineOffset: 2 }}>
                {t.nombres} {t.apellidos}
              </span> · <span className="mono">{t.rut}</span>
            </div>
          </div>
          <button className="btn btn--icon btn--quiet" onClick={alternarFavorito} aria-label="Favorito"
            disabled={!puede("doc.subir")} title={puede("doc.subir") ? "Marcar como favorito" : "Tu rol no permite marcar documentos"}>
            <Star size={16} fill={fav ? "var(--red)" : "none"} color={fav ? "var(--red)" : "currentColor"} />
          </button>
          <button className="btn btn--icon btn--quiet" onClick={cerrar} aria-label="Cerrar"><X size={17} /></button>
        </div>

        <div className="drawer-b">
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
            <Estado doc={doc} />
            <span className="badge b-perm mono">v{detalle?.versionActual ?? doc.version}</span>
            {archivo
              ? <span className="badge b-perm">{formatoLegible(archivo.mime)} · {pesoLegible(archivo.tamanoBytes)}</span>
              : <span className="badge b-perm">{detalle ? "Sin archivo cargado" : "Cargando…"}</span>}
          </div>

          {error && (
            <div style={{ background: "var(--red-tint)", color: "var(--red-text)", padding: 11, borderRadius: "var(--r)", fontSize: 13, marginBottom: 14 }}>
              {error}
            </div>
          )}

          <div className="tabs">
            {[
              ["detalle", "Detalle"],
              ["versiones", `Versiones (${detalle ? versiones.length : "…"})`],
              ["comentarios", `Comentarios (${detalle ? detalle.comentarios.length : "…"})`],
            ].map(([id, l]) => (
              <button key={id} className={`tab ${tab === id ? "on" : ""}`} onClick={() => setTab(id)}>{l}</button>
            ))}
          </div>

          {tab === "detalle" && (
            <>
              <div style={{ marginBottom: 18 }}>
                {archivo && puede("doc.descargar")
                  ? <VistaPrevia ruta={`/v1/documentos/${doc.id}/contenido${verVersion ? `?version=${verVersion}` : ""}`} />
                  : <div className="sub" style={{ border: "1px solid var(--line)", borderRadius: "var(--r)", background: "var(--canvas)", padding: 28, textAlign: "center" }}>
                      {!archivo ? (detalle ? "Este registro no tiene archivo cargado todavía." : "Cargando…") : "Tu rol no permite ver el archivo."}
                    </div>}
                {verVersion && <div className="sub" style={{ textAlign: "center", marginTop: 8 }}>Mostrando la versión v{verVersion}. <a href="#" onClick={(ev) => { ev.preventDefault(); setVerVersion(null); }}>Ver la vigente</a></div>}
                <div style={{ display: "flex", gap: 8, marginTop: 14, justifyContent: "center" }}>
                  <button className="btn btn--sm" disabled={!archivo || !puede("doc.descargar")}
                    title={archivo ? undefined : "Este registro no tiene archivo cargado todavía"}
                    onClick={() => abrirDocumento(doc.id, verVersion).catch((e) => aviso(e.message))}>
                    <Download size={14} /> Descargar archivo
                  </button>
                </div>
              </div>

              <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <Campo label="Fecha de emisión" icon={CalendarDays}>{fmt(doc.emision)}</Campo>
                <Campo label="Fecha de vencimiento" icon={Clock}>{doc.vencimiento ? fmt(doc.vencimiento) : "Sin vencimiento"}</Campo>
                <Campo label="Responsable" icon={UserCog}>{doc.responsable}</Campo>
                <Campo label="Instalación" icon={Building2}>{instDe(t).nombre}</Campo>
                <Campo label="Categoría" icon={FolderOpen}>{tp.categoria}</Campo>
                <Campo label="Alerta configurada" icon={Bell}>
                  {tp.diasAlerta?.length ? `${tp.diasAlerta.join(", ")} días antes` : "Sin aviso"}
                </Campo>
              </div>
            </>
          )}

          {tab === "versiones" && (
            !detalle ? <div className="sub">Cargando el versionado…</div>
            : versiones.length === 0
              ? <Empty icon={FileClock} title="Sin versiones" hint="El documento está registrado pero todavía no tiene ningún archivo." />
              : (
                <div className="tl">
                  {versiones.map((v, i) => (
                    <div key={v.version} className={`tl-i ${i === 0 ? "red" : ""}`}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <b className="mono" style={{ fontSize: 13 }}>v{v.version}</b>
                        {i === 0 && <span className="badge b-vencido" style={{ height: 19, fontSize: 10 }}>VIGENTE</span>}
                        <button className="btn btn--sm btn--quiet" style={{ marginLeft: "auto" }}
                          disabled={!puede("doc.descargar")}
                          onClick={() => { setVerVersion(i === 0 ? null : v.version); setTab("detalle"); }}>
                          <Eye size={13} /> Ver
                        </button>
                        <button className="btn btn--sm btn--quiet"
                          disabled={!puede("doc.descargar")}
                          onClick={() => abrirDocumento(doc.id, v.version).catch((e) => aviso(e.message))}>
                          <Download size={13} /> Descargar
                        </button>
                      </div>
                      <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 3 }}>{v.nota ?? "Sin nota"}</div>
                      <div className="mono" style={{ fontSize: 11, color: "var(--faint)", marginTop: 3 }}>
                        {new Date(v.subidoAt).toLocaleString("es-CL")} · {v.subidoPor} · {formatoLegible(v.mime)} {pesoLegible(v.tamanoBytes)}
                      </div>
                    </div>
                  ))}
                </div>
              )
          )}

          {tab === "comentarios" && (
            <div>
              {!detalle ? <div className="sub">Cargando…</div>
                : detalle.comentarios.length === 0
                  ? <Empty icon={Paperclip} title="Sin comentarios" hint="Deja una nota para el resto del equipo de RR.HH." />
                  : detalle.comentarios.map((c) => (
                    <div key={c.id} style={{ background: "var(--canvas)", borderRadius: "var(--r)", padding: 14, marginBottom: 10 }}>
                      <div style={{ fontSize: 13 }}>{c.texto}</div>
                      <div className="mono" style={{ fontSize: 11, color: "var(--faint)", marginTop: 6 }}>
                        {c.autor} · {new Date(c.createdAt).toLocaleString("es-CL")}
                      </div>
                    </div>
                  ))}
              {puede("doc.subir") && (
                <>
                  <textarea className="input" style={{ height: 80, padding: 11, resize: "vertical", marginTop: 4 }}
                    placeholder="Escribe un comentario…" value={texto} onChange={(e) => setTexto(e.target.value)} />
                  <button className="btn btn--sm btn--ink" style={{ marginTop: 10 }}
                    onClick={comentar} disabled={ocupado || !texto.trim()}>
                    {ocupado ? "Publicando…" : "Publicar comentario"}
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <div className="drawer-f" style={{ flexWrap: "wrap" }}>
          {/* La renovación es una versión nueva con vencimiento corrido: el
              archivo anterior no se toca nunca. */}
          {renovando !== false && (
            <div className="field" style={{ flex: "1 1 100%", marginBottom: 6 }}>
              <label>Nuevo vencimiento</label>
              <input className="input" type="date" value={renovando || ""}
                onChange={(e) => setRenovando(e.target.value)} />
            </div>
          )}
          <input ref={archivoRef} type="file" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx" style={{ display: "none" }}
            onChange={(e) => { const a = e.target.files?.[0]; e.target.value = ""; if (a) cargarVersion(a); }} />

          {puede("doc.eliminar") && (
            <button className="btn btn--quiet" onClick={eliminar} disabled={ocupado}>
              <Trash2 size={15} /> Dar de baja
            </button>
          )}
          <button className="btn" onClick={cerrar} disabled={ocupado}>Cerrar</button>
          {puede("doc.subir") && tp.vence && (
            <button className="btn" onClick={() => setRenovando(renovando === false ? (doc.vencimiento ?? "") : false)}>
              <RotateCcw size={15} /> {renovando === false ? "Renovar" : "Cancelar renovación"}
            </button>
          )}
          {puede("doc.subir") && (
            <button className="btn btn--red" onClick={() => archivoRef.current?.click()} disabled={ocupado}>
              <Upload size={15} /> {ocupado ? "Subiendo…" : "Cargar versión nueva"}
            </button>
          )}
        </div>
      </aside>
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   CARGA DE DOCUMENTOS
   ═══════════════════════════════════════════════════════════════════════ */

/**
 * Los archivos se eligen primero y los metadatos después.
 *
 * Pedir tipo y vencimiento archivo por archivo antes de subir era el mayor
 * punto de abandono: quien digitaliza una carpeta de veinte documentos quiere
 * soltarlos todos y clasificar después.
 */
function SubirDocumentos({ trabajador, archivos, cerrar, terminado, aviso, tipoInicial }) {
  const [tipoId, setTipoId] = useState(tipoInicial || TIPOS_DOC[0]?.id || "");
  const [emision, setEmision] = useState(iso(HOY));
  const [vencimiento, setVencimiento] = useState("");
  const [subiendo, setSubiendo] = useState(false);
  const [progreso, setProgreso] = useState(0);
  const [error, setError] = useState(null);

  const tipo = TIPO[tipoId];
  // "Renovable" (venceOpcional): lleva avisos pero no obliga a poner fecha.
  const faltaVencimiento = tipo?.vence && !tipo?.venceOpcional && !vencimiento;

  const confirmar = async () => {
    setSubiendo(true); setError(null);
    try {
      for (let i = 0; i < archivos.length; i++) {
        await subirDocumento({
          archivo: archivos[i],
          trabajadorId: trabajador.id,
          tipoDocumentoId: tipoId,
          fechaEmision: emision || undefined,
          fechaVencimiento: vencimiento || undefined,
        });
        setProgreso(i + 1);
      }
      aviso(`${archivos.length} documento(s) cargado(s)`);
      await terminado();
    } catch (e) {
      setError(e.message);
    }
    setSubiendo(false);
  };

  return (
    <>
      <div className="scrim" onClick={subiendo ? undefined : cerrar} />
      <aside className="drawer" role="dialog" aria-label="Cargar documentos">
        <div className="drawer-h">
          <div style={{ width: 38, height: 38, borderRadius: 10, background: "var(--red)", color: "#fff", display: "grid", placeItems: "center", flex: "0 0 auto" }}>
            <Upload size={17} />
          </div>
          <div style={{ flex: 1 }}>
            <div className="eyebrow" style={{ marginBottom: 4 }}>Carga de documentos</div>
            <h2 style={{ fontSize: 17 }}>{archivos.length} archivo(s)</h2>
            <div className="sub" style={{ marginTop: 3 }}>{trabajador.nombres} {trabajador.apellidos}</div>
          </div>
          {!subiendo && <button className="btn btn--icon btn--quiet" onClick={cerrar} aria-label="Cerrar"><X size={17} /></button>}
        </div>

        <div className="drawer-b">
          <div style={{ display: "grid", gap: 8, marginBottom: 20 }}>
            {archivos.map((a, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", border: "1px solid var(--line)", borderRadius: "var(--r)" }}>
                <FileText size={15} style={{ color: "var(--muted)" }} />
                <div style={{ flex: 1, minWidth: 0, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.name}</div>
                <span className="mono" style={{ fontSize: 11.5, color: "var(--faint)" }}>{(a.size / 1048576).toFixed(1)} MB</span>
                {subiendo && i < progreso && <Check size={15} style={{ color: "var(--red)" }} />}
              </div>
            ))}
          </div>

          <div className="grid" style={{ gap: 16 }}>
            <div className="field">
              <label>Tipo de documento</label>
              <select className="input" value={tipoId} onChange={(e) => setTipoId(e.target.value)} disabled={subiendo}>
                {TIPOS_DOC.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
              </select>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div className="field">
                <label>Fecha de emisión</label>
                <input type="date" className="input" value={emision} onChange={(e) => setEmision(e.target.value)} disabled={subiendo} />
              </div>
              <div className="field">
                <label>Vencimiento {tipo?.vence && !tipo?.venceOpcional ? "(obligatorio)" : "(opcional)"}</label>
                <input type="date" className="input" value={vencimiento} onChange={(e) => setVencimiento(e.target.value)} disabled={subiendo} />
              </div>
            </div>
            {tipo?.vence && (
              <div className="sub">
                Se avisará {(tipo.diasAlerta ?? []).join(", ")} días antes del vencimiento.
              </div>
            )}
          </div>

          {error && (
            <div style={{ marginTop: 18, background: "var(--red-tint)", color: "var(--red-text)", padding: 12, borderRadius: "var(--r)", fontSize: 13 }}>
              {error}
            </div>
          )}
        </div>

        <div className="drawer-f">
          {!subiendo && <button className="btn" onClick={cerrar}>Cancelar</button>}
          <button className="btn btn--red" onClick={confirmar} disabled={subiendo || faltaVencimiento}>
            {subiendo ? `Subiendo ${progreso}/${archivos.length}…` : <><Upload size={15} /> Cargar {archivos.length} documento(s)</>}
          </button>
        </div>
      </aside>
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   ALERTAS
   ═══════════════════════════════════════════════════════════════════════ */

function Alertas({ verDoc, verFicha, aviso, recargar }) {
  const [editandoTipo, setEditandoTipo] = useState(null);
  const [abiertos, setAbiertos] = useState({});

  // Tipos que exigen vencimiento y se cargaron sin fecha: no pueden avisar nunca.
  const sinFecha = useMemo(() => DOCUMENTOS.filter((d) => {
    const t = TIPO[d.tipoId];
    return t?.vence && !t.venceOpcional && !d.vencimiento;
  }), []);

  const grupos = useMemo(() => {
    const g = { vencido: [], hoy: [], critico: [], pronto: [] };
    DOCUMENTOS.forEach((d) => { const e = estadoDoc(d); if (g[e]) g[e].push(d); });
    Object.values(g).forEach((a) => a.sort((x, y) => dias(x.vencimiento) - dias(y.vencimiento)));
    return g;
  }, []);

  /* FALLO ORIGINAL: se comparaba `d.tipoId` (UUID) con la cadena "os10", así
     que la condición era cierta para todos y el módulo listaba la dotación
     completa como si nadie tuviera credencial. El cálculo correcto lo hace
     ahora PostgreSQL contra `cargos.tiposObligatorios` y llega en el panel:
     además de OS-10, cubre cualquier documento que el cargo exija. */
  const faltantes = PANEL.faltantes ?? [];

  const Seccion = ({ id, titulo, desc, docs, cls, sinFecha: faltaFecha }) => (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-h">
        <span className={`badge ${cls ?? ESTADO_META[id].cls} mono`}>{docs.length}</span>
        <div className="grow"><h2>{titulo}</h2><div className="sub">{desc}</div></div>
      </div>
      {docs.length === 0
        ? <Empty icon={CheckCircle2} title="Nada pendiente aquí" hint="Ningún documento cae en este tramo." />
        : (abiertos[id] ? docs : docs.slice(0, 8)).map((d) => {
          const t = trabajador(d.trabajadorId);
          return (
            <div key={d.id} style={{ display: "flex", gap: 12, alignItems: "center", padding: "12px 18px", borderBottom: "1px solid var(--line-2)" }}>
              <div className="av light">{t.iniciales}</div>
              <div style={{ flex: 1, minWidth: 0, cursor: "pointer" }} onClick={() => verDoc(d)}>
                <div style={{ fontWeight: 550, fontSize: 13.5 }}>{TIPO[d.tipoId].nombre}</div>
                <div style={{ fontSize: 12, color: "var(--faint)" }}>
                  {t.nombres} {t.apellidos} · {instDe(t).nombre} · {faltaFecha ? d.nombre : `vence ${fmt(d.vencimiento)}`}
                </div>
              </div>
              <span className="mono" style={{ fontSize: 12, color: "var(--faint)", display: "none" }}>{d.responsable}</span>
              <button className="btn btn--sm" onClick={() => verFicha(t.id)}>Ficha</button>
              {/* Renovar es cargar una versión nueva con vencimiento corrido:
                  se abre el documento, que es donde vive esa acción. */}
              <button className="btn btn--sm btn--red" onClick={() => verDoc(d)}>
                <Upload size={13} /> {faltaFecha ? "Fijar fecha" : "Renovar"}
              </button>
            </div>
          );
        })}
      {docs.length > 8 && (
        <div style={{ padding: "10px 18px" }}>
          <button className="btn btn--sm btn--quiet" onClick={() => setAbiertos((a) => ({ ...a, [id]: !a[id] }))}>
            {abiertos[id] ? "Ver menos" : `Ver los ${docs.length}`}
          </button>
        </div>
      )}
    </div>
  );

  return (
    <>
      <PageHead eyebrow="Alertas y vencimientos" title={<>Nada se vence <span className="mark">sin aviso</span></>}
        sub="Reglas de anticipación, cola de vencimientos y trabajadores con documentación incompleta." />

      {/* Las reglas de anticipación se guardan POR TIPO de documento, que es
          la granularidad que tiene el modelo: un OS-10 se avisa con 30 días y
          una licencia médica con 3. Antes esto era un selector global que no
          se persistía en ningún sitio. */}
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-h"><div className="grow">
          <h2>Anticipación de aviso por tipo de documento</h2>
          <div className="sub">
            Cada tipo aparece en las secciones de abajo tantos días antes de vencer como indique aquí.
          </div>
        </div></div>
        <div className="tblwrap">
          <table className="tbl">
            <thead><tr><th>Tipo</th><th>Categoría</th><th>Anticipación</th><th></th></tr></thead>
            <tbody>
              {TIPOS_DOC.filter((t) => t.vence).map((t) => (
                <tr key={t.id} style={{ cursor: "default" }}>
                  <td><b style={{ fontWeight: 550 }}>{t.nombre}</b>
                    {t.critico && <span className="badge b-vencido" style={{ marginLeft: 8, height: 18, fontSize: 10 }}>CRÍTICO</span>}</td>
                  <td style={{ fontSize: 13, color: "var(--muted)" }}>{t.categoria}</td>
                  <td>
                    <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                      {t.diasAlerta.length
                        ? t.diasAlerta.map((d) => <span key={d} className="badge b-pronto mono">{d} d</span>)
                        : <span style={{ color: "var(--faint)", fontSize: 12.5 }}>Sin aviso</span>}
                    </div>
                  </td>
                  <td style={{ textAlign: "right" }}>
                    {puede("adm.config") && (
                      <button className="btn btn--sm btn--quiet" onClick={() => setEditandoTipo(t)}>Editar</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {editandoTipo && (
        <FormTipoDocumento tipo={editandoTipo} cerrar={() => setEditandoTipo(null)}
          terminado={async () => { setEditandoTipo(null); await recargar(); aviso("Alertas reprogramadas para ese tipo"); }} />
      )}

      <Seccion id="vencido" titulo="Vencidos" desc="Fuera de norma: el trabajador no debería estar en turno con esta documentación." docs={grupos.vencido} />
      <Seccion id="hoy" titulo="Vencen hoy" desc="Último día de vigencia. Renovar antes del cierre de jornada." docs={grupos.hoy} />
      <Seccion id="critico" titulo="Próximos 7 días" desc="Ventana crítica de renovación." docs={grupos.critico} />
      <Seccion id="sinfecha" titulo="Sin fecha de vencimiento" cls="b-pronto" sinFecha
        desc="Tipos que vencen (OS-10, exámenes, cédula) cargados sin fecha: no generan avisos hasta que se les fije una." docs={sinFecha} />

      <div className="card">
        <div className="card-h">
          <span className="badge b-pronto mono">{faltantes.length}</span>
          <div className="grow"><h2>Documentación obligatoria que no existe</h2>
            <div className="sub">
              El documento no está en el archivo; no es que esté vencido. Se calcula contra lo que
              cada cargo declara obligatorio y contra los tipos que exige la instalación del trabajador.
            </div></div>
        </div>
        {faltantes.length === 0 ? <Empty icon={CheckCircle2} title="Dotación completa" hint="Todos los trabajadores activos tienen la documentación que su cargo exige." /> :
          <div className="tblwrap">
            <table className="tbl">
              <thead><tr><th>Trabajador</th><th>Cargo</th><th>Instalación</th><th>Falta</th><th>Ingreso</th><th></th></tr></thead>
              <tbody>
                {faltantes.slice(0, 80).map((f) => (
                  <tr key={`${f.id}-${f.falta}`} onClick={() => verFicha(f.id)}>
                    <td><div className="who"><div className="av light" style={{ width: 26, height: 26, fontSize: 10 }}>
                      {(f.nombres?.[0] ?? "") + (f.apellidos?.[0] ?? "")}</div>
                      <div><b>{f.nombres} {f.apellidos}</b><span className="mono">{formatearRut(f.rut)}</span></div></div></td>
                    <td style={{ fontSize: 13 }}>{f.cargo}</td>
                    <td style={{ fontSize: 13, color: "var(--muted)" }}>{f.instalacion ?? "—"}</td>
                    <td>
                      <span className="badge b-vencido">{TIPO[CLAVE_TIPO[f.falta]]?.nombre ?? f.falta}</span>
                      {f.origen === "instalacion" && (
                        <span className="sub" style={{ fontSize: 11, marginLeft: 6 }}>lo pide la instalación</span>
                      )}
                    </td>
                    <td className="mono" style={{ fontSize: 12.5 }}>{fmt(String(f.fechaIngreso).slice(0, 10))}</td>
                    <td><ChevronRight size={15} className="rowgo" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}
      </div>
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   PERSONAL — listado y ficha
   ═══════════════════════════════════════════════════════════════════════ */

/**
 * Antigüedad en palabras.
 *
 * "0 año(s) de antigüedad" es lo que veía alguien contratado la semana
 * pasada: técnicamente cierto y completamente inútil. Por debajo del año se
 * cuentan meses, y por debajo del mes, días.
 */
function antiguedadTexto(ingreso) {
  const d = Math.floor(-dias(ingreso));
  if (d < 0) return `ingresa el ${fmt(ingreso)}`;
  if (d < 31) return `${d} día(s) en la empresa`;
  if (d < 365) return `${Math.floor(d / 30)} mes(es) en la empresa`;
  const a = Math.floor(d / 365);
  return `${a} año(s) de antigüedad`;
}

function resumenDocs(id) {
  const docs = DOCUMENTOS.filter((d) => d.trabajadorId === id);
  const malos = docs.filter((d) => ["vencido", "hoy"].includes(estadoDoc(d))).length;
  const tibios = docs.filter((d) => ["critico", "pronto"].includes(estadoDoc(d))).length;
  return { total: docs.length, malos, tibios, docs };
}

/**
 * Documentos que se le SOLICITAN a un trabajador: unión de los que exige su
 * cargo (`cargos.tiposObligatorios`) y los que exige su instalación
 * (`tipos_documento.instalacionesSolicitan`). Para cada uno se resuelve si ya
 * está cargado. No se memoiza: se recalcula en cada render, como `resumenDocs`.
 */
function documentosSolicitados(t) {
  const cargo = CARGOS.find((c) => c.id === t.cargoId);
  const porCargo = new Set(cargo?.tiposObligatorios ?? []);
  const porInstalacion = new Set(
    t.instalacionId
      ? TIPOS_DOC.filter((td) => (td.instalacionesSolicitan ?? []).includes(t.instalacionId)).map((td) => td.clave)
      : [],
  );
  const claves = new Set([...porCargo, ...porInstalacion]);
  return [...claves]
    .map((clave) => {
      const td = TIPO[CLAVE_TIPO[clave]];
      if (!td) return null;
      const doc = DOCUMENTOS.find((d) => d.trabajadorId === t.id && d.tipoId === td.id);
      const origen = porCargo.has(clave)
        ? (porInstalacion.has(clave) ? "cargo e instalación" : "cargo")
        : "instalación";
      return { td, doc, origen };
    })
    .filter(Boolean)
    .sort((a, b) => (a.doc ? 1 : 0) - (b.doc ? 1 : 0) || a.td.nombre.localeCompare(b.td.nombre));
}

function Personal({ verFicha, aviso, recargar }) {
  const [nuevo, setNuevo] = useState(false);
  const [zip, setZip] = useState(false);
  const [q, setQ] = useState("");
  const [inst, setInst] = useState("todas");
  const [cargo, setCargo] = useState("todos");
  const [estado, setEstado] = useState("Activo");

  const lista = useMemo(() => TRABAJADORES.filter((t) => {
    if (inst !== "todas" && t.instalacionId !== inst) return false;
    if (cargo !== "todos" && t.cargoId !== cargo) return false;
    if (estado !== "todos" && t.estado !== estado) return false;
    if (q && !norm(`${t.nombres} ${t.apellidos} ${t.rut} ${cargoDe(t).nombre}`).includes(norm(q))) return false;
    return true;
  }), [q, inst, cargo, estado]);

  return (
    <>
      <PageHead eyebrow="Personal" title={<>Dotación <span className="mark">operativa</span></>}
        sub={`${TRABAJADORES.filter((t) => t.estado === "Activo").length} trabajadores activos en ${INSTALACIONES.length} instalaciones.`}>
        <button className="btn" onClick={() => exportarCsv("/v1/personal/exportar", {}, "nomina").catch((e) => aviso(e.message))}>
          <Download size={15} /> Exportar nómina
        </button>
        {puede("doc.descargar") && (
          <button className="btn" disabled={zip} title={inst === "todas"
            ? "Expediente de toda la dotación. Puede tardar y pesar bastante."
            : "Expediente de los trabajadores de esta instalación"}
            onClick={async () => {
              setZip(true);
              try { await descargarExpediente({ instalacionId: inst === "todas" ? undefined : inst }); }
              catch (e) { aviso(e.message); }
              setZip(false);
            }}>
            <FolderDown size={15} /> {zip ? "Preparando…" : "Expedientes ZIP"}
          </button>
        )}
        {puede("personal.crear") && (
          <button className="btn btn--red" onClick={() => setNuevo(true)}><Plus size={15} /> Nuevo trabajador</button>
        )}
      </PageHead>

      {nuevo && (
        <FormTrabajador cerrar={() => setNuevo(false)}
          terminado={async () => { setNuevo(false); await recargar(); aviso("Ficha creada"); }} />
      )}

      <div className="card">
        <div className="card-h" style={{ flexWrap: "wrap", gap: 8 }}>
          <div style={{ position: "relative", flex: "1 1 240px", minWidth: 200 }}>
            <Search size={15} style={{ position: "absolute", left: 11, top: 10.5, color: "var(--faint)" }} />
            <input className="input" style={{ paddingLeft: 34 }} placeholder="Nombre, RUT o cargo…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="input" style={{ width: "auto" }} value={inst} onChange={(e) => setInst(e.target.value)}>
            <option value="todas">Todas las instalaciones</option>
            {INSTALACIONES.map((i) => <option key={i.id} value={i.id}>{i.nombre}</option>)}
          </select>
          <select className="input" style={{ width: "auto" }} value={cargo} onChange={(e) => setCargo(e.target.value)}>
            <option value="todos">Todos los cargos</option>
            {CARGOS.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
          {["Activo", "Licencia médica", "Finiquitado", "todos"].map((e) => (
            <button key={e} className={`chip ${estado === e ? "on" : ""}`} onClick={() => setEstado(e)}>{e === "todos" ? "Todos" : e}</button>
          ))}
        </div>

        <div className="tblwrap">
          <table className="tbl">
            <thead><tr>
              <th>Trabajador</th><th>Cargo</th><th>Instalación</th><th>Supervisor</th>
              <th>Ingreso</th><th>Documentación</th><th>Estado</th><th></th>
            </tr></thead>
            <tbody>
              {lista.map((t) => {
                const r = resumenDocs(t.id);
                return (
                  <tr key={t.id} onClick={() => verFicha(t.id)}>
                    <td><div className="who">
                      <div className="av light">{t.iniciales}</div>
                      <div><b>{t.nombres} {t.apellidos}</b><span className="mono">{formatearRut(t.rut)}</span></div>
                    </div></td>
                    <td style={{ fontSize: 13 }}>{cargoDe(t).nombre}</td>
                    <td style={{ fontSize: 13, color: "var(--muted)" }}>{instDe(t).nombre}</td>
                    <td style={{ fontSize: 13, color: "var(--muted)" }}>{t.supervisor}</td>
                    <td className="mono" style={{ fontSize: 12.5 }}>{fmt(t.ingreso)}</td>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <div className="bar" style={{ width: 62 }}>
                          <i className={r.malos ? "red" : ""} style={{ width: `${r.total ? ((r.total - r.malos) / r.total) * 100 : 0}%` }} />
                        </div>
                        <span className="mono" style={{ fontSize: 12, color: r.malos ? "var(--red)" : "var(--muted)" }}>
                          {r.malos ? `${r.malos} vencido${r.malos > 1 ? "s" : ""}` : `${r.total} al día`}
                        </span>
                      </div>
                    </td>
                    <td><span className={`badge ${t.estado === "Activo" ? "b-activo" : t.estado === "Finiquitado" ? "b-ok" : "b-vencido"}`}>{t.estado}</span></td>
                    <td><ChevronRight size={15} className="rowgo" /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {lista.length === 0 && <Empty icon={Users} title="Ningún trabajador coincide" hint="Prueba con otro filtro o revisa el RUT ingresado." />}
      </div>
    </>
  );
}

function Ficha({ id, volver, verDoc, aviso, recargar }) {
  const t = trabajador(id);
  const [tab, setTab] = useState("documentos");
  const [over, setOver] = useState(false);
  const [pendientes, setPendientes] = useState([]);
  const [tipoObjetivo, setTipoObjetivo] = useState(null); // tipo preseleccionado al cargar un solicitado
  const [editando, setEditando] = useState(false);
  const [cuenta, setCuenta] = useState(null);
  const [historial, setHistorial] = useState(null);
  const [zip, setZip] = useState(false);
  const inputRef = useRef(null);

  /**
   * Expediente en ZIP con la estructura de una carpeta física de RR.HH.:
   * una carpeta por trabajador, subcarpeta por categoría, y un inventario
   * que deja constancia de lo que falta.
   */
  const bajarExpediente = async () => {
    setZip(true);
    try {
      await descargarExpediente({ trabajadorId: id });
    } catch (e) { aviso(e.message); }
    setZip(false);
  };

  // El historial solo se pide cuando se abre su pestaña: es la consulta más
  // cara de la ficha y la mayoría de las visitas van a documentos.
  useEffect(() => {
    if (tab !== "historial" || historial) return;
    api.historial(id).then((r) => setHistorial(r.eventos)).catch((e) => aviso(e.message));
  }, [tab, id, historial, aviso]);

  /* La cuenta bancaria se pide al servidor y la petición queda en bitácora.
     Antes esto solo mostraba un toast que decía haberlo registrado. */
  const revelar = async () => {
    try {
      const r = await api.revelarCuenta(id);
      setCuenta(r.cuentaBancaria ?? "Sin cuenta registrada");
      aviso("Acceso a dato sensible registrado en bitácora");
    } catch (e) { aviso(e.message); }
  };
  const r = resumenDocs(id);
  const c = cargoDe(t), i = instDe(t);
  const solicitados = documentosSolicitados(t);
  const solicitadosPendientes = solicitados.filter((s) => !s.doc).length;

  // Abre el selector de archivo; si viene un tipo, queda preseleccionado en el
  // drawer de carga (para el "Cargar" de un documento solicitado).
  const pedirArchivoPara = (tipoId) => { setTipoObjetivo(tipoId ?? null); inputRef.current?.click(); };
  // (la antigüedad se calcula en `antiguedadTexto`, que redacta el caso de
  //  menos de un año en vez de mostrar "0 año(s)")

  return (
    <>
      <button className="btn btn--sm btn--quiet" style={{ marginBottom: 14 }} onClick={volver}>
        <ChevronRight size={14} style={{ transform: "rotate(180deg)" }} /> Volver a personal
      </button>

      {/* FALLO ORIGINAL: el bloque del nombre subía 36 px dentro de la banda
          negra con `alignItems:"flex-end"`. Con un nombre corto no se notaba,
          pero al envolver —nombres largos, o las insignias de estado— el h1
          crecía hacia arriba y quedaba negro sobre negro.

          Ahora solo el avatar invade la banda. El nombre vive siempre sobre
          fondo blanco, y es lo primero que se lee de la ficha. */}
      <div className="card ficha-h" style={{ marginBottom: 16, overflow: "hidden" }}>
        <div className="ficha-h__banda">
          <div className="ficha-h__acento" />
        </div>

        <div className="ficha-h__cuerpo">
          <div className="ficha-h__av">
            <div className="av lg">{t.iniciales}</div>
          </div>

          <div className="ficha-h__id">
            <h1 className="ficha-h__nombre">{t.nombres} {t.apellidos}</h1>
            <div className="ficha-h__insignias">
              <span className={`badge ${t.estado === "Activo" ? "b-activo" : t.estado === "Finiquitado" ? "b-ok" : "b-vencido"}`}>{t.estado}</span>
              {r.malos > 0 && <span className="badge b-vencido"><AlertTriangle size={12} /> {r.malos} documento(s) vencido(s)</span>}
              {r.proximos > 0 && <span className="badge b-pronto">{r.proximos} por vencer</span>}
            </div>
            <div className="ficha-h__meta">
              <span className="mono">{formatearRut(t.rut)}</span>
              {[
                c.nombre !== "-" ? c.nombre : null,
                i.nombre !== "-" ? i.nombre : null,
                antiguedadTexto(t.ingreso),
              ].filter(Boolean).map((x, k) => (
                <React.Fragment key={k}><i />{x}</React.Fragment>
              ))}
            </div>
          </div>

          <div className="ficha-h__acciones">
            {/* No hay servicio de correo: se retiraron "Contactar"/"Escribir".
                El correo del trabajador sigue visible como dato en la ficha. */}
            {puede("personal.crear") && (
              <button className="btn" onClick={() => setEditando(true)}><UserCog size={15} /> Editar ficha</button>
            )}
            {puede("doc.descargar") && (
              <button className="btn" disabled={zip} onClick={bajarExpediente}>
                <FolderDown size={15} /> {zip ? "Preparando…" : "Expediente ZIP"}
              </button>
            )}
            {puede("doc.subir") && (
              <button className="btn btn--red" onClick={() => pedirArchivoPara(null)}><Upload size={15} /> Cargar documento</button>
            )}
          </div>
        </div>
      </div>

      <input ref={inputRef} type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx" style={{ display: "none" }}
        onChange={(e) => {
          const todos = [...e.target.files]; e.target.value = "";
          const rechazos = todos.map(motivoRechazo).filter(Boolean);
          const validos = todos.filter((f) => !motivoRechazo(f));
          if (rechazos.length) aviso(rechazos[0] + (rechazos.length > 1 ? ` (y ${rechazos.length - 1} más)` : ""));
          if (validos.length) setPendientes(validos);
        }} />

      <div className="tabs">
        {[["documentos", `Documentos (${r.total})`], ["datos", "Ficha personal"], ["historial", "Historial"]].map(([k, l]) => (
          <button key={k} className={`tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      {tab === "documentos" && (
        <>
          {solicitados.length > 0 && (
            <div className="card" style={{ marginBottom: 16 }}>
              <div className="card-h">
                <span className={`badge ${solicitadosPendientes ? "b-vencido" : "b-activo"} mono`}>
                  {solicitados.length - solicitadosPendientes}/{solicitados.length}
                </span>
                <div className="grow"><h2>Documentos solicitados</h2>
                  <div className="sub">Lo que exige el cargo de {t.nombres} y su instalación. Carga el archivo desde cada fila.</div>
                </div>
              </div>
              <div className="tblwrap">
                <table className="tbl">
                  <thead><tr><th>Documento</th><th>Lo pide</th><th>Estado</th><th></th></tr></thead>
                  <tbody>
                    {solicitados.map(({ td, doc, origen }) => (
                      <tr key={td.id} style={{ cursor: doc ? "pointer" : "default" }}
                        onClick={() => doc && verDoc(doc)}>
                        <td>
                          {doc
                            ? <Check size={14} style={{ color: "var(--activo-fg)", verticalAlign: "-2px", marginRight: 6 }} />
                            : <span style={{ display: "inline-block", width: 14, marginRight: 6 }} />}
                          <b style={{ fontWeight: 550 }}>{td.nombre}</b>
                          <span style={{ fontSize: 11.5, color: "var(--faint)", marginLeft: 8 }}>{td.categoria}</span>
                        </td>
                        <td style={{ fontSize: 12.5, color: "var(--muted)" }}>{origen}</td>
                        <td>{doc ? <Estado doc={doc} /> : <span className="badge b-vencido">Falta</span>}</td>
                        <td style={{ textAlign: "right" }}>
                          {doc
                            ? <span className="mono" style={{ fontSize: 11.5, color: "var(--faint)" }}>
                                {doc.vencimiento ? fmt(doc.vencimiento) : "Permanente"}
                              </span>
                            : puede("doc.subir") && (
                              <button className="btn btn--sm btn--red"
                                onClick={(e) => { e.stopPropagation(); pedirArchivoPara(td.id); }}>
                                <Upload size={13} /> Cargar
                              </button>
                            )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className={`drop ${over ? "over" : ""}`} style={{ marginBottom: 16 }}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onClick={() => pedirArchivoPara(null)}
            onDrop={(e) => {
              e.preventDefault(); setOver(false);
              // Antes se filtraba en silencio: quien soltaba diez archivos y
              // veía ocho no sabía cuáles faltaban ni por qué. Ahora se dice.
              const todos = [...e.dataTransfer.files];
              const rechazos = todos.map(motivoRechazo).filter(Boolean);
              const validos = todos.filter((f) => !motivoRechazo(f));
              if (rechazos.length) aviso(rechazos[0] + (rechazos.length > 1 ? ` (y ${rechazos.length - 1} más)` : ""));
              if (validos.length) setPendientes(validos);
            }}>
            <Upload size={22} style={{ color: over ? "var(--red)" : "var(--faint)" }} />
            <div style={{ fontWeight: 600, marginTop: 9 }}>Arrastra aquí los documentos de {t.nombres}</div>
            <div className="sub" style={{ marginTop: 3 }}>Carga múltiple · PDF, JPG o PNG hasta {TAMANO_MAXIMO_LEGIBLE} · el tipo y el vencimiento se completan después</div>
          </div>

          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))" }}>
            {r.docs.map((d) => {
              const tp = TIPO[d.tipoId];
              return (
                <div key={d.id} className="card" style={{ padding: 15, cursor: "pointer", transition: "box-shadow .18s, transform .18s" }}
                  onClick={() => verDoc(d)}
                  onMouseEnter={(e) => { e.currentTarget.style.boxShadow = "var(--sh-2)"; e.currentTarget.style.transform = "translateY(-1px)"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.boxShadow = ""; e.currentTarget.style.transform = ""; }}>
                  <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                    <div style={{ width: 32, height: 32, borderRadius: 8, background: "var(--canvas)", display: "grid", placeItems: "center", color: "var(--muted)" }}>
                      <FileText size={15} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 550, fontSize: 13.5 }}>{tp.nombre}</div>
                      <div style={{ fontSize: 11.5, color: "var(--faint)" }}>{tp.categoria} · v{d.version}</div>
                    </div>
                    {d.favorito && <Star size={13} fill="var(--red)" color="var(--red)" />}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 13 }}>
                    <Estado doc={d} />
                    <span className="mono" style={{ marginLeft: "auto", fontSize: 11.5, color: "var(--faint)" }}>
                      {d.vencimiento ? fmt(d.vencimiento) : "Permanente"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {tab === "datos" && (
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))" }}>
          <div className="card">
            <div className="card-h"><h2>Identificación</h2></div>
            <div className="card-b grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
              <Campo label="Nombres">{t.nombres}</Campo>
              <Campo label="Apellidos">{t.apellidos}</Campo>
              <Campo label="RUT"><span className="mono">{formatearRut(t.rut)}</span></Campo>
              <Campo label="Fecha de nacimiento" icon={CalendarDays}>{fmt(t.nacimiento)}</Campo>
              <Campo label="Dirección" icon={MapPin}>{t.direccion}</Campo>
              <Campo label="Comuna">{t.comuna}</Campo>
            </div>
          </div>
          <div className="card">
            <div className="card-h"><h2>Contacto</h2></div>
            <div className="card-b grid">
              <Campo label="Correo" icon={Mail}>{t.email}</Campo>
              <Campo label="Teléfono" icon={Phone}><span className="mono">{t.telefono}</span></Campo>
              <Campo label="Supervisor directo" icon={Shield}>{t.supervisor}</Campo>
            </div>
          </div>
          <div className="card">
            <div className="card-h"><h2>Datos laborales</h2></div>
            <div className="card-b grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
              <Campo label="Cargo" icon={Briefcase}>{c.nombre}</Campo>
              <Campo label="Instalación" icon={Building2}>
                {i.nombre}
                {i.administrativa && <span className="badge b-vencido" style={{ marginLeft: 8, height: 18, fontSize: 10 }}>Oficina central</span>}
              </Campo>
              <Campo label="Fecha de ingreso">{fmt(t.ingreso)}</Campo>
              <Campo label="Fecha de término">{t.termino ? fmt(t.termino) : "Indefinido"}</Campo>
              <Campo label="Requiere OS-10">{c.os10 ? "Sí" : "No"}</Campo>
            </div>
          </div>
          <div className="card">
            <div className="card-h"><h2>Previsión y pago</h2>
              <span className="badge b-perm" style={{ marginLeft: "auto" }}>Dato sensible</span></div>
            <div className="card-b grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
              <Campo label="AFP" icon={PiggyBank}>{t.afp}</Campo>
              <Campo label="Salud" icon={HeartPulse}>{t.salud}</Campo>
              <Campo label="Banco" icon={Landmark}>{t.banco}</Campo>
              <Campo label="Tipo de cuenta">{t.tipoCuenta}</Campo>
              <Campo label="Número de cuenta">
                <span className="mono">{cuenta ?? "••••••••"}</span>
              </Campo>
              <Campo label="">
                {puede("personal.bancario") && !cuenta && (
                  <button className="btn btn--sm btn--quiet" onClick={revelar}>
                    <Eye size={13} /> Revelar
                  </button>
                )}
                {!puede("personal.bancario") && (
                  <span style={{ fontSize: 11.5, color: "var(--faint)" }}>Tu rol no permite ver este dato</span>
                )}
              </Campo>
            </div>
          </div>
          {t.observaciones && (
            <div className="card" style={{ gridColumn: "1/-1" }}>
              <div className="card-h"><h2>Observaciones</h2></div>
              <div className="card-b" style={{ fontSize: 13.5, color: "var(--muted)" }}>{t.observaciones}</div>
            </div>
          )}
        </div>
      )}

      {pendientes.length > 0 && (
        <SubirDocumentos
          trabajador={t} archivos={pendientes} aviso={aviso} tipoInicial={tipoObjetivo}
          cerrar={() => { setPendientes([]); setTipoObjetivo(null); }}
          terminado={async () => { setPendientes([]); setTipoObjetivo(null); await recargar(); }}
        />
      )}

      {/* FALLO ORIGINAL: estos cinco eventos estaban escritos a mano y eran
          idénticos para los 200 trabajadores, incluido "OS-10 renovada" para
          quien nunca tuvo una. Ahora se reconstruyen desde el versionado de
          documentos y la bitácora. */}
      {tab === "historial" && (
        <div className="card"><div className="card-b">
          {!historial ? <div className="sub">Reconstruyendo el historial…</div>
            : historial.length === 0
              ? <Empty icon={FileClock} title="Sin movimientos registrados" hint="Aún no hay documentos cargados ni ediciones de esta ficha." />
              : (
                <div className="tl">
                  {historial.map((h, k) => (
                    <div key={k} className={`tl-i ${h.destacado ? "red" : ""}`}>
                      <div style={{ fontWeight: 550, fontSize: 13.5 }}>{h.titulo}</div>
                      <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{h.detalle}</div>
                      <div className="mono" style={{ fontSize: 11, color: "var(--faint)", marginTop: 2 }}>
                        {new Date(h.fecha).toLocaleString("es-CL")}
                      </div>
                    </div>
                  ))}
                </div>
              )}
        </div></div>
      )}

      {editando && (
        <FormTrabajador trabajador={t} cerrar={() => setEditando(false)}
          terminado={async () => { setEditando(false); await recargar(); aviso("Ficha actualizada"); }} />
      )}
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   ORGANIZACIÓN Y ADMINISTRACIÓN
   ═══════════════════════════════════════════════════════════════════════ */

function Instalaciones({ ir, aviso, recargar }) {
  const [editando, setEditando] = useState(null); // objeto = editar, true = nueva
  const data = INSTALACIONES.map((i) => {
    const gente = TRABAJADORES.filter((t) => t.instalacionId === i.id && t.estado !== "Finiquitado");
    const ids = gente.map((g) => g.id);
    const docs = DOCUMENTOS.filter((d) => ids.includes(d.trabajadorId));
    const malos = docs.filter((d) => ["vencido", "hoy"].includes(estadoDoc(d))).length;
    return { ...i, dotacion: gente.length, docs: docs.length, malos, pct: docs.length ? Math.round(((docs.length - malos) / docs.length) * 100) : 100 };
  });
  return (
    <>
      <PageHead eyebrow="Organización" title={<>Instalaciones <span className="mark">bajo servicio</span></>}
        sub="Dotación asignada y cumplimiento documental de cada punto de servicio.">
        {puede("adm.config") && (
          <button className="btn btn--red" onClick={() => setEditando(true)}><Plus size={15} /> Nueva instalación</button>
        )}
      </PageHead>

      {editando && (
        <FormInstalacion instalacion={editando === true ? null : editando}
          cerrar={() => setEditando(null)}
          terminado={async () => { setEditando(null); await recargar(); aviso("Instalación guardada"); }} />
      )}
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(320px,1fr))" }}>
        {data.map((i) => (
          <div key={i.id} className="card" style={{
            padding: 18,
            ...(i.administrativa ? { boxShadow: "inset 0 0 0 1.5px var(--red)", background: "var(--red-tint)" } : {}),
          }}>
            <div style={{ display: "flex", gap: 11, alignItems: "flex-start" }}>
              <div style={{ width: 36, height: 36, borderRadius: 10, background: i.administrativa ? "var(--red)" : "var(--ink)", color: "#fff", display: "grid", placeItems: "center" }}>
                <Building2 size={17} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h2>{i.nombre}</h2>
                <div className="sub">{i.administrativa ? "Oficina administrativa" : i.cliente}</div>
              </div>
              {i.administrativa
                ? <span className="badge b-vencido">Oficina central</span>
                : <span className="badge b-perm">{i.turnos}</span>}
            </div>
            <div style={{ fontSize: 12.5, color: "var(--muted)", display: "flex", gap: 6, alignItems: "center", margin: "14px 0 4px" }}>
              <MapPin size={13} /> {i.direccion}, {i.comuna}
            </div>
            <div style={{ display: "flex", gap: 18, margin: "16px 0 12px" }}>
              <div><div className="mono" style={{ fontSize: 21, fontWeight: 600 }}>{i.dotacion}</div>
                <div style={{ fontSize: 11, color: "var(--faint)" }}>en dotación</div></div>
              <div><div className="mono" style={{ fontSize: 21, fontWeight: 600 }}>{i.docs}</div>
                <div style={{ fontSize: 11, color: "var(--faint)" }}>documentos</div></div>
              <div><div className="mono" style={{ fontSize: 21, fontWeight: 600, color: i.malos ? "var(--red)" : "inherit" }}>{i.malos}</div>
                <div style={{ fontSize: 11, color: "var(--faint)" }}>vencidos</div></div>
            </div>
            <div className="bar"><i className={i.pct < 85 ? "red" : ""} style={{ width: `${i.pct}%` }} /></div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 12 }}>
              <span style={{ fontSize: 12, color: "var(--muted)" }}>Cumplimiento <b className="mono">{i.pct}%</b></span>
              {puede("adm.config") && (
                <button className="btn btn--sm btn--quiet" style={{ marginLeft: "auto" }}
                  onClick={() => setEditando(i)}>Editar</button>
              )}
              <button className="btn btn--sm btn--quiet" style={{ marginLeft: puede("adm.config") ? 0 : "auto" }}
                onClick={() => ir("personal")}>
                Ver dotación <ChevronRight size={14} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function Cargos({ aviso, recargar }) {
  const [editando, setEditando] = useState(null);
  return (
    <>
      <PageHead eyebrow="Organización" title={<>Cargos y <span className="mark">perfiles</span></>}
        sub="Cada cargo define qué documentos son obligatorios para ejercerlo.">
        {puede("adm.config") && (
          <button className="btn btn--red" onClick={() => setEditando(true)}><Plus size={15} /> Nuevo cargo</button>
        )}
      </PageHead>

      {editando && (
        <FormCargo cargo={editando === true ? null : editando} cerrar={() => setEditando(null)}
          terminado={async () => { setEditando(null); await recargar(); aviso("Cargo guardado"); }} />
      )}
      <div className="card">
        <div className="tblwrap">
          <table className="tbl">
            <thead><tr><th>Cargo</th><th>Familia</th><th>Dotación</th><th>Requiere OS-10</th><th></th></tr></thead>
            <tbody>
              {CARGOS.map((c) => {
                const n = TRABAJADORES.filter((t) => t.cargoId === c.id && t.estado !== "Finiquitado").length;
                return (
                  <tr key={c.id} onClick={() => puede("adm.config") && setEditando(c)}
                    style={{ cursor: puede("adm.config") ? "pointer" : "default" }}>
                    <td><b style={{ fontWeight: 550 }}>{c.nombre}</b></td>
                    <td style={{ fontSize: 13, color: "var(--muted)" }}>{c.familia}</td>
                    <td className="mono">{n}</td>
                    <td>{c.os10 ? <span className="badge b-pronto">Obligatorio</span> : <span className="badge b-ok">No aplica</span>}</td>
                    <td><ChevronRight size={15} className="rowgo" /></td>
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

function Usuarios({ aviso, recargar }) {
  const [invitando, setInvitando] = useState(false);
  const [claveDe, setClaveDe] = useState(null);
  const [ocupado, setOcupado] = useState(null);

  /* FALLO ORIGINAL: el interruptor solo movía un useState local. Se veía el
     acceso suspendido, se recargaba la página y el usuario seguía entrando.
     Ahora se persiste; el servidor además impide dejar la instalación sin
     ningún administrador activo. */
  const alternar = async (u) => {
    setOcupado(u.id);
    try {
      const r = await api.editarUsuario(u.id, { activo: !u.activo });
      await recargar();
      aviso(r.activo ? `Acceso habilitado: ${u.nombre}` : `Acceso suspendido: ${u.nombre}`);
    } catch (e) { aviso(e.message); }
    setOcupado(null);
  };

  const cambiarRol = async (u, rolId) => {
    setOcupado(u.id);
    try {
      await api.editarUsuario(u.id, { rolId });
      await recargar();
      aviso(`Rol actualizado · se aplica en la próxima sesión de ${u.nombre}`);
    } catch (e) { aviso(e.message); }
    setOcupado(null);
  };

  return (
    <>
      <PageHead eyebrow="Administración" title={<>Usuarios del <span className="mark">sistema</span></>}
        sub="Quién entra a la plataforma. No confundir con la dotación operativa.">
        {puede("adm.usuarios") && (
          <button className="btn btn--red" onClick={() => setInvitando(true)}><Plus size={15} /> Invitar usuario</button>
        )}
      </PageHead>

      {invitando && (
        <FormUsuario aviso={aviso} cerrar={() => setInvitando(false)}
          terminado={async () => { await recargar(); }} />
      )}
      {claveDe && (
        <FormClaveUsuario usuario={claveDe} aviso={aviso} cerrar={() => setClaveDe(null)}
          terminado={async () => { await recargar(); }} />
      )}

      <div className="card">
        <div className="tblwrap">
          <table className="tbl">
            <thead><tr><th>Usuario</th><th>Rol</th><th>Último acceso</th><th>Acceso</th><th></th></tr></thead>
            <tbody>
              {USUARIOS.map((u) => (
                <tr key={u.id} style={{ cursor: "default" }}>
                  <td><div className="who"><div className={`av ${u.rol === "Administrador" ? "red" : "light"}`}>{u.nombre.split(" ").map((x) => x[0]).join("")}</div>
                    <div><b>{u.nombre}</b><span>{u.email}</span></div></div></td>
                  <td>
                    {puede("adm.usuarios") && ROLES.length ? (
                      <select className="input" style={{ width: "auto", height: 30, fontSize: 12.5 }}
                        value={ROLES.find((r) => r.nombre === u.rol)?.id ?? ""}
                        disabled={ocupado === u.id}
                        onChange={(e) => cambiarRol(u, e.target.value)}>
                        {ROLES.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
                      </select>
                    ) : <span className="badge b-perm">{u.rol}</span>}
                  </td>
                  <td className="mono" style={{ fontSize: 12.5, color: "var(--muted)" }}>{u.ultimo}</td>
                  <td>
                    <button className={`sw ${u.activo ? "on" : ""}`} aria-label={`Acceso de ${u.nombre}`}
                      disabled={!puede("adm.usuarios") || ocupado === u.id}
                      onClick={() => alternar(u)}>
                      <i />
                    </button>
                  </td>
                  <td style={{ textAlign: "right" }}>
                    {puede("adm.usuarios") && (
                      <button className="btn btn--sm btn--quiet" onClick={() => setClaveDe(u)}>Contraseña</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {USUARIOS.length === 0 && <Empty icon={UserCog} title="Sin usuarios" hint="Invita a la primera persona del equipo de RR.HH." />}
      </div>
    </>
  );
}

function Roles({ aviso, recargar }) {
  const [creando, setCreando] = useState(false);
  const [guardando, setGuardando] = useState(null);

  /* La matriz vive en el servidor. Se edita rol por rol: cada clic manda el
     conjunto completo de permisos de ese rol, de modo que dos administradores
     trabajando a la vez no pueden dejarla en un estado que ninguno quiso. */
  const alternar = async (rol, clave) => {
    if (rol.sistema) return aviso("El rol Administrador no puede perder permisos");
    const permisos = rol.permisos.includes(clave)
      ? rol.permisos.filter((c) => c !== clave)
      : [...rol.permisos, clave];
    setGuardando(rol.id + clave);
    try {
      await api.fijarPermisos(rol.id, permisos);
      await recargar();
    } catch (e) { aviso(e.message); }
    setGuardando(null);
  };

  if (!ROLES.length) {
    return (
      <>
        <PageHead eyebrow="Administración" title={<>Roles y <span className="mark">permisos</span></>} />
        <div className="card"><Empty icon={Shield} title="Sin acceso a la matriz"
          hint="Tu rol no incluye el permiso adm.roles, así que el servidor no envía esta información." /></div>
      </>
    );
  }

  return (
    <>
      <PageHead eyebrow="Administración" title={<>Roles y <span className="mark">permisos</span></>}
        sub="Control de acceso basado en roles. Cada permiso se valida en el servidor, no solo en pantalla.">
        <button className="btn btn--red" onClick={() => setCreando(true)}><Plus size={15} /> Nuevo rol</button>
      </PageHead>

      {creando && (
        <FormRol cerrar={() => setCreando(false)}
          terminado={async () => { setCreando(false); await recargar(); aviso("Rol creado"); }} />
      )}

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))", marginBottom: 16 }}>
        {ROLES.map((r) => (
          <div key={r.id} className="card" style={{ padding: 16 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <Shield size={16} style={{ color: r.sistema ? "var(--red)" : "var(--muted)" }} />
              <h2>{r.nombre}</h2>
              {r.sistema && <span className="badge b-perm" style={{ marginLeft: "auto" }}>Sistema</span>}
            </div>
            <div className="sub" style={{ marginTop: 7, minHeight: 36 }}>{r.descripcion ?? "Sin descripción"}</div>
            <div className="mono" style={{ fontSize: 12, color: "var(--faint)", marginTop: 6 }}>
              {r.usuarios} usuario(s) · {r.permisos.length} permiso(s)
            </div>
          </div>
        ))}
      </div>

      <div className="card">
        <div className="card-h"><div className="grow"><h2>Matriz de permisos</h2>
          <div className="sub">Haz clic en una celda para conceder o revocar. El cambio surte efecto en la próxima sesión del usuario.</div></div></div>
        <div className="tblwrap">
          <table className="tbl mtx">
            <thead><tr><th>Permiso</th>{ROLES.map((r) => <th key={r.id}>{r.nombre}</th>)}</tr></thead>
            <tbody>
              {GRUPOS_PERMISO.map((g) => (
                <React.Fragment key={g.grupo}>
                  <tr><td colSpan={ROLES.length + 1} style={{ background: "var(--surface-hover)", padding: "8px 14px" }}>
                    <span className="eyebrow">{g.grupo}</span></td></tr>
                  {g.claves.map((pc) => (
                    <tr key={pc.clave} style={{ cursor: "default" }}>
                      <td><b style={{ fontWeight: 500, fontSize: 13.5 }}>{pc.nombre}</b>
                        <div className="mono" style={{ fontSize: 11, color: "var(--faint)" }}>{pc.clave}</div></td>
                      {ROLES.map((r) => {
                        const tiene = r.permisos.includes(pc.clave);
                        return (
                          <td key={r.id}>
                            <button onClick={() => alternar(r, pc.clave)}
                              aria-label={`${pc.nombre} para ${r.nombre}`}
                              disabled={r.sistema || guardando === r.id + pc.clave}
                              style={{
                                width: 26, height: 26, borderRadius: 7,
                                cursor: r.sistema ? "not-allowed" : "pointer",
                                opacity: guardando === r.id + pc.clave ? .5 : 1,
                                border: tiene ? "1px solid var(--red)" : "1px solid var(--line)",
                                background: tiene ? "var(--red)" : "var(--paper)",
                                color: "#fff", display: "grid", placeItems: "center", transition: "all .14s",
                              }}>
                              {tiene ? <Check size={14} /> : null}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function Bitacora({ aviso }) {
  const [entidad, setEntidad] = useState("");
  const [q, setQ] = useState("");
  const [cargando, setCargando] = useState(false);
  const [, repintar] = useState(0);

  /* FALLO ORIGINAL: los chips eran ["Documentos","Personal","Alertas",
     "Seguridad","Sesión"] y se comparaban contra `b.entidad`, que la API
     rellena con el segundo segmento de la ruta auditada ("documentos",
     "personal", "usuarios"…). Ninguna etiqueta coincidía y todo filtro que no
     fuera "Todo" dejaba la pantalla vacía. Ahora los valores los envía el
     propio servidor junto con las filas, así que no pueden desalinearse. */
  const filtrar = useCallback(async (e, texto) => {
    setCargando(true);
    try {
      await recargarBitacora({ entidad: e || undefined, q: texto || undefined });
      repintar((n) => n + 1);
    } catch (err) { aviso(err.message); }
    setCargando(false);
  }, [aviso]);

  // Rebote: se consulta al servidor cuando el usuario deja de escribir.
  useEffect(() => {
    const id = setTimeout(() => filtrar(entidad, q), q ? 350 : 0);
    return () => clearTimeout(id);
  }, [entidad, q, filtrar]);

  const total = ENTIDADES_BITACORA.reduce((n, e) => n + e.n, 0);

  return (
    <>
      <PageHead eyebrow="Administración" title={<>Bitácora de <span className="mark">auditoría</span></>}
        sub="Registro inmutable de toda operación de escritura, con actor, IP y datos enviados.">
        <button className="btn"
          onClick={() => exportarCsv("/v1/bitacora/exportar", { entidad: entidad || undefined, q: q || undefined }, "bitacora")
            .catch((e) => aviso(e.message))}>
          <Download size={15} /> Exportar CSV
        </button>
      </PageHead>

      <div className="card">
        <div className="card-h" style={{ gap: 7, flexWrap: "wrap" }}>
          <button className={`chip ${entidad === "" ? "on" : ""}`} onClick={() => setEntidad("")}>
            Todo <span className="mono" style={{ opacity: .65 }}>{total}</span>
          </button>
          {ENTIDADES_BITACORA.map((e) => (
            <button key={e.entidad} className={`chip ${entidad === e.entidad ? "on" : ""}`}
              onClick={() => setEntidad(e.entidad)}>
              {ETIQUETA_ENTIDAD[e.entidad] ?? e.entidad} <span className="mono" style={{ opacity: .65 }}>{e.n}</span>
            </button>
          ))}
          <div style={{ position: "relative", flex: "1 1 200px", minWidth: 180, marginLeft: "auto" }}>
            <Search size={15} style={{ position: "absolute", left: 11, top: 10.5, color: "var(--faint)" }} />
            <input className="input" style={{ paddingLeft: 34 }} placeholder="Filtrar por acción o usuario…"
              value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        <div className="card-b">
          {cargando ? <div className="sub">Consultando…</div>
            : BITACORA.length === 0
              ? <Empty icon={ScrollText} title="Sin eventos" hint="No hay operaciones registradas con estos filtros." />
              : (
                <div className="tl">
                  {BITACORA.map((b) => (
                    <div key={b.id} className={`tl-i ${b.rojo ? "red" : ""}`}>
                      <div style={{ display: "flex", gap: 9, alignItems: "baseline", flexWrap: "wrap" }}>
                        <span style={{ fontSize: 13.5 }}>{b.frase}</span>
                        <span className="badge b-perm" style={{ marginLeft: "auto" }}>
                          {ETIQUETA_ENTIDAD[b.entidad] ?? b.entidad}
                        </span>
                      </div>
                      <div className="mono" style={{ fontSize: 11.5, color: "var(--faint)", marginTop: 2 }}>
                        {b.dia} {b.hora}{b.ip ? ` · ${b.ip}` : ""}
                      </div>
                    </div>
                  ))}
                </div>
              )}
        </div>
      </div>
    </>
  );
}

/** Nombres legibles para los segmentos de ruta que guarda la bitácora. Si
 *  aparece uno nuevo, el chip lo muestra tal cual en vez de esconderlo. */
const ETIQUETA_ENTIDAD = {
  documentos: "Documentos", personal: "Personal", usuarios: "Usuarios",
  roles: "Roles", instalaciones: "Instalaciones", cargos: "Cargos",
  "tipos-documento": "Tipos de documento", configuracion: "Configuración",
  alertas: "Alertas", auth: "Sesión",
};

function Config({ aviso, recargar }) {
  const [tab, setTab] = useState("documentos");
  const [empresa, setEmpresa] = useState(CONFIG.empresa ?? {});
  const [seg, setSeg] = useState(CONFIG.seguridad ?? {});
  const [tipoEnEdicion, setTipoEnEdicion] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [sucio, setSucio] = useState(false);
  const [subiendoLogo, setSubiendoLogo] = useState(false);

  const puedeEditar = puede("adm.config");

  const cargarLogo = async (file) => {
    if (!file) return;
    if (!["image/png", "image/jpeg"].includes(file.type)) return aviso("El logo debe ser PNG o JPG");
    if (file.size > 2_000_000) return aviso("El logo no puede pesar más de 2 MB");
    setSubiendoLogo(true);
    try {
      const b64 = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result).split(",", 2)[1]);
        r.onerror = () => rej(new Error("No se pudo leer el archivo"));
        r.readAsDataURL(file);
      });
      await api.subirLogo({ mime: file.type, base64: b64 });
      await recargar();
      aviso("Logo institucional guardado");
    } catch (e) { aviso(e.detail ?? e.message); }
    setSubiendoLogo(false);
  };

  /* FALLO ORIGINAL: los interruptores de seguridad y los datos de la empresa
     eran useState locales con valores escritos a mano ("6 instalaciones · 16
     trabajadores"). Se guardaban en la nada. Ahora viven en `tenants.config`. */
  const guardar = async (siguienteSeg = seg, siguienteEmpresa = empresa) => {
    setGuardando(true);
    try {
      const r = await api.guardarConfiguracion({ empresa: siguienteEmpresa, seguridad: siguienteSeg });
      Object.assign(CONFIG, r);
      setSucio(false);
      aviso("Configuración guardada");
    } catch (e) { aviso(e.message); }
    setGuardando(false);
  };

  const alternar = (k) => {
    const siguiente = { ...seg, [k]: !seg[k] };
    setSeg(siguiente);
    guardar(siguiente);
  };

  const resumen = CONFIG.resumen ?? {};

  return (
    <>
      <PageHead eyebrow="Configuración" title={<>Ajustes de la <span className="mark">plataforma</span></>}
        sub={`${CONFIG.empresa?.nombre ?? "ENGUARDIA SPA"} · ${resumen.instalaciones ?? 0} instalaciones · ${resumen.trabajadores ?? 0} trabajadores en dotación`} />
      <div className="tabs">
        {[["documentos", "Tipos de documento"], ["marca", "Identidad"], ["seguridad", "Seguridad"], ["almacenamiento", "Almacenamiento"]].map(([k, l]) => (
          <button key={k} className={`tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      {tipoEnEdicion && (
        <FormTipoDocumento tipo={tipoEnEdicion === true ? null : tipoEnEdicion}
          cerrar={() => setTipoEnEdicion(null)}
          terminado={async () => { setTipoEnEdicion(null); await recargar(); aviso("Tipo de documento guardado"); }} />
      )}

      {tab === "documentos" && (
        <div className="card">
          <div className="card-h"><div className="grow"><h2>Catálogo de tipos de documento</h2>
            <div className="sub">Define qué se exige, si vence y con cuánta anticipación se avisa.</div></div>
            {puedeEditar && (
              <button className="btn btn--sm btn--red" onClick={() => setTipoEnEdicion(true)}><Plus size={14} /> Nuevo tipo</button>
            )}</div>
          <div className="tblwrap">
            <table className="tbl">
              <thead><tr><th>Tipo</th><th>Clave</th><th>Categoría</th><th>¿Vence?</th><th>Crítico</th><th>Aviso anticipado</th><th>Instalaciones</th><th>En archivo</th></tr></thead>
              <tbody>
                {TIPOS_DOC.map((t) => (
                  <tr key={t.id} style={{ cursor: puedeEditar ? "pointer" : "default" }}
                    onClick={() => puedeEditar && setTipoEnEdicion(t)}>
                    <td><b style={{ fontWeight: 550 }}>{t.nombre}</b></td>
                    <td className="mono" style={{ fontSize: 12, color: "var(--faint)" }}>{t.clave}</td>
                    <td style={{ fontSize: 13, color: "var(--muted)" }}>{t.categoria}</td>
                    <td>{!t.vence
                      ? <span className="badge b-perm">Permanente</span>
                      : t.venceOpcional
                        ? <span className="badge b-activo">Renovable</span>
                        : <span className="badge b-pronto">Con vencimiento</span>}</td>
                    <td>{t.critico ? <span className="badge b-vencido">Crítico</span> : <span style={{ color: "var(--faint)" }}>—</span>}</td>
                    <td className="mono">{t.vence && t.diasAlerta.length ? `${t.diasAlerta.join(", ")} días` : "—"}</td>
                    <td>{t.instalacionesSolicitan?.length
                      ? <span className="badge b-pronto">{t.instalacionesSolicitan.length}</span>
                      : <span style={{ color: "var(--faint)" }}>Todas por cargo</span>}</td>
                    <td className="mono">{DOCUMENTOS.filter((d) => d.tipoId === t.id).length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "marca" && (
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))" }}>
          <div className="card">
            <div className="card-h"><h2>Paleta corporativa</h2></div>
            <div className="card-b">
              <div style={{ display: "flex", gap: 12 }}>
                {[["#D8232A", "Rojo ENGUARDIA", "Acción y riesgo"], ["#0B0B0C", "Negro", "Estructura"], ["#FFFFFF", "Blanco", "Lienzo"]].map(([hex, n, u]) => (
                  <div key={hex} style={{ flex: 1 }}>
                    <div style={{ height: 64, borderRadius: 10, background: hex, border: "1px solid var(--line)" }} />
                    <div style={{ fontWeight: 550, fontSize: 13, marginTop: 8 }}>{n}</div>
                    <div className="mono" style={{ fontSize: 11.5, color: "var(--faint)" }}>{hex}</div>
                    <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>{u}</div>
                  </div>
                ))}
              </div>
              <div className="sub" style={{ marginTop: 16 }}>
                Todos los estados se expresan con intensidad de rojo y grises neutros. No se introducen colores adicionales
                para no romper la línea gráfica ni la lectura de urgencia.
              </div>
            </div>
          </div>
          <div className="card">
            <div className="card-h"><div className="grow"><h2>Datos de la empresa</h2></div>
              {puedeEditar && sucio && (
                <button className="btn btn--sm btn--red" onClick={() => guardar()} disabled={guardando}>
                  {guardando ? "Guardando…" : "Guardar"}
                </button>
              )}</div>
            <div className="card-b grid">
              {[["nombre", "Razón social"], ["rut", "RUT"], ["giro", "Giro"], ["resolucionOs10", "Resolución OS-10"],
                ["representante", "Representante legal"], ["representanteRut", "RUT del representante"]].map(([k, l]) => (
                <div key={k} className="field">
                  <label>{l}</label>
                  <input className={`input ${/rut/i.test(k) ? "mono" : ""}`} value={empresa[k] ?? ""}
                    disabled={!puedeEditar}
                    onChange={(e) => { setEmpresa((x) => ({ ...x, [k]: e.target.value })); setSucio(true); }} />
                </div>
              ))}
            </div>
          </div>
          <div className="card">
            <div className="card-h"><div className="grow"><h2>Logo institucional</h2>
              <div className="sub">Va SIEMPRE en los documentos que genera la plataforma. PNG o JPG, máx. 2 MB.</div></div></div>
            <div className="card-b" style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <span className={`badge ${CONFIG.tieneLogo ? "b-activo" : "b-perm"}`}>
                {CONFIG.tieneLogo ? "Logo cargado" : "Sin logo"}
              </span>
              {puedeEditar && (
                <label className="btn btn--sm btn--red" style={{ cursor: "pointer" }}>
                  <Upload size={13} /> {subiendoLogo ? "Subiendo…" : CONFIG.tieneLogo ? "Reemplazar" : "Subir logo"}
                  <input type="file" accept="image/png,image/jpeg" style={{ display: "none" }} disabled={subiendoLogo}
                    onChange={(e) => { cargarLogo(e.target.files?.[0]); e.target.value = ""; }} />
                </label>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "almacenamiento" && <AlmacenamientoConfig aviso={aviso} />}

      {tab === "seguridad" && (
        <div className="card">
          <div className="card-h"><div className="grow"><h2>Políticas de acceso</h2>
            <div className="sub">Cada cambio se guarda al instante y queda en la bitácora.</div></div></div>
          <div className="card-b">
            {[
              ["restringirIp", "Restringir acceso por dirección IP", "Solo desde las redes declaradas por la empresa"],
              ["cerrarSesionInactiva", "Cerrar sesión tras 30 minutos inactiva", "Recomendado en equipos compartidos de la instalación"],
              ["auditarDescargas", "Registrar cada descarga en la bitácora", "Deja rastro de quién obtuvo cada archivo"],
            ].map(([k, t, d]) => (
              <div key={k} style={{ display: "flex", alignItems: "center", gap: 14, padding: "13px 0", borderBottom: "1px solid var(--line-2)" }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 550, fontSize: 13.5 }}>{t}</div>
                  <div className="sub">{d}</div>
                </div>
                <button className={`sw ${seg[k] ? "on" : ""}`} aria-label={t}
                  disabled={!puedeEditar || guardando}
                  onClick={() => alternar(k)}><i /></button>
              </div>
            ))}
            {/* Estas políticas quedan guardadas, pero solo `auditarDescargas`
                tiene efecto hoy. Decirlo aquí evita que alguien confíe en una
                restricción de IP que todavía nadie aplica. */}
            <div className="sub" style={{ marginTop: 16, display: "flex", gap: 8 }}>
              <AlertTriangle size={15} style={{ color: "var(--red)", flex: "0 0 auto", marginTop: 1 }} />
              <span>
                La restricción por IP queda registrada como decisión de la empresa, pero todavía no la aplica
                ningún control: falta la lista de redes autorizadas.
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   BUSCADOR GLOBAL (⌘K)
   ═══════════════════════════════════════════════════════════════════════ */

function Buscador({ cerrar, ir, verFicha, verDoc }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [datos, setDatos] = useState(null);
  const [buscando, setBuscando] = useState(false);
  const inputRef = useRef(null);
  useEffect(() => { inputRef.current?.focus(); }, []);

  /* FALLO ORIGINAL: filtraba en memoria sobre los arreglos ya cargados, así
     que solo encontraba dentro de las primeras 500 fichas y no toleraba ni
     tildes ni el RUT escrito con puntos. Ahora consulta `/v1/buscar`, que usa
     el índice tsvector con unaccent para personas y trigramas para el resto:
     "munoz" encuentra "Muñoz" y "12345678" encuentra "12.345.678-9". */
  useEffect(() => {
    if (!q.trim()) { setDatos(null); return; }
    let vigente = true;
    setBuscando(true);
    const id = setTimeout(async () => {
      try {
        const r = await api.buscar(q);
        if (vigente) setDatos(r);
      } catch { if (vigente) setDatos(null); }
      if (vigente) setBuscando(false);
    }, 220);
    return () => { vigente = false; clearTimeout(id); };
  }, [q]);

  const resultados = useMemo(() => {
    const R = [];
    if (!q.trim()) {
      R.push({ sec: "Ir a", items: [
        { icon: LayoutDashboard, t: "Panel de control", s: "Estado general", go: () => ir("panel") },
        { icon: Bell, t: "Alertas", s: "Vencimientos y documentación faltante", go: () => ir("alertas") },
        { icon: Users, t: "Personal", s: "Dotación completa", go: () => ir("personal") },
        { icon: FolderOpen, t: "Control documental", s: "Todo el archivo", go: () => ir("control") },
      ]});
      return R;
    }
    if (!datos) return R;

    if (datos.trabajadores?.length) R.push({ sec: "Trabajadores", items: datos.trabajadores.map((t) => ({
      icon: Users, t: `${t.nombres} ${t.apellidos}`,
      s: `${formatearRut(t.rut)} · ${t.cargo ?? "Sin cargo"} · ${t.instalacion ?? "Sin instalación"}`,
      go: () => verFicha(t.id),
    })) });

    if (datos.documentos?.length) R.push({ sec: "Documentos", items: datos.documentos.map((d) => ({
      icon: FileText, t: d.tipo,
      s: `${d.nombres} ${d.apellidos} · ${ETIQUETA_ESTADO_API[d.estado] ?? d.estado}`,
      // El panel lateral necesita el documento tal como lo tiene la pantalla;
      // si no está en el listado cargado, se va a la ficha del trabajador.
      go: () => { const local = DOCUMENTOS.find((x) => x.id === d.id); if (local) verDoc(local); else ir("control"); },
    })) });

    if (datos.instalaciones?.length) R.push({ sec: "Instalaciones", items: datos.instalaciones.map((i) => ({
      icon: Building2, t: i.nombre, s: `${i.cliente ?? "—"} · ${i.comuna ?? ""}`, go: () => ir("instalaciones"),
    })) });

    if (datos.cargos?.length) R.push({ sec: "Cargos", items: datos.cargos.map((c) => ({
      icon: Briefcase, t: c.nombre, s: c.familia ?? "—", go: () => ir("cargos"),
    })) });

    return R;
  }, [q, datos, ir, verFicha, verDoc]);

  const plano = resultados.flatMap((r) => r.items);
  useEffect(() => { setSel(0); }, [q]);

  const onKey = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, plano.length - 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
    if (e.key === "Enter" && plano[sel]) { plano[sel].go(); cerrar(); }
    if (e.key === "Escape") cerrar();
  };

  let idx = -1;
  return (
    <div className="cmd" onClick={cerrar}>
      <div className="cmd-panel" onClick={(e) => e.stopPropagation()}>
        <div className="cmd-in">
          <Search size={18} style={{ color: "var(--faint)" }} />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey}
            placeholder="Busca trabajadores, RUT, documentos, instalaciones o cargos…" />
          <kbd style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 10.5, border: "1px solid var(--line)", borderRadius: 5, padding: "2px 5px", color: "var(--faint)" }}>ESC</kbd>
        </div>
        <div className="cmd-list">
          {plano.length === 0 && (
            <div style={{ padding: "34px 20px", textAlign: "center", color: "var(--muted)", fontSize: 13.5 }}>
              {buscando
                ? "Buscando…"
                : <>Sin coincidencias para <b>{q}</b>. Prueba con el apellido o el RUT.</>}
            </div>
          )}
          {resultados.map((r) => (
            <div key={r.sec}>
              <div className="cmd-sec">{r.sec}</div>
              {r.items.map((it) => {
                idx++;
                const mine = idx;
                const Icon = it.icon;
                return (
                  <div key={mine} className={`cmd-item ${sel === mine ? "on" : ""}`}
                    onMouseEnter={() => setSel(mine)} onClick={() => { it.go(); cerrar(); }}>
                    <div className="av light" style={{ width: 28, height: 28, borderRadius: 8 }}><Icon size={14} /></div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <b style={{ display: "block" }}>{it.t}</b>
                      <span>{it.s}</span>
                    </div>
                    <ChevronRight size={15} className="go" style={{ opacity: sel === mine ? 1 : 0, color: "var(--faint)" }} />
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="cmd-foot">
          <span>↑↓ navegar</span><span>↵ abrir</span><span>esc cerrar</span>
          <span style={{ marginLeft: "auto" }}>Búsqueda unificada de ENGUARDIA</span>
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   SHELL
   ═══════════════════════════════════════════════════════════════════════ */

/* La navegación se construye en cada render: los contadores dependen de
   datos que llegan de la API después de montar la aplicación. */
const construirNav = (vencidos, trabajadores) => [
  { grupo: "Operación", items: [
    { id: "panel", label: "Panel", icon: LayoutDashboard },
    { id: "alertas", label: "Alertas", icon: Bell, count: vencidos },
    { id: "control", label: "Control documental", icon: FolderOpen },
    { id: "pronexo", label: "Pronexo", icon: CloudUpload, permiso: "pronexo.ver" },
  ]},
  { grupo: "Personal", items: [
    { id: "personal", label: "Trabajadores", icon: Users, count: trabajadores, mute: true },
    { id: "contratos", label: "Contratos", icon: FileText },
    { id: "anexos", label: "Anexos", icon: Paperclip },
    { id: "finiquitos", label: "Finiquitos", icon: FileX2 },
    { id: "liquidaciones", label: "Liquidaciones", icon: FileCheck2, permiso: "liq.ver" },
    { id: "certificados", label: "Certificados", icon: BadgeCheck },
  ]},
  { grupo: "Organización", items: [
    { id: "instalaciones", label: "Instalaciones", icon: Building2 },
    { id: "cargos", label: "Cargos", icon: Briefcase },
  ]},
  { grupo: "SGI y cumplimiento", items: [
    { id: "sgi", label: "Sistema de gestión", icon: FileCheck2, permiso: "sgi.ver" },
    { id: "auditorias", label: "Auditorías", icon: BadgeCheck, permiso: "audit.ver" },
    { id: "generador", label: "Generador", icon: FileText, permiso: "gen.ver" },
    { id: "reportes", label: "Reportes", icon: ScrollText, permiso: "reporte.ver" },
  ]},
  { grupo: "Administración", items: [
    { id: "usuarios", label: "Usuarios", icon: UserCog, permiso: "adm.usuarios" },
    { id: "roles", label: "Roles y permisos", icon: Shield, permiso: "adm.roles" },
    { id: "bitacora", label: "Bitácora", icon: ScrollText, permiso: "adm.bitacora" },
    { id: "config", label: "Configuración", icon: Settings, permiso: "adm.config" },
  ]},
]
  // El frontend solo oculta; la autorización la decide el servidor con
  // @Requiere(...). Un grupo que se queda sin elementos no se pinta.
  .map((g) => ({ ...g, items: g.items.filter((it) => !it.permiso || puede(it.permiso)) }))
  .filter((g) => g.items.length);

const TITULOS = {
  panel: "Panel", alertas: "Alertas", control: "Control documental", personal: "Personal",
  contratos: "Contratos", anexos: "Anexos", finiquitos: "Finiquitos", liquidaciones: "Liquidaciones",
  certificados: "Certificados", instalaciones: "Instalaciones", cargos: "Cargos",
  usuarios: "Usuarios", roles: "Roles y permisos", bitacora: "Bitácora", config: "Configuración",
  sgi: "Sistema de gestión", auditorias: "Auditorías",
  generador: "Generador", reportes: "Reportes", pronexo: "Pronexo",
};

/**
 * Acceso. Es la única pantalla que se ve sin sesión, así que carga la
 * identidad de la marca de golpe: bloque rojo sobre negro.
 */
function Acceso({ entrar, tema, alternarTema }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);

  const enviar = async (e) => {
    e?.preventDefault?.();
    setCargando(true); setError(null);
    try {
      await entrar(email, password);
    } catch (err) {
      setError(err.message);
      setCargando(false);
    }
  };

  return (
    <div style={{ height: "100vh", display: "grid", placeItems: "center", background: "var(--ink)", padding: 20, position: "relative" }}>
      {alternarTema && (
        <button className="btn btn--icon btn--quiet" onClick={alternarTema}
          aria-label={tema === "oscuro" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
          title={tema === "oscuro" ? "Modo claro" : "Modo oscuro"}
          style={{ position: "absolute", top: 18, right: 18, color: "rgba(255,255,255,.6)" }}>
          {tema === "oscuro" ? <Sun size={18} /> : <Moon size={18} />}
        </button>
      )}
      <div style={{ width: "min(400px,100%)" }}>
        <div className="logo" style={{ fontSize: 30, justifyContent: "center", marginBottom: 8, color: "#fff" }}>
          <span>EN</span><span>GUARDIA</span>
        </div>
        <div className="eyebrow" style={{ textAlign: "center", marginBottom: 26, color: "rgba(255,255,255,.4)" }}>
          Gestión de personal y control documental
        </div>

        <div className="card" style={{ padding: 24 }}>
          <div className="field" style={{ marginBottom: 14 }}>
            <label>Correo corporativo</label>
            <input className="input" type="email" autoFocus value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && enviar()}
              placeholder="nombre@ejemplo.cl" />
          </div>
          <div className="field" style={{ marginBottom: 18 }}>
            <label>Contraseña</label>
            <input className="input" type="password" value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && enviar()} />
          </div>

          {error && (
            <div style={{ background: "var(--red-tint)", color: "var(--red-text)", padding: 11, borderRadius: "var(--r-sm)", fontSize: 13, marginBottom: 14 }}>
              {error}
            </div>
          )}

          <button className="btn btn--red" style={{ width: "100%" }} onClick={enviar} disabled={cargando || !email || !password}>
            {cargando ? "Verificando…" : "Entrar"}
          </button>
        </div>

        <div style={{ textAlign: "center", marginTop: 18, fontSize: 12, color: "rgba(255,255,255,.35)" }}>
          ENGUARDIA SPA · uso exclusivo del personal autorizado
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [vista, setVista] = useState("panel");
  const [ficha, setFicha] = useState(null);
  const [doc, setDoc] = useState(null);
  const [buscador, setBuscador] = useState(false);
  const [nuevoTrabajador, setNuevoTrabajador] = useState(false);
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState(null);
  const [usuario, setUsuario] = useState(null);
  const [estadoCarga, setEstadoCarga] = useState("cargando"); // cargando | listo | acceso | error
  const [errorCarga, setErrorCarga] = useState(null);
  const [version, setVersion] = useState(0); // fuerza el repintado tras recargar
  const [tema, setTema] = useState(leerTemaGuardado);
  const contentRef = useRef(null);

  const alternarTema = useCallback(() => {
    setTema((t) => {
      const nuevo = t === "oscuro" ? "claro" : "oscuro";
      try { localStorage.setItem(CLAVE_TEMA, nuevo); } catch {}
      return nuevo;
    });
  }, []);

  const aviso = useCallback((t) => {
    setToast(t);
    setTimeout(() => setToast((x) => (x === t ? null : x)), 2600);
  }, []);

  /** Trae de nuevo todo el estado del servidor y repinta. */
  const recargar = useCallback(async () => {
    await cargarTodo();
    // `cargarTodo` puede haber refrescado el usuario (permisos incluidos): se
    // sincroniza el estado de React para que el pie y el menú no diverjan.
    setUsuario(sesion.usuario);
    setVersion((v) => v + 1);
  }, []);

  const entrar = useCallback(async (email, password) => {
    const r = await api.login(email, password);
    sesion.usuario = r.usuario;
    setUsuario(r.usuario);
    await cargarTodo();
    setEstadoCarga("listo");
    setVersion((v) => v + 1);
  }, []);

  const salir = useCallback(async () => {
    await api.logout().catch(() => {});
    sesion.usuario = null;
    setUsuario(null);
    setEstadoCarga("acceso");
  }, []);

  // Cualquier 401 posterior (sesión caducada mientras la app estaba abierta)
  // devuelve a la pantalla de acceso limpiamente, en vez de dejar el menú a
  // medias por falta de permisos.
  useEffect(() => {
    alPerderSesion(() => {
      setUsuario(null);
      setEstadoCarga((e) => (e === "listo" ? "acceso" : e));
    });
  }, []);

  // Mantiene viva la sesión mientras la pestaña esté abierta: cada llamada
  // renueva la cookie deslizante en el servidor. Sin esto, una pestaña quieta
  // caducaba "después de un rato" y `construirNav` escondía los módulos con
  // permiso. También se refresca al volver a la pestaña.
  useEffect(() => {
    if (estadoCarga !== "listo") return;
    const cada = setInterval(() => { refrescarSesion(); }, 10 * 60_000);
    const alVolver = () => { if (document.visibilityState === "visible") refrescarSesion(); };
    document.addEventListener("visibilitychange", alVolver);
    return () => { clearInterval(cada); document.removeEventListener("visibilitychange", alVolver); };
  }, [estadoCarga]);

  // Al abrir, se intenta usar la cookie de sesión existente. Si expiró, la
  // API responde 401 y se muestra el acceso, sin pantallas intermedias raras.
  useEffect(() => {
    (async () => {
      try {
        await cargarTodo();
        setUsuario(sesion.usuario);
        setEstadoCarga("listo");
        // `construirNav` se memoiza sobre `version`: sin este incremento, el
        // menú se quedaba con lo calculado ANTES de que `cargarTodo` trajera
        // los permisos, y al recargar con la cookie viva faltaban SGI y
        // Administración. `entrar()` ya lo hacía; la ruta de recarga no.
        setVersion((v) => v + 1);
      } catch (e) {
        if (e.code === "sesion_expirada" || e.code === "sin_sesion") setEstadoCarga("acceso");
        else { setErrorCarga(e.message); setEstadoCarga("error"); }
      }
    })();
  }, []);

  // `filtroEstado`: cuando un cuadro de alerta manda a "control" con un estado
  // puntual (p.ej. "vencido"), se lo pasamos como estado inicial del filtro.
  // Se limpia en toda navegación que no lo pida explícitamente, para que un
  // clic en el menú lateral no arrastre el filtro de la última alerta.
  const [filtroEstado, setFiltroEstado] = useState(null);
  const ir = useCallback((v, extra) => {
    setVista(v); setFiltroEstado(extra?.estado ?? null); setFicha(null); setMenu(false);
    contentRef.current?.scrollTo(0, 0);
  }, []);
  const verFicha = useCallback((id) => { setVista("personal"); setFicha(id); setDoc(null); contentRef.current?.scrollTo(0, 0); }, []);
  const verDoc = useCallback((d) => setDoc(d), []);

  useEffect(() => {
    const h = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setBuscador(true); }
      if (e.key === "Escape") { setBuscador(false); setDoc(null); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const VENCIDOS = useMemo(
    () => DOCUMENTOS.filter((d) => ["vencido", "hoy"].includes(estadoDoc(d))).length,
    [version],
  );
  // `usuario` en las dependencias: `construirNav` filtra por `puede(...)`, que
  // lee `sesion.usuario`; cuando pasa de null a cargado, el menú se rehace.
  const NAV = useMemo(() => construirNav(VENCIDOS, TRABAJADORES.length), [VENCIDOS, version, usuario]);

  // "listo" pero sin usuario en memoria = sesión perdida sin que el handler
  // alcanzara a cambiar el estado. Se muestra el acceso igualmente, nunca el
  // panel con medio menú.
  if (estadoCarga === "acceso" || (estadoCarga === "listo" && !sesion.usuario))
    return (<><style>{CSS}</style><div className="eg" data-theme={tema === "oscuro" ? "dark" : undefined} style={{ display: "block" }}><Acceso entrar={entrar} tema={tema} alternarTema={alternarTema} /></div></>);

  if (estadoCarga !== "listo") return (
    <>
      <style>{CSS}</style>
      <div className="eg" data-theme={tema === "oscuro" ? "dark" : undefined} style={{ height: "100vh", display: "grid", placeItems: "center" }}>
        <div style={{ textAlign: "center" }}>
          <div className="logo" style={{ fontSize: 26, justifyContent: "center", marginBottom: 14 }}>
            <span>EN</span><span>GUARDIA</span>
          </div>
          {estadoCarga === "error" ? (
            <>
              <div style={{ color: "var(--red)", fontWeight: 600, marginBottom: 6 }}>No se pudo conectar con el servidor</div>
              <div className="sub" style={{ maxWidth: 380 }}>{errorCarga}</div>
              <button className="btn btn--red btn--sm" style={{ marginTop: 16 }} onClick={() => location.reload()}>
                <RotateCcw size={14} /> Reintentar
              </button>
            </>
          ) : (
            <div className="sub">Cargando la operación…</div>
          )}
        </div>
      </div>
    </>
  );

  const docsProps = { verDoc, verFicha, aviso };
  const vistas = {
    panel: <Panel ir={ir} verDoc={verDoc} verFicha={verFicha} aviso={aviso}
      nuevoTrabajador={() => setNuevoTrabajador(true)} />,
    alertas: <Alertas verDoc={verDoc} verFicha={verFicha} aviso={aviso} recargar={recargar} />,
    control: <Documentos eyebrow="Control documental" titulo={<>Archivo <span className="mark">completo</span></>}
      sub="Todos los documentos de la dotación, con estado calculado en tiempo real."
      estadoInicial={filtroEstado ?? "todos"} {...docsProps} />,
    contratos: <Documentos eyebrow="Contractual" titulo={<>Contratos de <span className="mark">trabajo</span></>}
      sub="Contrato vigente de cada trabajador y su versionado." tipos={["contrato"]} {...docsProps} />,
    anexos: <Documentos eyebrow="Contractual" titulo={<>Anexos de <span className="mark">contrato</span></>}
      sub="Anexos de vinculación, traslados y modificaciones de jornada, cargo o instalación." tipos={["anexo", "anexo_vinculacion", "anexo_traslado"]} {...docsProps} />,
    finiquitos: <Documentos eyebrow="Contractual" titulo={<>Finiquitos</>}
      sub="Término de relación laboral y documentación asociada (dictamen 1315)." tipos={["finiquito", "dictamen_1315"]} {...docsProps} />,
    liquidaciones: <Liquidaciones aviso={aviso} />,
    certificados: <Documentos eyebrow="Acreditación" titulo={<>Certificados y <span className="mark">credenciales</span></>}
      sub="OS-10, exámenes ocupacionales, reentrenamiento, antecedentes, salud, licencia de conducir y manipulación de alimentos."
      tipos={["os10", "examenes", "reentrena", "antecedentes", "salud", "psico", "mutual", "licencia_conducir", "manip_alimentos"]} {...docsProps} />,
    personal: <Personal verFicha={verFicha} aviso={aviso} recargar={recargar} />,
    instalaciones: <Instalaciones ir={ir} aviso={aviso} recargar={recargar} />,
    cargos: <Cargos aviso={aviso} recargar={recargar} />,
    usuarios: <Usuarios aviso={aviso} recargar={recargar} />,
    roles: <Roles aviso={aviso} recargar={recargar} />,
    bitacora: <Bitacora aviso={aviso} />,
    config: <Config aviso={aviso} recargar={recargar} />,
    sgi: <SistemaGestion aviso={aviso} />,
    auditorias: <Auditorias aviso={aviso} />,
    generador: <Generador aviso={aviso} />,
    reportes: <Reportes aviso={aviso} />,
    pronexo: <Pronexo aviso={aviso} />,
  };

  return (
    <>
      <style>{CSS}</style>
      <div className="eg" data-theme={tema === "oscuro" ? "dark" : undefined} style={{ height: "100vh" }}>
        {menu && <div className="scrim" style={{ zIndex: 55 }} onClick={() => setMenu(false)} />}
        <aside className={`sidebar ${menu ? "open" : ""}`}>
          <div className="brand">
            <div>
              <div className="logo"><span>EN</span><span>GUARDIA</span></div>
              <small>Gestión de personal</small>
            </div>
          </div>
          <nav className="nav">
            {NAV.map((g) => (
              <div key={g.grupo}>
                <div className="nav-label">{g.grupo}</div>
                {g.items.map((it) => {
                  const Icon = it.icon;
                  return (
                    <button key={it.id} className={`nav-item ${vista === it.id ? "on" : ""}`} onClick={() => ir(it.id)}>
                      <Icon size={16} />
                      {it.label}
                      {it.count ? <span className={`count ${it.mute ? "mute" : ""}`}>{it.count}</span> : null}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
          <div className="side-foot">
            <div className="av red">{(usuario?.nombre ?? "?").split(" ").map((x) => x[0]).slice(0, 2).join("")}</div>
            <div className="who">
              <b>{usuario?.nombre ?? "Sesión activa"}</b>
              <span>{usuario?.rol ?? ""}</span>
            </div>
            <button className="btn btn--icon btn--quiet" style={{ color: "rgba(255,255,255,.5)" }}
              onClick={salir} aria-label="Cerrar sesión" title="Cerrar sesión"><LogOut size={16} /></button>
          </div>
        </aside>

        <div className="main">
          <header className="topbar">
            <button className="btn btn--icon btn--quiet burger" onClick={() => setMenu(true)} aria-label="Menú"><Menu size={18} /></button>
            <button className="searchbtn" onClick={() => setBuscador(true)}>
              <Search size={15} />
              <span style={{ fontSize: 13.5 }}>Buscar trabajadores, RUT, documentos…</span>
              <kbd>⌘K</kbd>
            </button>
            <div style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
              <button className={`badge ${VENCIDOS ? "b-vencido" : "b-ok"}`} style={{ height: 26, border: 0, cursor: "pointer" }}
                onClick={() => ir("control", { estado: "vencido_hoy" })}>
                <AlertTriangle size={12} /> {VENCIDOS} vencidos
              </button>
              <button className="btn btn--icon btn--quiet" onClick={alternarTema}
                aria-label={tema === "oscuro" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
                title={tema === "oscuro" ? "Modo claro" : "Modo oscuro"}>
                {tema === "oscuro" ? <Sun size={17} /> : <Moon size={17} />}
              </button>
              <button className="btn btn--icon btn--quiet" onClick={() => ir("alertas")} aria-label="Alertas"><Bell size={17} /></button>
              {puede("personal.crear") && (
                <button className="btn btn--red btn--sm" onClick={() => setNuevoTrabajador(true)}>
                  <Plus size={14} /> Nuevo trabajador
                </button>
              )}
            </div>
          </header>

          <main className="content" ref={contentRef}>
            <div className="content-in" key={`${ficha ? `f${ficha}` : vista}-${version}`}>
              {ficha
                ? <Ficha id={ficha} volver={() => setFicha(null)} verDoc={verDoc} aviso={aviso} recargar={recargar} />
                : vistas[vista]}
            </div>
          </main>
        </div>

        {doc && <DocDrawer doc={doc} cerrar={() => setDoc(null)} verFicha={verFicha} aviso={aviso} recargar={recargar} />}
        {nuevoTrabajador && (
          <FormTrabajador cerrar={() => setNuevoTrabajador(false)}
            terminado={async () => { setNuevoTrabajador(false); await recargar(); aviso("Ficha creada"); ir("personal"); }} />
        )}
        {buscador && <Buscador cerrar={() => setBuscador(false)} ir={ir} verFicha={verFicha} verDoc={verDoc} />}
        {toast && <div className="toast"><CheckCircle2 size={16} style={{ color: "#fff" }} /> {toast}</div>}
      </div>
    </>
  );
}
