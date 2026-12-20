import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@scriptor/core';
import '@scriptor/core/styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// PWA: uso offline após a primeira visita (apenas em produção).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
