import { describe, expect, it } from 'vitest';
import { createProject, type BookNode, type Project } from '../src/types';
import { orderedNodes } from '../src/text';
import {
  bookGoalProgress, chapterRhythm, dialogueRatio, duplicateSceneNodes,
  exportChapterText, exportSceneText, formatReadingTime, namesWithoutCards,
  readingTime, sceneLengthOutliers, sentenceVariety, writingPaceForecast,
} from '../src/tools';

function node(partial: Partial<BookNode> & Pick<BookNode, 'id' | 'type' | 'title'>): BookNode {
  return {
    parentId: null, content: '', status: 'rascunho', order: 0, ...partial,
  };
}

function wordsScene(id: string, parentId: string | null, title: string, words: number, order = 0): BookNode {
  return node({
    id, parentId, type: 'scene', title, order,
    content: `<p>${'palavra '.repeat(words).trim()}</p>`,
  });
}

function projectWith(nodes: BookNode[]): Project {
  const p = createProject('Livro');
  p.nodes = nodes;
  return p;
}

/** Parte 1 > Cap. 1 (100+50) e Cap. 2 (30); Cap. 3 vazio; cena órfã (20). */
function rhythmProject(): Project {
  return projectWith([
    node({ id: 'p1', type: 'part', title: 'Parte I', order: 0 }),
    node({ id: 'c1', parentId: 'p1', type: 'chapter', title: 'Capítulo 1', order: 0 }),
    wordsScene('s1', 'c1', 'Cena 1', 100, 0),
    wordsScene('s2', 'c1', 'Cena 2', 50, 1),
    node({ id: 'c2', parentId: 'p1', type: 'chapter', title: 'Capítulo 2', order: 1 }),
    wordsScene('s3', 'c2', 'Cena 3', 30, 0),
    node({ id: 'c3', type: 'chapter', title: 'Capítulo 3', order: 1 }),
    wordsScene('s4', null, 'Solta', 20, 2),
  ]);
}

describe('0.9.0 — tempo estimado de leitura', () => {
  it('calcula total e por capítulo, com velocidade configurável', () => {
    const p = rhythmProject();
    const reading = readingTime(p);
    expect(reading.wordsPerMinute).toBe(200);
    expect(reading.totalWords).toBe(200);
    expect(reading.totalMinutes).toBe(1);
    expect(reading.chapters.map((c) => [c.title, c.minutes])).toEqual([
      ['Capítulo 1', 0.8], ['Capítulo 2', 0.2], ['Capítulo 3', 0], ['Sem capítulo', 0.1],
    ]);
    expect(readingTime(p, 100).totalMinutes).toBe(2);
    expect(readingTime(p, 0).wordsPerMinute).toBe(200);
  });

  it('formata minutos para exibição', () => {
    expect(formatReadingTime(0)).toBe('0 min');
    expect(formatReadingTime(0.4)).toBe('menos de 1 min');
    expect(formatReadingTime(45)).toBe('45 min');
    expect(formatReadingTime(80)).toBe('1 h 20 min');
    expect(formatReadingTime(120)).toBe('2 h');
  });
});

describe('0.9.0 — diálogo x narração', () => {
  const scenes = [
    {
      id: 's1', title: 'Encontro',
      content: '<p>Ele entrou na sala escura.</p>'
        + '<p>— Você veio mesmo — disse ela, sorrindo. — Que bom!</p>'
        + '<p>Ela respondeu: “Vim sim.”</p>',
    },
    { id: 's2', title: 'Sozinho', content: '<p>O vento batia na janela fechada.</p>' },
  ];

  it('conta travessão com atribuição e aspas como diálogo', () => {
    const ratio = dialogueRatio(scenes);
    // Diálogo: "Você veio mesmo" + "Que bom" + "Vim sim" = 7.
    // Narração: 5 + "disse ela sorrindo" 3 + "Ela respondeu" 2 + cena 2 (6) = 16.
    expect(ratio.dialogueWords).toBe(7);
    expect(ratio.narrationWords).toBe(16);
    expect(ratio.totalWords).toBe(23);
    expect(ratio.dialoguePercent).toBe(30.4);
    expect(ratio.scenes[0].dialoguePercent).toBe(41.2);
    expect(ratio.scenes[1].dialoguePercent).toBe(0);
  });

  it('aceita projeto e livro vazio sem dividir por zero', () => {
    expect(dialogueRatio(rhythmProject()).dialoguePercent).toBe(0);
    expect(dialogueRatio([]).totalWords).toBe(0);
  });
});

