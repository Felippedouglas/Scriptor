import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { normalizeState } from '../src/storage';
import { emptyState } from '../src/types';

const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const tauri = readFileSync(
  new URL('../../../apps/desktop/src-tauri/tauri.conf.json', import.meta.url), 'utf8');

describe('próxima versão — biblioteca, conta e título da janela', () => {
  it('biblioteca sem texto de descrição abaixo do título', () => {
    expect(app).not.toContain('library-desc');
    expect(css).not.toContain('.library-desc');
  });

  it('e-mail longo encurta com reticências e não sobrepõe o Sair', () => {
    expect(app).toContain('account-email');
    expect(css).toContain('.account-email { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }');
    expect(css).toContain('.account-sync { display: block; }');
  });

  it('janela do app de computador chama só Scriptor', () => {
    expect(JSON.parse(tauri).app.windows[0].title).toBe('Scriptor');
  });
});

describe('próxima versão — tutorial de primeiro acesso', () => {
  it('mostra as principais ferramentas com Pular e Não exibir novamente', () => {
    expect(app).toContain('TUTORIAL_STEPS');
    expect(app).toContain('Não exibir novamente');
    expect(app).toContain('>Pular</button>');
    expect(app).toContain('Ver tutorial');
  });

  it('primeiro acesso vê; quem já tem livros ou dispensou, não', () => {
    expect(emptyState().tutorialSeen).toBe(false);
    expect(normalizeState({ version: 1, theme: 'dark', projects: [] }).tutorialSeen).toBe(false);
    expect(normalizeState({
      version: 1, theme: 'dark',
      projects: [{ id: 'a', title: 'Livro' }],
    }).tutorialSeen).toBe(true);
    expect(normalizeState({
      version: 1, theme: 'dark', projects: [], tutorialSeen: true,
    }).tutorialSeen).toBe(true);
    expect(normalizeState({
      version: 1, theme: 'dark', projects: [], tutorialSeen: false,
    }).tutorialSeen).toBe(false);
  });
});

import { parseBackup, prepareImportedProject, serializeBackup } from '../src/backup';
import { parseBlocks, pdfSafeText } from '../src/export';
import { descendantsOf, sanitizeSceneHtml, searchReplaceInHtml } from '../src/text';
import { createProject } from '../src/types';

describe('auditoria 1.0.0 — segurança e perda de dados', () => {
  it('backup malicioso não executa script nem capa externa', () => {
    const p = createProject('Livro');
    p.coverDataUrl = 'javascript:alert(1)' as never;
    p.nodes[1].content = '<p onclick="alert(1)">oi</p><script>alert(2)</script>'
      + '<img src=x onerror="alert(3)"><p style="text-align:center;color:red">centro</p>';
    const imported = parseBackup(serializeBackup(p));
    expect(imported.coverDataUrl).toBeNull();
    expect(imported.nodes[1].content).not.toContain('script');
    expect(imported.nodes[1].content).not.toContain('onclick');
    expect(imported.nodes[1].content).not.toContain('onerror');
    expect(imported.nodes[1].content).toContain('text-align:center');
  });

  it('sanitização mantém formatação do editor', () => {
    expect(sanitizeSceneHtml('<p><strong>a</strong> <em>b</em></p><hr>'))
      .toBe('<p><strong>a</strong> <em>b</em></p><hr>');
  });

  it('reimportar o próprio backup preserva versões e lixeira', () => {
    const p = createProject('Livro');
    p.versions = [{
      id: 'v1', label: 'Antes', createdAt: p.createdAt,
      data: { ...structuredClone(p), versions: [] },
    }];
    p.trash = [{
      id: 't1', kind: 'ficha', label: 'Ficha', deletedAt: p.createdAt,
      payload: { id: 'c1', type: 'nota', title: 'Ficha', body: '', linkedSceneIds: [], updatedAt: p.createdAt },
    }];
    const imported = prepareImportedProject(p, new Set([p.id]));
    expect(imported.versions).toHaveLength(1);
    expect(imported.trash).toHaveLength(1);
    expect(imported.versions[0].data.id).toBe(imported.id);
  });

  it('exportação não perde div/li colados e PDF aceita emoji', () => {
    const blocks = parseBlocks('<div>um</div><ul><li>dois</li></ul><p>três</p>');
    expect(blocks.map((b) => b.runs.map((r) => r.text).join(''))).toEqual(['um', 'dois', 'três']);
    expect(pdfSafeText('oi 😀 → fim')).toBe('oi  -> fim');
  });

  it('buscar e substituir não injeta markup nem quebra entidade', () => {
    const r = searchReplaceInHtml('<p>peixe &amp; sal</p>', '&', '<b>e</b>');
    expect(r.count).toBe(1);
    expect(r.html).toBe('<p>peixe &lt;b&gt;e&lt;/b&gt; sal</p>');
  });

  it('ciclo de parentId não trava a estrutura', () => {
    const nodes = [
      { id: 'a', parentId: 'b', type: 'chapter', title: 'A', content: '', status: 'rascunho', order: 0 },
      { id: 'b', parentId: 'a', type: 'chapter', title: 'B', content: '', status: 'rascunho', order: 0 },
    ] as never[];
    expect(descendantsOf(nodes, 'a')).toHaveLength(1);
  });
});
