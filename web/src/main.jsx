import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import ProbarApi from './ProbarApi.jsx';

// La plataforma abre en /. Con /?api se abre la pantalla de comprobación que
// habla con el backend real (login, listado y descarga firmada).
const conApi = new URLSearchParams(location.search).has('api');

createRoot(document.getElementById('root')).render(
  <React.StrictMode>{conApi ? <ProbarApi /> : <App />}</React.StrictMode>,
);
