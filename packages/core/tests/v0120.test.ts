import { describe, expect, it } from 'vitest';
import { createProject, uid, type Project } from '../src/types';
import { BOOK_PAGES, createBookPage, pageTemplate, tocEntries, tocHtml } from '../src/pages';
import { bookSections, exportHtml } from '../src/export';
import { exportMarkdown, exportTxt, orderedNodes } from '../src/text';
import { parseBackup, serializeBackup } from '../src/backup';
import {
  glossaryMarkdown, povReport, promiseReport, publishChecklist, relationshipMap,
  scenesWithoutGoal, tensionCurve, wordDiff, writingCalendar,
} from '../src/extras';
import { APP_VERSION } from '../src/updates';
import { readFileSync } from 'node:fs';

function book(): Project {
  const p = createProject('Livro Teste', 'Autora', [], 'romance-classico');
  return p;
}

describe('0.12.0 páginas do livro', () => {
  it('versão é 0.12.0', () => {
    expect(APP_VERSION).toBe('0.12.5');
  });

  it('páginas de abertura entram antes e as de encerramento depois', () => {
    const p = book();
    const ded = createBookPage(p, 'dedicatoria', uid);
    const sobre = createBookPage(p, 'sobre-o-autor', uid);
    const nodes = orderedNodes([...p.nodes, sobre, ded]);
    expect(nodes[0].id).toBe(ded.id);
    expect(nodes[nodes.length - 1].id).toBe(sobre.id);
    expect(ded.type).toBe('page');
    expect(ded.content).toContain('Para [nome]');
  });

  it('modelos usam título e autor do livro e são editáveis (HTML simples)', () => {
    const p = book();
    expect(pageTemplate('folha-de-rosto', p)).toContain('Livro Teste');
    expect(pageTemplate('folha-de-rosto', p)).toContain('Autora');
    expect(pageTemplate('contracapa', p)).toContain('Livro Teste');
    expect(BOOK_PAGES.map((x) => x.label)).toContain('Sumário');
    expect(BOOK_PAGES.map((x) => x.label)).toContain('Sobre o autor');
  });

  it('sumário é gerado da estrutura, sem ele mesmo nem a folha de rosto', () => {
    const p = book();
    const sumario = createBookPage(p, 'sumario', uid);
    const folha = createBookPage(p, 'folha-de-rosto', uid);
    const ded = createBookPage(p, 'dedicatoria', uid);
    const proj = { ...p, nodes: [...p.nodes, sumario, folha, ded] };
    const titles = tocEntries(proj).map((e) => e.title);
    expect(titles).toContain('Dedicatória');
    expect(titles).toContain('Capítulo 1');
    expect(titles).not.toContain('Sumário');
    expect(titles).not.toContain('Folha de rosto');
    expect(tocHtml(proj)).toContain('Capítulo 1');
  });

  it('páginas saem nas exportações na ordem da estrutura, com sumário gerado', () => {
    const p = book();
    const ded = createBookPage(p, 'dedicatoria', uid);
    const sumario = createBookPage(p, 'sumario', uid);
    const proj = { ...p, nodes: [...p.nodes, ded, sumario] };
    const sections = bookSections(proj);
    expect(sections[0].node.title).toBe('Dedicatória');
    const html = exportHtml(proj);
    // 0.12.5: página do livro sem o rótulo impresso, só o conteúdo;
    // "Dedicatória" só aparece como entrada do sumário gerado.
    expect(html).not.toContain('<h2 class="chapter">Dedicatória</h2>');
    expect(html).not.toContain('<h2 class="chapter">Sumário</h2>');
    expect(html.indexOf('Dedicatória')).toBeLessThan(html.indexOf('Prólogo'));
    expect(html).toContain('Capítulo 1'); // dentro do sumário gerado
    expect(exportTxt(proj)).not.toContain('DEDICATÓRIA');
    expect(exportMarkdown(proj)).not.toContain('### Sumário');
  });

  it('backup preserva páginas e campos novos; backup antigo importa', () => {
    const p = book();
    const ded = createBookPage(p, 'dedicatoria', uid);
    const scene = p.nodes.find((n) => n.type === 'scene')!;
    const proj: Project = {
      ...p,
      nodes: [...p.nodes.map((n) => n.id === scene.id
        ? { ...n, pov: 'Auren', tension: 4, goal: 'Fugir', conflict: 'Guarda', outcome: 'Escapa' } : n), ded],
      promises: [{ id: 'pr1', title: 'A chave', plantedSceneId: scene.id }],
      glossary: [{ id: 'g1', term: 'AIG', definition: 'Anomalia' }],
      research: [{ id: 'r1', title: 'Fonte', url: 'https://exemplo.com' }],
    };
    const back = parseBackup(serializeBackup(proj));
    expect(back.nodes.find((n) => n.type === 'page')?.pageKind).toBe('dedicatoria');
    expect(back.nodes.find((n) => n.id === scene.id)?.pov).toBe('Auren');
    expect(back.nodes.find((n) => n.id === scene.id)?.tension).toBe(4);
    expect(back.promises?.[0].title).toBe('A chave');
    expect(back.glossary?.[0].term).toBe('AIG');
    expect(back.research?.[0].url).toBe('https://exemplo.com');
  });
});

