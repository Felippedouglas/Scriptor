import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { normalizeState } from '../src/storage';
import { imageSize } from '../src/export';
import { blobToBase64 } from '../src/files';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('0.6.6 — tela vazia após atualizar no computador', () => {
  it('service worker nunca registra na casca desktop (Tauri) nem no APK', () => {
    const main = read('../../../apps/web/src/main.tsx');
    expect(main).toContain('desktopShell');
    expect(main).toContain('if (native || desktopShell)');
    expect(main).toContain('caches.delete');
  });

  it('vigia de abertura mostra recuperação em vez de tela vazia', () => {
    const html = read('../../../apps/web/index.html');
    expect(html).toContain('scriptor-recover');
    expect(html).toContain('Os livros salvos não foram apagados');
  });

  it('dados de versão antiga são completados, sem descartar livros', () => {
    const state = normalizeState({
      version: 1,
      theme: 'dark',
      projects: [
        { id: 'a', title: 'Livro antigo' },
        { title: 'sem id' },
        null,
        { id: 'b', title: 'Completo', settings: { font: 'Arial', fontSize: 20, indent: 'grande' }, nodes: [{ id: 'n' }] },
      ],
    });
    expect(state.projects.map((p) => p.id)).toEqual(['a', 'b']);
    expect(state.projects[0].settings).toEqual({ font: 'Georgia', fontSize: 18, indent: 'medio' });
    expect(state.projects[0].nodes).toEqual([]);
    expect(state.projects[1].settings.font).toBe('Arial');
    expect(normalizeState(null).projects).toEqual([]);
    expect(normalizeState({ projects: 'lixo' }).projects).toEqual([]);
  });
});

describe('0.6.6 — atualização sem poluir Downloads', () => {
  it('desktop baixa o instalador para o cache do aplicativo e limpa ao abrir', () => {
    const lib = read('../../../apps/desktop/src-tauri/src/lib.rs');
    expect(lib).toContain('app_cache_dir');
    expect(lib).toContain('clear_updates_dir(app.handle())');
    const download = lib.slice(lib.indexOf('async fn download_update'), lib.indexOf('fn decode_base64'));
    expect(download).not.toContain('download_dir()');
  });
});

describe('0.6.6 — capa nas exportações', () => {
  it('PDF desenha a capa ocupando a página inteira (sem faixas)', () => {
    const exp = read('../src/export.ts');
    expect(exp).toContain('Math.max(PAGE_W / image.width, PAGE_H / image.height)');
  });

  it('lê dimensões reais de PNG e JPEG para o DOCX não deformar', () => {
    const png = new Uint8Array(24);
    png.set([0x89, 0x50, 0x4e, 0x47]);
    new DataView(png.buffer).setUint32(16, 1280);
    new DataView(png.buffer).setUint32(20, 1920);
    expect(imageSize(png)).toEqual({ width: 1280, height: 1920 });
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0x07, 0x80, 0x05, 0x00]);
    expect(imageSize(jpeg)).toEqual({ width: 1280, height: 1920 });
    expect(imageSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe('0.6.6 — exportar com espera e abrir o arquivo', () => {
  it('interface mostra espera travada e opção de abrir ao concluir', () => {
    const app = read('../src/ui/App.tsx');
    expect(app).toContain('Exportando em ${label}');
    expect(app).toContain('Abrir arquivo');
    expect(app).toContain('saveExportedFile');
  });

  it('desktop e Android têm comandos de salvar/abrir exportado', () => {
    const lib = read('../../../apps/desktop/src-tauri/src/lib.rs');
    expect(lib).toContain('fn save_export_file');
    expect(lib).toContain('fn open_export_file');
    const plugin = read('../../../apps/mobile/android/app/src/main/java/app/scriptor/estudio/ScriptorUpdatePlugin.java');
    expect(plugin).toContain('public void saveExport');
    expect(plugin).toContain('public void openExport');
  });

  it('blob vira base64 íntegro', async () => {
    const blob = new Blob([new Uint8Array([0, 1, 2, 250, 251, 252])]);
    expect(await blobToBase64(blob)).toBe(btoa('\x00\x01\x02\xfa\xfb\xfc'));
  });
});

describe('0.6.6 — ordem na biblioteca', () => {
  it('Novo livro vem antes de configurações/avatar', () => {
    const app = read('../src/ui/App.tsx');
    const actions = app.slice(app.indexOf('library-actions'));
    expect(actions.indexOf('Novo livro')).toBeLessThan(actions.indexOf('Configurações e conta'));
  });
});
