import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  characterInterviewTemplate, corkboard, deadlinePlan, generateNames, nameVariants,
  normalizeTags, outlineDocument, parseTags, pendingMarks, plotThreads, readability, styleCheck,
} from '../src/features';
import { createProject, type Project } from '../src/types';
import { parseBackup, serializeBackup } from '../src/backup';

const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');

function book(): Project {
  const p = createProject('Teste', 'Autor', [], 'em-branco');
  p.nodes = [
    { id: 'cap1', parentId: null, type: 'chapter', title: 'Capítulo 1', content: '', status: 'rascunho', order: 0 },
    {
      id: 's1', parentId: 'cap1', type: 'scene', title: 'Chegada', status: 'rascunho', order: 0,
      notes: 'Auren chega à cidade.', tags: ['mistério', 'passado'],
      content: '<p>Auren viu Lian e Lianne na estação. Ele andou rapidamente e foi levado pela multidão. [pesquisar o nome da estação]</p>',
    },
    {
      id: 's2', parentId: 'cap1', type: 'scene', title: 'Encontro', status: 'ideia', order: 1,
      tags: ['mistério'], content: '<p>Lian sorriu. O coração disparado dela parecia não parar. XXX</p>',
    },
  ];
  p.settings.bookGoal = 1000;
  return p;
}

describe('0.11.0 — 10 ferramentas novas', () => {
  it('quadro de cenas com sinopse, capítulo e etiquetas', () => {
    const cards = corkboard(book());
    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject({ title: 'Chegada', chapterTitle: 'Capítulo 1', synopsis: 'Auren chega à cidade.' });
    expect(cards[0].tags).toEqual(['mistério', 'passado']);
  });

  it('linhas narrativas agrupam cenas por etiqueta', () => {
    const threads = plotThreads(book());
    expect(threads[0]).toMatchObject({ tag: 'mistério', sceneIds: ['s1', 's2'] });
    expect(parseTags(' romance, mistério; romance ')).toEqual(['romance', 'mistério']);
    expect(normalizeTags(['a', 'A', 3, ' b '])).toEqual(['a', 'b']);
  });

  it('pendências no texto são encontradas com contexto', () => {
    const marks = pendingMarks(book());
    expect(marks.map((m) => m.mark)).toContain('[pesquisar o nome da estação]');
    expect(marks.map((m) => m.mark)).toContain('XXX');
  });

  it('grafias parecidas de nomes são apontadas', () => {
    const variants = nameVariants(book());
    expect(variants.some((v) => [v.a, v.b].sort().join() === 'Lian,Lianne')).toBe(true);
  });

  it('estilo: -mente, passiva, filtro e clichê', () => {
    const findings = Object.fromEntries(styleCheck(book()).map((f) => [f.kind, f.count]));
    expect(findings.mente).toBeGreaterThanOrEqual(1);
    expect(findings.passiva).toBeGreaterThanOrEqual(1);
    expect(findings.filtro).toBeGreaterThanOrEqual(1);
    expect(findings.cliche).toBe(1);
  });

  it('legibilidade e páginas de manuscrito', () => {
    const read = readability(book());
    expect(read.words).toBeGreaterThan(10);
    expect(read.pages).toBe(1);
    expect(read.score).toBeGreaterThanOrEqual(0);
  });

  it('prazo calcula palavras por dia e sobrevive ao backup', () => {
    const p = book();
    p.settings.deadline = '2027-01-10';
    const plan = deadlinePlan(p, '2027-01-10', '2027-01-01');
    expect(plan?.daysLeft).toBe(9);
    expect(plan!.wordsPerDay).toBeGreaterThan(0);
    const restored = parseBackup(serializeBackup(p));
    expect(restored.settings.deadline).toBe('2027-01-10');
    expect(restored.nodes.find((n) => n.id === 's1')?.tags).toEqual(['mistério', 'passado']);
  });

  it('gerador de nomes por estilo, sem repetir', () => {
    let seed = 0.123;
    const random = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    for (const style of ['fantasia', 'ficcao', 'realista', 'lugar'] as const) {
      const names = generateNames(style, 10, random);
      expect(names).toHaveLength(10);
      expect(new Set(names).size).toBe(10);
    }
  });

  it('entrevista do personagem tem perguntas úteis', () => {
    const template = characterInterviewTemplate('Lian');
    expect(template).toContain('mais quer');
    expect(template.split('\n').filter(Boolean).length).toBeGreaterThanOrEqual(8);
  });

  it('sinopse exportável lista estrutura e sinopses', () => {
    const doc = outlineDocument(book());
    expect(doc.txt).toContain('TESTE');
    expect(doc.txt).toContain('Chegada');
    expect(doc.txt).toContain('Auren chega à cidade.');
    expect(doc.markdown).toContain('### Capítulo 1');
  });

  it('interface expõe as ferramentas novas', () => {
    for (const label of ['Quadro de cenas', 'Linhas narrativas', 'Consistência e estilo',
      'Nomes e entrevista', 'Prazo do livro', 'Sinopse do livro', 'Linhas narrativas da cena']) {
      expect(app).toContain(label);
    }
  });
});
