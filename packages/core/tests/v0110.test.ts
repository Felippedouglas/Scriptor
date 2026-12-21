import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BOOK_LAYOUTS, bookLayout } from '../src/layouts';
import { createProject, type BookNode } from '../src/types';
import { parseReadingPositions, resolveLastScene } from '../src/reading-position';
import { APP_VERSION } from '../src/updates';

const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

describe('0.11.0 — navegação e última posição', () => {
  it('Editor é a primeira aba da barra inferior (o livro abre nele)', () => {
    const nav = app.slice(app.indexOf('className="bottom-nav"'));
    expect(nav.indexOf("'editor'")).toBeLessThan(nav.indexOf("'estrutura'"));
    expect(nav.indexOf("'estrutura'")).toBeLessThan(nav.indexOf("'fichas'"));
    expect(nav.indexOf("'fichas'")).toBeLessThan(nav.indexOf("'ferramentas'"));
    // No PC o Editor já era o primeiro da navegação do topo.
    const top = app.slice(app.indexOf('className="topbar-nav'));
    expect(top.indexOf("'editor'")).toBeLessThan(top.indexOf("'fichas'"));
  });

  it('última posição persiste neste aparelho, por livro', () => {
    expect(app).toContain('READING_POSITION_KEY');
    expect(app).toContain('localStorage.setItem(READING_POSITION_KEY');
    expect(app).toContain('parseReadingPositions(localStorage.getItem(READING_POSITION_KEY))');
    expect(parseReadingPositions(null)).toEqual({});
    expect(parseReadingPositions('lixo')).toEqual({});
    expect(parseReadingPositions(JSON.stringify({
      livro1: { sceneId: 'cena-9', caret: 42 },
      livro2: { sceneId: '', caret: 1 },
      livro3: { sceneId: 'cena-2', caret: -5 },
    }))).toEqual({
      livro1: { sceneId: 'cena-9', caret: 42 },
      livro3: { sceneId: 'cena-2', caret: 0 },
    });
  });

  it('reabre na cena guardada; excluída volta à primeira da leitura', () => {
    const node = (id: string, parentId: string | null, type: BookNode['type'], order: number): BookNode => ({
      id, parentId, type, title: id, content: '', status: 'rascunho', order,
    });
    const nodes = [
      node('cap2', null, 'chapter', 1),
      node('cena-b', 'cap2', 'scene', 0),
      node('cap1', null, 'chapter', 0),
      node('cena-a2', 'cap1', 'scene', 1),
      node('cena-a1', 'cap1', 'scene', 0),
    ];
    expect(resolveLastScene(nodes, 'cena-b')?.id).toBe('cena-b');
    expect(resolveLastScene(nodes, 'cena-excluida')?.id).toBe('cena-a1');
    expect(resolveLastScene(nodes, undefined)?.id).toBe('cena-a1');
    expect(resolveLastScene([], 'cena-b')).toBeUndefined();
  });
});

describe('0.11.0 — ferramentas iguais para todos os gêneros', () => {
  it('sem selo, sem destaque e sem métrica condicional', () => {
    expect(app).not.toContain('Para o seu gênero');
    expect(app).not.toContain('featuredTools');
    expect(app).not.toContain('dialogueMetrics');
    expect(css).not.toContain('.genre-badge');
    // Oficina mostra diálogo e nomes sem ficha para qualquer livro.
    expect(app).toContain('Diálogo e narração');
    expect(app).toContain('Nomes sem ficha');
  });

  it('gênero continua escolhível ao criar e ao alterar', () => {
    expect(app.match(/<GenrePicker/g)).toHaveLength(2);
    // Texto de bastidor removido na 0.12.3: só a instrução curta.
    expect(app).toContain('Escolha um ou mais gêneros.');
    expect(app).not.toContain('as ferramentas são as mesmas para todos');
  });
});

describe('0.11.0 — layouts iniciais', () => {
  it('cinco layouts pré-definidos + em branco, ids únicos', () => {
    expect(BOOK_LAYOUTS).toHaveLength(6);
    expect(new Set(BOOK_LAYOUTS.map((l) => l.id)).size).toBe(6);
    expect(BOOK_LAYOUTS.map((l) => l.id)).toEqual([
      'romance-classico', 'tres-atos', 'jornada-do-heroi',
      'poesia', 'nao-ficcao', 'branco',
    ]);
    expect(bookLayout('inexistente').id).toBe('romance-classico');
  });

  it('cada layout monta estrutura, fichas e meta coerentes', () => {
    const romance = createProject('R', '', [], 'romance-classico');
    expect(romance.nodes.filter((n) => n.type === 'chapter').map((n) => n.title))
      .toEqual(['Prólogo', 'Capítulo 1', 'Capítulo 2', 'Capítulo 3', 'Epílogo']);
    expect(romance.settings.bookGoal).toBe(80000);

    const atos = createProject('A', '', [], 'tres-atos');
    expect(atos.nodes.filter((n) => n.type === 'part').map((n) => n.title))
      .toEqual(['Parte I — Apresentação', 'Parte II — Confronto', 'Parte III — Resolução']);
    const cap = atos.nodes.find((n) => n.title === 'Capítulo 1')!;
    expect(cap.parentId).toBe(atos.nodes.find((n) => n.type === 'part')!.id);

    const jornada = createProject('J', '', [], 'jornada-do-heroi');
    expect(jornada.nodes.filter((n) => n.type === 'chapter')).toHaveLength(7);
    expect(jornada.cards.map((c) => c.title)).toEqual(['Mundo e regras']);

    const poesia = createProject('P', '', [], 'poesia');
    expect(poesia.nodes.filter((n) => n.type === 'scene').map((n) => n.title))
      .toEqual(['Texto', 'Texto', 'Texto']);
    expect(poesia.settings.bookGoal).toBe(10000);

    const ensaio = createProject('E', '', [], 'nao-ficcao');
    expect(ensaio.nodes.filter((n) => n.type === 'chapter').map((n) => n.title))
      .toEqual(['Introdução', 'Capítulo 1', 'Capítulo 2', 'Conclusão']);
    expect(ensaio.cards.map((c) => c.title)).toEqual(['Referências']);

    const branco = createProject('B', '', [], 'branco');
    expect(branco.nodes).toEqual([]);
    expect(branco.cards).toEqual([]);
    expect(branco.settings.bookGoal).toBeUndefined();
    // Ids únicos dentro do livro.
    const ids = romance.nodes.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('select de layout ao criar o livro', () => {
    expect(app).toContain('Layout inicial');
    expect(app).toContain('layout-grid'); // 0.12.0: prévia visual dos layouts
    expect(app).toContain('BOOK_LAYOUTS.map');
  });

  it('versão atual acompanha o lançamento', () => {
    expect(APP_VERSION).toMatch(/^0\.\d+\.\d+$/);
  });
});
