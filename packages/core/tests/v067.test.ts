import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const lib = read('../../../apps/desktop/src-tauri/src/lib.rs');

/** Extrai uma lista de strings `const NOME: &[&str] = &[ ... ];` do Rust. */
function rustStringList(name: string): string[] {
  const start = lib.indexOf(`const ${name}`);
  expect(start, `const ${name} não encontrada`).toBeGreaterThan(-1);
  const end = lib.indexOf('];', start);
  return [...lib.slice(start, end).matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

describe('0.6.7 — tela vazia após atualizar: limpeza nativa do cache', () => {
  it('limpeza roda antes de qualquer janela, com marcador de versão', () => {
    const run = lib.slice(lib.indexOf('pub fn run()'));
    expect(run.indexOf('prepare_webview_for_current_version()'))
      .toBeLessThan(run.indexOf('tauri::Builder::default()'));
    expect(lib).toContain('VERSION_MARKER_FILE');
    expect(lib).toContain('env!("CARGO_PKG_VERSION")');
    // Marcador só é gravado se a limpeza concluir (senão tenta de novo).
    expect(lib).toContain('if all_ok');
  });

  it('conhece o perfil do WebView de Windows, macOS e Linux', () => {
    expect(lib).toContain('EBWebView'); // WebView2
    expect(lib).toContain('LOCALAPPDATA');
    expect(lib).toContain('"WebKit"'); // WKWebView
    expect(lib).toContain('XDG_DATA_HOME'); // WebKitGTK
    expect(lib).toContain('XDG_CACHE_HOME');
  });

  it('cache e livros nunca se misturam nas listas', () => {
    const cache = rustStringList('WEBVIEW_CACHE_DIRS');
    const protectedDirs = rustStringList('WEBVIEW_PROTECTED_DIRS');
    for (const dir of protectedDirs) expect(cache).not.toContain(dir);
    expect(cache).toContain('Service Worker');
    expect(cache).toContain('Cache');
    expect(protectedDirs).toContain('Local Storage');
    expect(protectedDirs).toContain('IndexedDB');
    expect(protectedDirs).toContain('localstorage');
  });

  it('simulação: perfil com cache da versão anterior abre com os livros', () => {
    const cacheDirs = rustStringList('WEBVIEW_CACHE_DIRS');
    const protectedDirs = rustStringList('WEBVIEW_PROTECTED_DIRS');
    // Réplica fiel de clear_webview_caches_in (mesmas listas do Rust).
    const clear = (root: string, depth: number): boolean => {
      if (depth === 0 || !existsSync(root)) return true;
      let ok = true;
      for (const name of readdirSync(root)) {
        const path = join(root, name);
        if (!statSync(path).isDirectory()) continue;
        if (protectedDirs.includes(name)) continue;
        if (cacheDirs.includes(name)) { rmSync(path, { recursive: true, force: true }); continue; }
        if (!clear(path, depth - 1)) ok = false;
      }
      return ok;
    };

    const base = mkdtempSync(join(tmpdir(), 'scriptor-perfil-'));
    try {
      // Perfil WebView2 como o do Felipe na 0.6.6: livros no
      // localStorage, index antigo no cache e service worker ativo.
      const profile = join(base, 'EBWebView', 'Default');
      const books = join(profile, 'Local Storage', 'leveldb');
      mkdirSync(books, { recursive: true });
      writeFileSync(join(books, '000003.log'), 'scriptor-state-v1: AIG — Órfãos do Mundo');
      mkdirSync(join(profile, 'IndexedDB'), { recursive: true });
      writeFileSync(join(profile, 'IndexedDB', 'dados'), 'livros');
      for (const dir of ['Cache', 'Code Cache', 'GPUCache', 'Service Worker']) {
        mkdirSync(join(profile, dir), { recursive: true });
        writeFileSync(join(profile, dir, 'index-antigo'), 'versão anterior');
      }

      expect(clear(join(base, 'EBWebView'), 5)).toBe(true);

      // Biblioteca abre: livros intactos, cache antigo fora do caminho.
      expect(readFileSync(join(books, '000003.log'), 'utf8')).toContain('AIG');
      expect(existsSync(join(profile, 'IndexedDB', 'dados'))).toBe(true);
      for (const dir of ['Cache', 'Code Cache', 'GPUCache', 'Service Worker']) {
        expect(existsSync(join(profile, dir))).toBe(false);
      }
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('service worker antigo nas cascas recarrega uma vez já limpo', () => {
    const main = read('../../../apps/web/src/main.tsx');
    expect(main).toContain('scriptor-sw-cleaned');
    expect(main).toContain('hadController');
    const html = read('../../../apps/web/index.html');
    expect(html).toContain('scriptor-recover-tried');
  });

  it('instalador de atualização continua fora de Downloads (desde a 0.6.6)', () => {
    const download = lib.slice(lib.indexOf('async fn download_update'), lib.indexOf('fn decode_base64'));
    expect(download).toContain('updates_dir(&app)');
    expect(download).not.toContain('download_dir()');
  });
});
