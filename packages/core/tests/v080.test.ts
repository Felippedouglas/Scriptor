import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createProject, type Project } from '../src/types';
import {
  analyzeText, localDateKey, normalizeWritingDays, presenceMap, recordWriting, writingStats,
} from '../src/tools';
import { parseBackup, serializeBackup } from '../src/backup';
import { normalizeProject } from '../src/storage';

const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');

function sampleProject(): Project {
  const p = createProject('Livro');
  p.nodes = [
    { id: 'c1', parentId: null, type: 'chapter', title: 'Capítulo 1', content: '', status: 'rascunho', order: 0 },
    {
      id: 's1', parentId: 'c1', type: 'scene', title: 'Chegada', status: 'rascunho', order: 0,
      content: '<p>Auren chegou a Avelor. Auren olhou o céu de Avelor e sorriu para Lian Serath.</p>',
    },
    {
      id: 's2', parentId: 'c1', type: 'scene', title: 'Partida', status: 'rascunho', order: 1,
      content: '<p>Lian partiu sozinha. O céu estava limpo e o céu parecia infinito naquela manhã clara.</p>',
    },
    {
      id: 's3', parentId: 'c1', type: 'scene', title: 'Retorno', status: 'rascunho', order: 2,
      content: '<p>Ninguém voltou naquele dia.</p>',
    },
  ];
  p.cards = [
    { id: 'k1', type: 'personagem', title: 'Auren', body: '', linkedSceneIds: [], updatedAt: '' },
    { id: 'k2', type: 'personagem', title: 'Lian Serath', body: '', linkedSceneIds: ['s3'], updatedAt: '' },
    { id: 'k3', type: 'local', title: 'Avelor', body: '', linkedSceneIds: [], updatedAt: '' },
    { id: 'k4', type: 'nota', title: 'Ideia', body: '', linkedSceneIds: [], updatedAt: '' },
  ];
  return p;
}

describe('0.8.0 — estatísticas e meta diária', () => {
  it('registra só crescimento e acumula no mesmo dia', () => {
    let days = recordWriting(undefined, 120, '2026-12-20');
    days = recordWriting(days, 30, '2026-12-20');
    days = recordWriting(days, -50, '2026-12-20');
    days = recordWriting(days, 10, '2026-12-21');
    expect(days).toEqual([
      { date: '2026-12-20', words: 150 },
      { date: '2026-12-21', words: 10 },
    ]);
  });

  it('calcula hoje, sequência, média e últimos 14 dias', () => {
    const days = [
      { date: '2026-12-18', words: 100 },
      { date: '2026-12-19', words: 200 },
      { date: '2026-12-20', words: 300 },
    ];
    const stats = writingStats(days, '2026-12-20');
    expect(stats.todayWords).toBe(300);
    expect(stats.streak).toBe(3);
    expect(stats.averagePerActiveDay).toBe(200);
    expect(stats.lastDays).toHaveLength(14);
    expect(stats.lastDays[13]).toEqual({ date: '2026-12-20', words: 300 });
    expect(stats.bestDay?.words).toBe(300);
  });

  it('normaliza histórico e preserva meta/histórico no backup', () => {
    expect(normalizeWritingDays([{ date: 'x', words: 1 }, { date: '2026-12-20', words: 5.6 }]))
      .toEqual([{ date: '2026-12-20', words: 6 }]);
    const p = sampleProject();
    p.settings.dailyGoal = 500;
    p.writingDays = [{ date: localDateKey(), words: 42 }];
    const restored = parseBackup(serializeBackup(p));
    expect(restored.settings.dailyGoal).toBe(500);
    expect(restored.writingDays).toEqual(p.writingDays);
    const old = normalizeProject({ id: 'x', title: 'Antigo', nodes: [] });
    expect(old?.writingDays).toEqual([]);
    expect(old?.settings.dailyGoal).toBeUndefined();
  });
});

