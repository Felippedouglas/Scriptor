import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@scriptor/core';
import '@scriptor/core/styles.css';

const capacitor = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
let native = false;
try { native = Boolean(capacitor?.isNativePlatform?.()); } catch { native = false; }
if (native) document.documentElement.classList.add('native-app');
// Casca desktop (Tauri) também é aplicativo instalado, não site.
const desktopShell = Boolean(
  (window as { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown }).__TAURI__ ??
  (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__,
);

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

// Service worker só na web: dentro do APK e do aplicativo de
// computador ele guarda a versão anterior e, depois de atualizar,
// serve a página antiga apontando para arquivos que não existem
// mais — tela vazia ao abrir. Nas cascas instaladas, desregistra e
// apaga os caches (os livros ficam no armazenamento local, intactos).
if ('serviceWorker' in navigator) {
  if (native || desktopShell) {
    void navigator.serviceWorker.getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => undefined);
    if ('caches' in window) {
      void caches.keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .catch(() => undefined);
    }
  } else if (import.meta.env.PROD) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
    });
  }
}
