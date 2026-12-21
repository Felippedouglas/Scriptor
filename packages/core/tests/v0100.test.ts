import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GENRES, bookGenres, normalizeGenres } from '../src/genres';
import { createProject } from '../src/types';
import { parseBackup, serializeBackup } from '../src/backup';
import { normalizeProject } from '../src/storage';

const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

describe('0.10.0 — correções mobile', () => {
  it('segmentado largo desce para baixo do texto no celular', () => {
    expect(app).toContain('settings-row-stacked');
    expect(css).toContain('.settings-row-stacked .segmented');
    expect(css).toContain('order: 3; flex: 1 1 100%');
  });

  it('A−/A+ perfeitamente redondos', () => {
    expect(app).toContain('btn round-btn');
    expect(css).toContain('.round-btn');
    expect(css).toMatch(/\.round-btn \{[^}]*aspect-ratio: 1/);
    expect(css).toMatch(/\.round-btn \{[^}]*border-radius: 50%/);
  });

  it('"Escolher do Drive" virou "Importar", subtexto mantido', () => {
    expect(app).not.toContain('Escolher do Drive');
    expect(app).toContain('<small>Importar seletivo</small>');
  });
});

describe('0.10.0 — sistema de gêneros', () => {
  it('lista principal + Outro, sem repetir ids', () => {
    const ids = GENRES.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ['romance', 'drama', 'ficcao-cientifica', 'fantasia',
      'suspense', 'terror', 'aventura', 'poesia', 'cronica', 'nao-ficcao',
      'infantil-juvenil', 'outro']) {
      expect(ids).toContain(id);
    }
  });

  it('normalizeGenres: whitelist, sem repetir, Outro exclusivo', () => {
    expect(normalizeGenres(['romance', 'romance', 'xpto', 42])).toEqual(['romance']);
    expect(normalizeGenres(['outro', 'drama'])).toEqual(['drama']);
    expect(normalizeGenres(['outro'])).toEqual(['outro']);
    expect(normalizeGenres(undefined)).toEqual([]);
    expect(normalizeGenres('romance')).toEqual([]);
  });

  it('livro antigo sem categoria usa o padrão sem quebrar', () => {
    const view = bookGenres(undefined);
    expect(view.main.id).toBe('outro');
    expect(view.label).toBe('');
    const old = normalizeProject({
      id: 'x', title: 'Antigo', nodes: [], cards: [], events: [],
      trash: [], versions: [],
    });
    expect(old?.genres).toEqual([]);
  });

  it('vários gêneros: rótulo soma, ferramentas iguais para todos (0.11.0)', () => {
    const view = bookGenres(['ficcao-cientifica', 'drama']);
    expect(view.main.id).toBe('ficcao-cientifica');
    expect(view.label).toBe('Ficção científica · Drama');
    expect(view).not.toHaveProperty('featuredTools');
    expect(view).not.toHaveProperty('dialogueMetrics');
  });

  it('estrutura e meta vêm do layout, não do gênero (0.11.0)', () => {
    const poesia = createProject('Versos', '', ['poesia'], 'poesia');
    expect(poesia.nodes.filter((n) => n.type === 'chapter').map((n) => n.title))
      .toEqual(['Poema 1', 'Poema 2', 'Poema 3']);
    expect(poesia.settings.bookGoal).toBe(10000);

    const ensaio = createProject('Ideias', '', ['nao-ficcao'], 'nao-ficcao');
    expect(ensaio.cards.map((c) => c.title)).toEqual(['Referências']);

    const ficcao = createProject('AIG', '', ['ficcao-cientifica', 'drama', 'suspense']);
    expect(ficcao.genres).toEqual(['ficcao-cientifica', 'drama', 'suspense']);
  });

  it('layout em branco: sem nada configurado, gênero guardado', () => {
    const p = createProject('Livro', '', ['poesia'], 'branco');
    expect(p.nodes).toEqual([]);
    expect(p.cards).toEqual([]);
    expect(p.settings.bookGoal).toBeUndefined();
    expect(p.genres).toEqual(['poesia']);
  });

  it('gêneros e meta sobrevivem ao backup; backup antigo importa', () => {
    const p = createProject('AIG', 'Felippe D.', ['ficcao-cientifica', 'drama']);
    const back = parseBackup(serializeBackup(p));
    expect(back.genres).toEqual(['ficcao-cientifica', 'drama']);
    expect(back.settings.bookGoal).toBe(80000); // layout padrão

    const legacy = JSON.parse(serializeBackup(p));
    delete legacy.project.genres;
    legacy.project.genres = ['genero-inventado'];
    expect(parseBackup(JSON.stringify(legacy)).genres).toEqual([]);
  });

  it('interface: escolha ao criar e alterar depois, sem destaque (0.11.0)', () => {
    expect(app).toContain('GenrePicker');
    expect(app).toContain('Tipo de escrita');
    expect(app).not.toContain('Para o seu gênero');
    expect(css).toContain('.genre-select-btn'); // 0.10.1: chips viraram select
  });
});
