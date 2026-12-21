import { describe, expect, it } from 'vitest';
import { createProject } from '../src/types';
import { parseBackup, prepareImportedProject, serializeBackup } from '../src/backup';
import {
  countOccurrences,
  countWords,
  exportMarkdown,
  exportTxt,
  htmlToMarkdown,
  orderedNodes,
  replaceInProject,
  searchReplaceInHtml,
} from '../src/text';

function sampleProject() {
  const p = createProject('Livro de Teste', 'Autora');
  p.coverDataUrl = 'data:image/png;base64,AAAA';
  const scene = p.nodes.find((n) => n.type === 'scene')!;
  scene.content = '<p>O <strong>mar</strong> estava calmo. O mar, outra vez.</p><blockquote>Nota $& literal</blockquote><hr>';
  return p;
}

describe('contagem de palavras', () => {
  it('conta texto puro e HTML', () => {
    expect(countWords('um dois três')).toBe(3);
    expect(countWords('<p>um <em>dois</em></p><p>três</p>')).toBe(3);
    expect(countWords('')).toBe(0);
    expect(countWords('<p></p>')).toBe(0);
  });
});

describe('backup JSON', () => {
  it('exporta e importa preservando capa e texto', () => {
    const p = sampleProject();
    const restored = parseBackup(serializeBackup(p));
    expect(restored.title).toBe('Livro de Teste');
    expect(restored.coverDataUrl).toBe(p.coverDataUrl);
    expect(restored.nodes.find((n) => n.type === 'scene')?.content).toContain('mar');
  });

  it('rejeita arquivo inválido e versão desconhecida', () => {
    expect(() => parseBackup('não é json')).toThrow();
    expect(() => parseBackup('{"format":"outro","version":1}')).toThrow();
    expect(() => parseBackup('{"format":"scriptor-backup","version":99,"project":{}}')).toThrow();
  });

  it('importação com id repetido gera ids novos', () => {
    const p = sampleProject();
    const imported = prepareImportedProject(p, new Set([p.id]));
    expect(imported.id).not.toBe(p.id);
    expect(imported.title).toContain('(importado)');
    const scene = imported.nodes.find((n) => n.type === 'scene')!;
    const chapter = imported.nodes.find((n) => n.type === 'chapter')!;
    expect(scene.parentId).toBe(chapter.id);
  });
});

describe('buscar e substituir', () => {
  it('não toca nas tags e trata a substituição como literal', () => {
    const { html, count } = searchReplaceInHtml('<p title="mar">mar e mar</p>', 'mar', '$&');
    expect(count).toBe(2);
    expect(html).toBe('<p title="mar">$&amp; e $&amp;</p>'); // literal e escapado, sem injetar markup
  });

  it('conta e substitui no projeto inteiro', () => {
    const p = sampleProject();
    expect(countOccurrences(p, 'mar')).toBe(2);
    const { project, count } = replaceInProject(p, 'mar', 'oceano');
    expect(count).toBe(2);
    expect(countOccurrences(project, 'oceano')).toBe(2);
  });
});

describe('exportação de texto', () => {
  it('TXT e Markdown incluem título, capítulo e cena', () => {
    const p = sampleProject();
    expect(exportTxt(p)).toContain('CAPÍTULO 1');
    expect(exportTxt(p)).toContain('O mar estava calmo');
    const md = exportMarkdown(p);
    expect(md).toContain('# Livro de Teste');
    expect(md).toContain('**mar**');
    expect(md).toContain('> Nota');
  });

  it('htmlToMarkdown converte citação e separador', () => {
    expect(htmlToMarkdown('<blockquote>oi</blockquote><hr><p>fim</p>')).toContain('> oi');
    expect(htmlToMarkdown('<p>a</p><hr>')).toContain('---');
  });

  it('orderedNodes mantém pai antes dos filhos', () => {
    const p = sampleProject();
    const ordered = orderedNodes([...p.nodes].reverse());
    expect(ordered[0].type).toBe('chapter');
    expect(ordered[1].type).toBe('scene');
  });
});