describe('0.9.0 — ritmo por capítulo/parte', () => {
  it('agrega palavras e cenas por capítulo e por parte', () => {
    const rhythm = chapterRhythm(rhythmProject());
    expect(rhythm.totalWords).toBe(200);
    expect(rhythm.totalScenes).toBe(4);
    expect(rhythm.maxChapterWords).toBe(150);
    const cap1 = rhythm.chapters.find((c) => c.id === 'c1')!;
    expect(cap1).toMatchObject({
      words: 150, sceneCount: 2, averageSceneWords: 75, percentOfBook: 75, partTitle: 'Parte I',
    });
    expect(rhythm.chapters.find((c) => c.id === 'c3')?.words).toBe(0);
    expect(rhythm.chapters.at(-1)).toMatchObject({ id: null, title: 'Sem capítulo', words: 20 });
    expect(rhythm.parts).toEqual([expect.objectContaining({
      id: 'p1', words: 180, sceneCount: 3, chapterCount: 2, percentOfBook: 90,
    })]);
  });
});

describe('0.9.0 — nomes próprios sem ficha', () => {
  function namesProject(): Project {
    const p = projectWith([
      node({ id: 'c1', type: 'chapter', title: 'Capítulo 1' }),
      node({
        id: 's1', parentId: 'c1', type: 'scene', title: 'Cena 1', order: 0,
        content: '<p>Ele viu Nara atravessar a praça e Nara sorriu para Tomás.</p>'
          + '<p>Ele chamou Lian Serath e visitou Avelor com Maria de Lourdes.</p>'
          + '<p>Ele partiu em Janeiro e voltou em Janeiro.</p>',
      }),
      node({
        id: 's2', parentId: 'c1', type: 'scene', title: 'Cena 2', order: 1,
        content: '<p>Nara voltou cedo. O barco de Nara esperava no porto.</p>'
          + '<p>— Nara, vem cá — gritou ele.</p>'
          + '<p>Ele viu Maria de Lourdes de novo.</p>',
      }),
    ]);
    p.cards = [
      { id: 'k1', type: 'personagem', title: 'Lian Serath', body: '', linkedSceneIds: [], updatedAt: '' },
      { id: 'k2', type: 'local', title: 'Avelor', body: '', linkedSceneIds: [], updatedAt: '' },
    ];
    return p;
  }

  it('acha nomes no meio da frase, sem ficha, com contagem e cenas', () => {
    const names = namesWithoutCards(namesProject());
    expect(names).toEqual([
      { name: 'Nara', count: 3, sceneCount: 2, sceneIds: ['s1', 's2'] },
      { name: 'Maria de Lourdes', count: 2, sceneCount: 2, sceneIds: ['s1', 's2'] },
    ]);
  });

  it('minCount/limit ajustáveis; início de frase e diálogo não contam', () => {
    const names = namesWithoutCards(namesProject(), { minCount: 1 });
    expect(names.find((n) => n.name === 'Tomás')?.count).toBe(1);
    expect(names.some((n) => n.name.includes('Lian') || n.name === 'Avelor')).toBe(false);
    expect(namesWithoutCards(namesProject(), { minCount: 1, limit: 1 })).toHaveLength(1);
  });
});

describe('0.9.0 — meta total do livro', () => {
  it('progresso, restante e meta atingida/excedida', () => {
    const p = projectWith([wordsScene('s1', null, 'Cena', 750)]);
    expect(bookGoalProgress(p, 1000)).toEqual({
      currentWords: 750, goalWords: 1000, percent: 75, percentCapped: 75,
      remainingWords: 250, excessWords: 0, reached: false,
    });
    expect(bookGoalProgress(p, 500)).toMatchObject({
      percent: 150, percentCapped: 100, remainingWords: 0, excessWords: 250, reached: true,
    });
    expect(bookGoalProgress(p, 0)).toMatchObject({ percent: 0, reached: false, remainingWords: 0 });
  });
});

