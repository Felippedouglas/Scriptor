import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@scriptor/core';
import '@scriptor/core/styles.css';

// App nativo (Capacitor edge-to-edge): marca o html antes da primeira
// pintura para o CSS reservar a área da barra de status/gestos.
const capacitor = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
if (capacitor?.isNativePlatform?.()) {
  document.documentElement.classList.add('native-app');
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// PWA: uso offline após a primeira visita (apenas em produção).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
  });
}
