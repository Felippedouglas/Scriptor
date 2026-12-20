# Scriptor Web

Site/PWA instalável do Scriptor, a partir do núcleo em `packages/core`.

- `npm run dev` sobe o ambiente de desenvolvimento (Vite);
  `npm run build` gera a versão de produção em `dist/`.
- A base dos assets é relativa (`./`) por padrão, para o mesmo build
  funcionar na raiz de um site, no ZIP da release e dentro das cascas
  Tauri/Capacitor. O GitHub Pages usa `VITE_BASE=/Scriptor/`
  (workflow `.github/workflows/pages.yml`).
- Manifest e service worker usam caminhos relativos, então a instalação
  como aplicativo e o uso offline funcionam também sob subpath.
