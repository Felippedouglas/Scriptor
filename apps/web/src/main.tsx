import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@scriptor/core';
import '@scriptor/core/styles.css';

const capacitor = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
let native = false;
try { native = Boolean(capacitor?.isNativePlatform?.()); } catch { native = false; }
if (native) document.documentElement.classList.add('native-app');

/* Nunca tela em branco: falha ao abrir mostra aviso e recarregar. */
class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.error('Scriptor:', error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="library"><div className="empty">
        <h1>Scriptor</h1>
        <p className="muted">Algo falhou ao abrir. Os livros salvos não foram apagados.</p>
        <button className="btn primary" onClick={() => window.location.reload()}>Tentar novamente</button>
      </div></main>
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><ErrorBoundary><App /></ErrorBoundary></StrictMode>,
);

// Service worker só na web: dentro do APK ele pode servir versão
// antiga/em branco por cima dos arquivos instalados.
if ('serviceWorker' in navigator) {
  if (native) {
    void navigator.serviceWorker.getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => undefined);
  } else if (import.meta.env.PROD) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
    });
  }
}
