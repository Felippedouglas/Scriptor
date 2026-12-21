import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createReviewMark, findReviewRange, normalizeReviewMarks, pendingReviewMarks, stripReviewMarks } from '../src/review';
import { parseBackup, prepareImportedProject, serializeBackup } from '../src/backup';
import { createProject } from '../src/types';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const app = read('../src/ui/App.tsx');
const css = read('../src/styles.css');

describe('0.7.0 — marcações de revisão', () => {
  const text = 'A amostra não parecia perigosa. A amostra foi guardada. Fim.';

  it('cria marcação com trecho e contexto; seleção vazia não marca', () => {
    const start = text.indexOf('não parecia');
    const mark = createReviewMark('cena1', text, start, start + 'não parecia perigosa'.length, 'rever ritmo');
    expect(mark?.quote).toBe('não parecia perigosa');
    expect(mark?.prefix).toContain('A amostra ');
    expect(mark?.note).toBe('rever ritmo');
    expect(createReviewMark('cena1', text, 1, 2)).toBeNull(); // só espaço
  });

  it('reencontra o trecho certo entre repetições e após edição antes dele', () => {
    const second = text.lastIndexOf('A amostra');
    const mark = createReviewMark('cena1', text, second, second + 'A amostra'.length)!;
    expect(findReviewRange(text, mark)).toEqual([second, second + 9]);
    const edited = 'Prólogo novo. ' + text;
    expect(findReviewRange(edited, mark)).toEqual([second + 14, second + 23]);
    expect(findReviewRange('texto sem o trecho', mark)).toBeNull();
  });

  it('destaque visual nunca entra no texto salvo/exportado', () => {
    const html = '<p>A <mark class="review-mark" data-mark-id="x">amostra</mark> chegou.</p>';
    expect(stripReviewMarks(html)).toBe('<p>A amostra chegou.</p>');
    expect(app).toContain('stripReviewMarks(editorRef.current.innerHTML)');
  });

  it('persiste no backup, importa backup antigo sem marcações e remapeia cena', () => {
    const project = createProject('Livro');
    const sceneId = project.nodes.find((n) => n.type === 'scene')!.id;
    project.reviewMarks = [createReviewMark(sceneId, 'um dois três', 3, 7)!];
    const restored = parseBackup(serializeBackup(project));
    expect(restored.reviewMarks).toHaveLength(1);
    expect(restored.reviewMarks?.[0].quote).toBe('dois');

    const old = JSON.parse(serializeBackup(project));
    delete old.project.reviewMarks;
    expect(parseBackup(JSON.stringify(old)).reviewMarks).toEqual([]);

    const imported = prepareImportedProject(restored, new Set([project.id]));
    expect(imported.reviewMarks?.[0].sceneId).toBe(imported.nodes.find((n) => n.type === 'scene')!.id);
    expect(normalizeReviewMarks([{ lixo: true }, null])).toEqual([]);
  });

  it('pendentes em ordem de leitura, resolvidas fora da lista', () => {
    const project = createProject('Livro');
    const sceneId = project.nodes.find((n) => n.type === 'scene')!.id;
    const a = createReviewMark(sceneId, 'um dois três quatro', 8, 12)!;
    const b = createReviewMark(sceneId, 'um dois três quatro', 0, 2)!;
    const c = { ...createReviewMark(sceneId, 'um dois três quatro', 3, 7)!, resolvedAt: new Date().toISOString() };
    project.reviewMarks = [a, b, c];
    expect(pendingReviewMarks(project).map((m) => m.quote)).toEqual(['um', 'três']);
  });

  it('UX: selecionar marca, lista navega anterior/próxima, resolve e remove', () => {
    expect(app).toContain('Marcar para revisão');
    expect(app).toContain('selection-bar');
    expect(app).toContain("key: 'revisao'");
    expect(app).toContain('stepMark(-1)');
    expect(app).toContain('stepMark(1)');
    expect(app).toContain('Resolver marcação');
    expect(app).toContain('Remover marcação');
    expect(css).toContain('mark.review-mark');
  });
});

describe('0.7.0 — layout', () => {
  it('biblioteca: SCRIPTOR à esquerda e ações à direita, igual no mobile', () => {
    expect(app).toContain('library-topbar');
    expect(css).toContain('.library-topbar');
    expect(css).toContain('justify-content: space-between');
    expect(css).not.toContain('.library-actions { width: 100%; }');
  });

  it('botões redondos são círculos, ferramentas centralizadas', () => {
    expect(css).toContain('aspect-ratio: 1');
    expect(css).toContain('.index-card .count-badge, .index-card .index-chevron { align-self: center; }');
  });

  it('configurações em grupos e foco mobile com área segura', () => {
    expect(app).toContain('settings-group');
    expect(css).toContain('.settings-group');
    expect(css).toContain('.focus-mode .format-strip');
    expect(css).toContain('padding-top: calc(6px + var(--safe-top))');
    expect(css).toContain('scrollbar-gutter: stable');
    expect(app).toContain('tooltip-end');
  });
});