describe('0.9.0 — duplicar cena', () => {
  it('cópia logo abaixo da original, id novo e título com (cópia)', () => {
    const p = projectWith([
      node({ id: 'c1', type: 'chapter', title: 'Capítulo 1' }),
      wordsScene('s1', 'c1', 'Um', 3, 0),
      {
        ...wordsScene('s2', 'c1', 'Dois', 4, 1),
        notes: 'revisar', startingPoint: true,
      },
      wordsScene('s3', 'c1', 'Três', 5, 2),
    ]);
    const result = duplicateSceneNodes(p, 's2')!;
    expect(result.insertAfterId).toBe('s2');
    expect(result.newSceneId).not.toBe('s2');
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0]).toMatchObject({
      title: 'Dois (cópia)', parentId: 'c1', order: 2, notes: 'revisar',
    });
    expect(result.nodes[0].content).toBe(p.nodes[2].content);
    expect(result.nodes[0].startingPoint).toBeUndefined();
    expect(result.renumberedSiblings).toEqual([{ id: 's3', order: 3 }]);
    expect(p.nodes).toHaveLength(4); // projeto original intacto

    const renumbered = new Map(result.renumberedSiblings.map((r) => [r.id, r.order]));
    const applied = [
      ...p.nodes.map((n) => (renumbered.has(n.id) ? { ...n, order: renumbered.get(n.id)! } : n)),
      ...result.nodes,
    ];
    expect(orderedNodes(applied).map((n) => n.title)).toEqual([
      'Capítulo 1', 'Um', 'Dois', 'Dois (cópia)', 'Três',
    ]);
  });

  it('null para capítulo ou id inexistente', () => {
    const p = rhythmProject();
    expect(duplicateSceneNodes(p, 'c1')).toBeNull();
    expect(duplicateSceneNodes(p, 'nada')).toBeNull();
  });
});

describe('0.9.0 — exportar trecho', () => {
  function excerptProject(): Project {
    return projectWith([
      node({ id: 'c1', type: 'chapter', title: 'A Chegada' }),
      node({
        id: 's1', parentId: 'c1', type: 'scene', title: 'Porto', order: 0,
        content: '<p>Ele viu o <strong>mar</strong> pela primeira vez.</p>',
      }),
      node({
        id: 's2', parentId: 'c1', type: 'scene', title: 'Rua', order: 1,
        content: '<p>A rua estava <em>vazia</em>.</p>',
      }),
    ]);
  }

  it('cena em texto puro e Markdown, com ou sem título', () => {
    const scene = exportSceneText(excerptProject(), 's1')!;
    expect(scene.fileNameBase).toBe('porto');
    expect(scene.words).toBe(7);
    expect(scene.txt).toBe('PORTO\n\nEle viu o mar pela primeira vez.\n');
    expect(scene.markdown).toBe('## Porto\n\nEle viu o **mar** pela primeira vez.\n');
    expect(exportSceneText(excerptProject(), 's1', { includeTitle: false })?.txt)
      .toBe('Ele viu o mar pela primeira vez.\n');
    expect(exportSceneText(excerptProject(), 'c1')).toBeNull();
  });

  it('capítulo inteiro, cenas em ordem e só o trecho', () => {
    const chapter = exportChapterText(excerptProject(), 'c1')!;
    expect(chapter.words).toBe(11);
    expect(chapter.markdown).toContain('## A Chegada');
    expect(chapter.markdown).toContain('### Porto');
    expect(chapter.markdown).toContain('### Rua');
    expect(chapter.markdown.indexOf('mar')).toBeLessThan(chapter.markdown.indexOf('vazia'));
    expect(chapter.txt).toContain('A CHEGADA');
    expect(chapter.txt).not.toContain('<');
    expect(exportChapterText(excerptProject(), 's1')).toBeNull();
    expect(exportChapterText(excerptProject(), 'nada')).toBeNull();
  });
});

