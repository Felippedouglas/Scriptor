# Scriptor Desktop

Casca Tauri v2 do Scriptor para Windows, Linux e macOS, a partir do
núcleo em `packages/core`.

- Configuração em `src-tauri/tauri.conf.json`: o build web
  (`apps/web/dist`) é gerado antes da compilação
  (`beforeBuildCommand`) e embutido no aplicativo.
- Instaladores: Windows NSIS (`.exe`, instalação por usuário, em
  português), Linux AppImage e `.deb`, macOS `.dmg` — compilados no
  GitHub Actions (`.github/workflows/release.yml`, job `desktop`, um
  runner por sistema) e publicados na release.
- Compilar localmente exige Rust estável e as dependências do Tauri de
  cada sistema: `npm run tauri -- build` nesta pasta (ou
  `npm run tauri -- build` na raiz do repositório).
- Ícones em `src-tauri/icons/`, gerados da arte em `icons/icon.png` com
  `npx tauri icon`.