describe('0.12.0 ferramentas novas', () => {
  it('POV: equilíbrio, sequência e cenas sem narrador', () => {
    const p = book();
    const scenes = p.nodes.filter((n) => n.type === 'scene');
    const proj = { ...p, nodes: p.nodes.map((n) => n.id === scenes[0].id || n.id === scenes[1].id ? { ...n, pov: 'Auren' } : n) };
    const report = povReport(proj);
    expect(report.stats[0].pov).toBe('Auren');
    expect(report.stats[0].longestRun).toBe(2);
    expect(report.withoutPov).toBeGreaterThan(0);
  });

  it('curva de tensão e cenas sem objetivo', () => {
    const p = book();
    const scenes = p.nodes.filter((n) => n.type === 'scene');
    const proj = { ...p, nodes: p.nodes.map((n, i) => n.type === 'scene' ? { ...n, tension: i % 2 ? 1 : 5 } : n) };
    const curve = tensionCurve(proj);
    expect(curve.rated).toBe(scenes.length);
    expect(scenesWithoutGoal(proj).length).toBe(scenes.length);
  });

  it('plantios: espera sem recompensa', () => {
    const p = book();
    const first = p.nodes.find((n) => n.type === 'scene')!;
    const proj = { ...p, promises: [{ id: 'x', title: 'Segredo', plantedSceneId: first.id }] };
    const [status] = promiseReport(proj);
    expect(status.plantedTitle).toBe(first.title);
    expect(status.scenesWaiting).toBeGreaterThan(0);
  });

  it('relacionamentos por co-aparição e isolados', () => {
    const p = book();
    const scene = p.nodes.find((n) => n.type === 'scene')!;
    const proj: Project = {
      ...p,
      nodes: p.nodes.map((n) => n.id === scene.id ? { ...n, content: '<p>Auren e Lian conversam.</p>' } : n),
      cards: [
        { id: 'c1', type: 'personagem', title: 'Auren', body: '', linkedSceneIds: [], updatedAt: '' },
        { id: 'c2', type: 'personagem', title: 'Lian', body: '', linkedSceneIds: [], updatedAt: '' },
        { id: 'c3', type: 'personagem', title: 'Nara', body: '', linkedSceneIds: [], updatedAt: '' },
      ],
    };
    const map = relationshipMap(proj);
    expect(map.pairs[0]).toMatchObject({ a: 'Auren', b: 'Lian', scenesTogether: 1 });
    expect(map.isolated).toContain('Nara');
  });

  it('diff de palavras marca entradas e saídas', () => {
    const parts = wordDiff('o gato preto dormiu', 'o gato branco dormiu bem');
    expect(parts.some((x) => x.kind === 'removed' && x.text.includes('preto'))).toBe(true);
    expect(parts.some((x) => x.kind === 'added' && x.text.includes('branco'))).toBe(true);
    expect(parts.some((x) => x.kind === 'same')).toBe(true);
  });

  it('calendário de escrita cobre 17 semanas com níveis', () => {
    const p = book();
    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const days = writingCalendar({ ...p, writingDays: [{ date: iso, words: 2000 }] }, 17, today);
    expect(days).toHaveLength(119);
    expect(days[days.length - 1].level).toBe(4);
  });

  it('lista de publicação reflete páginas e pendências', () => {
    const p = book();
    const checks = publishChecklist(p);
    expect(checks.find((c) => c.label === 'Nome do autor')?.done).toBe(true);
    expect(checks.find((c) => c.label === 'Sumário')?.done).toBe(false);
    const withPage = { ...p, nodes: [...p.nodes, createBookPage(p, 'sumario', uid)] };
    expect(publishChecklist(withPage).find((c) => c.label === 'Sumário')?.done).toBe(true);
  });

  it('glossário exportável em markdown ordenado', () => {
    const p = { ...book(), glossary: [
      { id: '2', term: 'Zeta', definition: 'z' },
      { id: '1', term: 'Alfa', definition: 'a' },
    ] };
    const md = glossaryMarkdown(p);
    expect(md.indexOf('Alfa')).toBeLessThan(md.indexOf('Zeta'));
  });

  it('configurações mobile: opções ocupam a largura toda', () => {
    const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
    expect(css).toContain('.settings-row-stacked .segmented');
    expect(css).not.toContain('margin-left: 50px');
  });
});