describe('0.8.0 — análise de texto', () => {
  it('encontra palavras e expressões repetidas sem stopwords', () => {
    const p = sampleProject();
    const analysis = analyzeText(p.nodes.filter((n) => n.type === 'scene'));
    expect(analysis.repeatedWords.find((w) => w.word === 'céu')?.count).toBe(3);
    expect(analysis.repeatedWords.some((w) => w.word === 'de')).toBe(false);
    expect(analysis.totalWords).toBeGreaterThan(20);
    expect(analysis.averageSentenceWords).toBeGreaterThan(0);
  });

  it('lista frases longas com a cena de origem', () => {
    const long = `<p>${'palavra '.repeat(40).trim()}.</p>`;
    const analysis = analyzeText([{ id: 's9', title: 'Cena longa', content: long }]);
    expect(analysis.longSentences).toHaveLength(1);
    expect(analysis.longSentences[0].sceneTitle).toBe('Cena longa');
    expect(analysis.longSentences[0].words).toBe(40);
  });
});

describe('0.8.0 — mapa de presença', () => {
  it('combina menções e fichas vinculadas, com ausência', () => {
    const entries = presenceMap(sampleProject());
    expect(entries.map((e) => e.card.title)).not.toContain('Ideia');
    const auren = entries.find((e) => e.card.title === 'Auren')!;
    expect(auren.sceneIds).toEqual(['s1']);
    expect(auren.mentions).toBe(2);
    expect(auren.scenesSinceLast).toBe(2);
    const lian = entries.find((e) => e.card.title === 'Lian Serath')!;
    expect(lian.sceneIds).toEqual(['s1', 's2', 's3']); // menção + primeiro nome + vínculo
    const avelor = entries.find((e) => e.card.title === 'Avelor')!;
    expect(avelor.mentions).toBe(2);
  });
});

describe('0.8.0 — interface das cinco ferramentas', () => {
  it('Ferramentas lista as cinco telas novas', () => {
    for (const title of ['Estatísticas', 'Sprint de escrita', 'Análise de texto', 'Presença na história', 'Leitura em voz alta']) {
      expect(app).toContain(`title: '${title}'`);
    }
  });

  it('sprint tem faixa no editor e leitura usa a voz do aparelho', () => {
    expect(app).toContain('sprint-banner');
    expect(app).toContain('speechSynthesis');
    expect(app).toContain('recordWriting(proj.writingDays, added)');
  });
});

describe('0.8.0 ajustes — configurações, fonte e arrasto das folhas', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const components = readFileSync(new URL('../src/ui/components.tsx', import.meta.url), 'utf8');

  it('configurações no celular: botão ao lado do texto, compacto, sem linha abaixo', () => {
    expect(css).toContain('.settings-row { flex-wrap: nowrap; gap: 10px; }');
    expect(css).toContain('.settings-row .index-icon { width: 40px; height: 40px;');
    expect(css).toContain('.btn-label-short { display: inline; }');
    expect(app).toContain('btn-label-short">Verificar</span>');
    expect(app).toContain('aria-label="Verificar atualizações"');
  });

  it('contador da fonte acompanha A−/A+ (estado próprio, não congela na folha)', () => {
    expect(app).toContain('function FontSizeStepper');
    expect(app).toContain('setSize((v) => Math.min(26, Math.max(14, v + delta)))');
    expect(app).toContain('<FontSizeStepper initial={p.settings.fontSize} onChange={setFontSize} />');
    expect(app).toContain('className="pc-only font-size-count"');
  });

  it('folha fecha arrastando do meio do conteúdo quando a rolagem está no topo', () => {
    expect(components).toContain('scrolledDown');
    expect(components).toContain("container.addEventListener('touchmove', onTouchMove, { passive: false })");
    expect(components).toContain('e.preventDefault();');
    expect(components).toContain('suppressClick');
    expect(components).toContain('{...drag.containerProps}');
    // conteúdo fora do topo: o arrasto não é interceptado (rola normal)
    expect(components).toContain('if (!t || interactive(e.target) || scrolledDown(e.target))');
  });
});
