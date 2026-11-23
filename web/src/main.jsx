import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';

// Tras un despliegue los archivos con hash cambian: una pestaña abierta con la versión anterior falla al cargar un módulo.
// Se recarga una sola vez (la marca evita un bucle si el fallo es otro).
window.addEventListener("vite:preloadError", (e) => {
  e.preventDefault();
  try { if (sessionStorage.getItem("eg:recarga-modulo")) return; sessionStorage.setItem("eg:recarga-modulo", "1"); } catch { /* sin almacenamiento */ }
  location.reload();
});

createRoot(document.getElementById('root')).render(
  <React.StrictMode><App /></React.StrictMode>,
);
