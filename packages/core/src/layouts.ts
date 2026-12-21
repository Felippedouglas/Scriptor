/**
 * Layouts iniciais do livro (0.11.0).
 *
 * Ao criar um livro, a pessoa escolhe um ponto de partida: cinco
 * layouts pré-definidos com estrutura, fichas de nota e meta típica,
 * ou o layout em branco, sem nada configurado. O layout só vale na
 * criação — depois a estrutura é livre, e o gênero do livro não muda
 * as ferramentas disponíveis.
 */

import type { BookNode, Card, NodeType } from './types';

export type LayoutId =
  | 'romance-classico' | 'tres-atos' | 'jornada-do-heroi'
  | 'poesia' | 'nao-ficcao' | 'branco';

interface LayoutNodeSpec {
  type: NodeType;
  title: string;
  children?: LayoutNodeSpec[];
}

export interface BookLayout {
  id: LayoutId;
  label: string;
  /** Frase curta mostrada na escolha do layout. */
  hint: string;
  /** Meta típica de palavras (0 = sem meta). */
  suggestedGoal: number;
  /** Fichas de nota criadas junto com o livro. */
  starterNotes: string[];
  structure: LayoutNodeSpec[];
}

const chapter = (title: string, scenes: string[] = ['Cena 1']): LayoutNodeSpec => ({
  type: 'chapter', title,
  children: scenes.map((t) => ({ type: 'scene' as NodeType, title: t })),
});

export const BOOK_LAYOUTS: BookLayout[] = [
  {
    id: 'romance-classico', label: 'Romance clássico',
    hint: 'Prólogo, três capítulos e epílogo para começar a história.',
    suggestedGoal: 80000, starterNotes: ['Ideia central'],
    structure: [
      chapter('Prólogo'),
      chapter('Capítulo 1', ['Cena 1', 'Cena 2']),
      chapter('Capítulo 2'),
      chapter('Capítulo 3'),
      chapter('Epílogo'),
    ],
  },
  {
    id: 'tres-atos', label: 'Três atos',
    hint: 'Apresentação, confronto e resolução, cada ato em sua parte.',
    suggestedGoal: 80000, starterNotes: ['Arco da história'],
    structure: [
      { type: 'part', title: 'Parte I — Apresentação', children: [chapter('Capítulo 1')] },
      { type: 'part', title: 'Parte II — Confronto', children: [chapter('Capítulo 2')] },
      { type: 'part', title: 'Parte III — Resolução', children: [chapter('Capítulo 3')] },
    ],
  },
  {
    id: 'jornada-do-heroi', label: 'Jornada do herói',
    hint: 'As etapas clássicas da jornada, do mundo comum ao retorno.',
    suggestedGoal: 90000, starterNotes: ['Mundo e regras'],
    structure: [
      'Mundo comum', 'Chamado à aventura', 'Travessia do limiar',
      'Provas e aliados', 'Provação', 'Recompensa', 'Retorno',
    ].map((t) => chapter(t)),
  },
  {
    id: 'poesia', label: 'Poesia',
    hint: 'Três poemas prontos para escrever, sem capítulos de prosa.',
    suggestedGoal: 10000, starterNotes: [],
    structure: [1, 2, 3].map((n) => chapter(`Poema ${n}`, ['Texto'])),
  },
  {
    id: 'nao-ficcao', label: 'Não ficção e ensaio',
    hint: 'Introdução, desenvolvimento em capítulos e conclusão.',
    suggestedGoal: 60000, starterNotes: ['Referências'],
    structure: [
      chapter('Introdução', ['Abertura']),
      chapter('Capítulo 1', ['Desenvolvimento']),
      chapter('Capítulo 2', ['Desenvolvimento']),
      chapter('Conclusão', ['Fechamento']),
    ],
  },
  {
    id: 'branco', label: 'Em branco',
    hint: 'Sem estrutura, fichas nem meta: você monta tudo do zero.',
    suggestedGoal: 0, starterNotes: [],
    structure: [],
  },
];

const BY_ID = new Map(BOOK_LAYOUTS.map((l) => [l.id, l]));

export function bookLayout(id: string | undefined): BookLayout {
  return (id && BY_ID.get(id as LayoutId)) || BOOK_LAYOUTS[0];
}

/** Monta nós e fichas iniciais do layout (ids novos a cada livro). */
export function buildLayout(
  layout: BookLayout,
  makeId: () => string,
  now: string,
): { nodes: BookNode[]; cards: Card[] } {
  const nodes: BookNode[] = [];
  const walk = (specs: LayoutNodeSpec[], parentId: string | null) => {
    specs.forEach((spec, order) => {
      const node: BookNode = {
        id: makeId(), parentId, type: spec.type, title: spec.title,
        content: spec.type === 'scene' ? '<p></p>' : '',
        status: 'rascunho', order,
      };
      nodes.push(node);
      if (spec.children) walk(spec.children, node.id);
    });
  };
  walk(layout.structure, null);
  const cards: Card[] = layout.starterNotes.map((title) => ({
    id: makeId(), type: 'nota', title, body: '',
    linkedSceneIds: [], updatedAt: now,
  }));
  return { nodes, cards };
}