describe('0.9.0 — variedade de frases', () => {
  it('distribui curtas, médias e longas por cena e no total', () => {
    const medium = `${'palavra '.repeat(14)}fim.`;
    const long = `${'palavra '.repeat(29)}fim.`;
    const variety = sentenceVariety([
      { id: 's1', title: 'Cena', content: `<p>Ele correu. ${medium} ${long}</p>` },
    ]);
    expect(variety.totalSentences).toBe(3);
    expect(variety.averageWords).toBe(15.7);
    expect(variety.medianWords).toBe(15);
    expect(variety.short).toEqual({ count: 1, percent: 33.3 });
    expect(variety.medium).toEqual({ count: 1, percent: 33.3 });
    expect(variety.long).toEqual({ count: 1, percent: 33.3 });
    expect(variety.scenes[0].sceneTitle).toBe('Cena');
    expect(sentenceVariety([])).toMatchObject({ totalSentences: 0, averageWords: 0 });
  });
});

describe('0.9.0 — cenas fora da média', () => {
  it('aponta cena muito longa e muito curta, com capítulo e proporção', () => {
    const p = projectWith([
      node({ id: 'c1', type: 'chapter', title: 'Capítulo 1' }),
      wordsScene('s1', 'c1', 'Normal 1', 100, 0),
      wordsScene('s2', 'c1', 'Normal 2', 100, 1),
      wordsScene('s3', 'c1', 'Normal 3', 100, 2),
      wordsScene('s4', 'c1', 'Curta', 10, 3),
      wordsScene('s5', 'c1', 'Longa', 300, 4),
    ]);
    const result = sceneLengthOutliers(p);
    expect(result.averageWords).toBe(122);
    expect(result.medianWords).toBe(100);
    expect(result.outliers.map((o) => [o.sceneTitle, o.kind])).toEqual(
      expect.arrayContaining([['Longa', 'longa'], ['Curta', 'curta']]),
    );
    expect(result.outliers).toHaveLength(2);
    expect(result.outliers.find((o) => o.sceneId === 's5')).toMatchObject({
      chapterTitle: 'Capítulo 1', words: 300, ratioToAverage: 2.46,
    });
  });

  it('poucas cenas não geram outliers', () => {
    const p = projectWith([wordsScene('s1', null, 'A', 10), wordsScene('s2', null, 'B', 500)]);
    expect(sceneLengthOutliers(p).outliers).toEqual([]);
  });
});

describe('0.9.0 — previsão pelo ritmo de escrita', () => {
  const days = [
    { date: '2026-12-15', words: 700 },
    { date: '2026-12-21', words: 700 },
  ];

  it('estima data pela média dos dias corridos recentes', () => {
    // Janela de 14 dias, histórico desde 15/12: 1400 palavras em 7 dias = 200/dia.
    const forecast = writingPaceForecast(days, 10_000, 8_000, { today: '2026-12-21' });
    expect(forecast).toMatchObject({
      remainingWords: 2000, reached: false, activeDays: 2,
      dailyAverage: 200, daysRemaining: 10, estimatedDate: '2026-12-31',
    });
  });

  it('meta atingida, sem ritmo recente e sem meta', () => {
    expect(writingPaceForecast(days, 1000, 1200, { today: '2026-12-21' }))
      .toMatchObject({ reached: true, daysRemaining: 0, estimatedDate: '2026-12-21' });
    expect(writingPaceForecast(
      [{ date: '2026-11-01', words: 5000 }], 10_000, 1000, { today: '2026-12-21' },
    )).toMatchObject({ dailyAverage: 0, daysRemaining: null, estimatedDate: null });
    expect(writingPaceForecast(days, 0, 1000, { today: '2026-12-21' }))
      .toMatchObject({ goalWords: 0, daysRemaining: null, estimatedDate: null });
    expect(writingPaceForecast(undefined, 1000, 0, { today: '2026-12-21' }).estimatedDate)
      .toBeNull();
  });
});
