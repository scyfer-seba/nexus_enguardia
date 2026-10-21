import React, { useState } from 'react';
import { api } from './api.js';

/**
 * Pantalla de comprobación end-to-end. No es parte del producto: existe para
 * verificar en treinta segundos que base de datos, RLS, sesión, permisos y
 * almacenamiento están bien conectados antes de integrar la interfaz.
 */
export default function ProbarApi() {
  const [email, setEmail] = useState('admin@ejemplo.cl');
  const [password, setPassword] = useState('Enguardia2026');
  const [sesion, setSesion] = useState(null);
  const [docs, setDocs] = useState([]);
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);

  const correr = async (fn) => {
    setError(null); setCargando(true);
    try { await fn(); } catch (e) { setError(`${e.code ?? 'error'}: ${e.message}`); }
    setCargando(false);
  };

  const entrar = () => correr(async () => setSesion((await api.login(email, password)).usuario));
  const listar = () => correr(async () => setDocs((await api.documentos({ estado: 'VENCIDO', limite: 10 })).filas));
  const descargar = (id) => correr(async () => window.open((await api.descarga(id)).url, '_blank'));

  const S = { font: '14px Inter, system-ui, sans-serif', color: '#161618' };

  return (
    <div style={{ ...S, maxWidth: 760, margin: '48px auto', padding: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: 'Barlow Condensed, sans-serif', fontWeight: 700, fontSize: 22, textTransform: 'uppercase' }}>
        <span>EN</span><span style={{ background: '#D8232A', color: '#fff', padding: '0 6px' }}>GUARDIA</span>
        <span style={{ fontSize: 12, letterSpacing: '.14em', color: '#9C9CA5', marginLeft: 8 }}>COMPROBACIÓN DE API</span>
      </div>

      <ol style={{ lineHeight: 2, color: '#67676F', marginTop: 24 }}>
        <li>
          Iniciar sesión —{' '}
          <input value={email} onChange={(e) => setEmail(e.target.value)} style={{ padding: 6, width: 230 }} />{' '}
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} style={{ padding: 6, width: 140 }} />{' '}
          <button onClick={entrar} disabled={cargando} style={btn}>Entrar</button>
          {sesion && <b style={{ color: '#161618' }}> ✓ {sesion.nombre} · {sesion.rol} · {sesion.permisos.length} permisos</b>}
        </li>
        <li>
          Listar documentos vencidos del tenant —{' '}
          <button onClick={listar} disabled={!sesion || cargando} style={btn}>Consultar</button>
          {docs.length > 0 && <b style={{ color: '#161618' }}> ✓ {docs.length} resultados</b>}
        </li>
      </ol>

      {error && <p style={{ background: '#FDECEC', color: '#B0151C', padding: 12, borderRadius: 10 }}>{error}</p>}

      {docs.map((d) => (
        <div key={d.id} style={{ border: '1px solid #E6E6E9', borderRadius: 12, padding: 14, marginBottom: 10, display: 'flex', gap: 12, alignItems: 'center' }}>
          <div style={{ flex: 1 }}>
            <b>{d.tipo.nombre}</b>
            <div style={{ fontSize: 12, color: '#9C9CA5' }}>
              {d.trabajador.nombres} {d.trabajador.apellidos} · {d.trabajador.rut} · {d.estado} ({d.diasRestantes} d)
            </div>
          </div>
          <button onClick={() => descargar(d.id)} style={btn}>Descarga firmada</button>
        </div>
      ))}

      <p style={{ fontSize: 12.5, color: '#9C9CA5', marginTop: 28 }}>
        La descarga falla con 404 en los documentos de la semilla: el registro existe pero el archivo
        no está en MinIO. Sube uno desde la aplicación para probar el flujo completo.
      </p>
    </div>
  );
}

const btn = { padding: '6px 12px', border: '1px solid #E6E6E9', borderRadius: 8, background: '#fff', cursor: 'pointer', font: 'inherit' };
