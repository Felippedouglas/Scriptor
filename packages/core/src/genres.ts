/**
 * Sistema de gêneros (0.10.0).
 *
 * Ao criar um livro, a pessoa escolhe um ou mais tipos de escrita
 * (ou "Outro", para não dizer). O gênero não esconde nada essencial:
 * ele ajusta o ponto de partida e o destaque das ferramentas —
 *
 * - modelo de estrutura inicial (capítulos/cenas, poemas, textos,
 *   capítulos/seções) e os rótulos usados ao criar itens novos;
 * - meta típica de palavras sugerida para o tamanho do livro;
 * - fichas iniciais úteis (ex.: "Mundo" em ficção científica e
 *   fantasia, "Referências" em não ficção);
 * - ferramentas em destaque em Ferramentas (selo "Para o seu gênero")
 *   e métricas da Oficina que fazem sentido (diálogo × narração e
 *   nomes sem ficha não aparecem em poesia, crônica e não ficção,
 *   onde não medem nada útil).
 *
 * Com vários gêneros, vale a união: a estrutura segue o primeiro
 * gênero escolhido e as ferramentas em destaque somam. Livros de
 * versões anteriores, sem o campo, usam o perfil padrão ("outro"),
 * que é o comportamento de sempre. A categoria pode ser alterada a
 * qualquer momento em Ferramentas → Livro, sem tocar no texto.
 */

export type GenreId =
  | 'romance' | 'drama' | 'ficcao-cientifica' | 'fantasia'
  | 'suspense' | 'terror' | 'aventura' | 'poesia' | 'cronica'
  | 'nao-ficcao' | 'infantil-juvenil' | 'outro';

export type StructureKind = 'capitulos-cenas' | 'poemas' | 'textos' | 'capitulos-secoes';

export interface GenreProfile {
  id: GenreId;
  label: string;
  /** Frase curta mostrada na escolha do gênero. */
  hint: string;
  structure: StructureKind;
  /** Rótulo do item de capítulo ao criar (ex.: "Poema"). */
  chapterLabel: string;
  /** Rótulo do item de cena ao criar (ex.: "Seção"). */
  sceneLabel: string;
  /** Meta típica de palavras do livro inteiro (0 = sem sugestão). */
  suggestedGoal: number;
  /** Ferramentas (chaves de ToolView) em destaque para o gênero. */
  featuredTools: string[];
  /** Diálogo × narração e nomes sem ficha fazem sentido? */
  dialogueMetrics: boolean;
  /** Fichas de nota criadas junto com o livro. */
  starterNotes: string[];
}

export const GENRES: GenreProfile[] = [
  { id: 'romance', label: 'Romance', hint: 'História longa, personagens e arco narrativo.',
    structure: 'capitulos-cenas', chapterLabel: 'Capítulo', sceneLabel: 'Cena',
    suggestedGoal: 80000, featuredTools: ['fichas', 'presenca', 'oficina'],
    dialogueMetrics: true, starterNotes: [] },
  { id: 'drama', label: 'Drama', hint: 'Conflitos, relações e emoções no centro.',
    structure: 'capitulos-cenas', chapterLabel: 'Capítulo', sceneLabel: 'Cena',
    suggestedGoal: 70000, featuredTools: ['fichas', 'presenca', 'leitura'],
    dialogueMetrics: true, starterNotes: [] },
  { id: 'ficcao-cientifica', label: 'Ficção científica', hint: 'Mundos, tecnologia e cronologia própria.',
    structure: 'capitulos-cenas', chapterLabel: 'Capítulo', sceneLabel: 'Cena',
    suggestedGoal: 90000, featuredTools: ['tempo', 'fichas', 'presenca'],
    dialogueMetrics: true, starterNotes: ['Mundo e regras'] },
  { id: 'fantasia', label: 'Fantasia', hint: 'Mundo inventado, magia e jornadas.',
    structure: 'capitulos-cenas', chapterLabel: 'Capítulo', sceneLabel: 'Cena',
    suggestedGoal: 100000, featuredTools: ['tempo', 'fichas', 'presenca'],
    dialogueMetrics: true, starterNotes: ['Mundo e regras'] },
  { id: 'suspense', label: 'Suspense e mistério', hint: 'Pistas, tensão e revelações.',
    structure: 'capitulos-cenas', chapterLabel: 'Capítulo', sceneLabel: 'Cena',
    suggestedGoal: 75000, featuredTools: ['tempo', 'revisao', 'presenca'],
    dialogueMetrics: true, starterNotes: ['Pistas e revelações'] },
  { id: 'terror', label: 'Terror', hint: 'Medo, atmosfera e o desconhecido.',
    structure: 'capitulos-cenas', chapterLabel: 'Capítulo', sceneLabel: 'Cena',
    suggestedGoal: 70000, featuredTools: ['leitura', 'analise', 'revisao'],
    dialogueMetrics: true, starterNotes: [] },
  { id: 'aventura', label: 'Aventura', hint: 'Ação, viagens e ritmo rápido.',
    structure: 'capitulos-cenas', chapterLabel: 'Capítulo', sceneLabel: 'Cena',
    suggestedGoal: 70000, featuredTools: ['oficina', 'presenca', 'sprint'],
    dialogueMetrics: true, starterNotes: [] },
  { id: 'poesia', label: 'Poesia', hint: 'Poemas curtos, ritmo e imagem.',
    structure: 'poemas', chapterLabel: 'Poema', sceneLabel: 'Texto',
    suggestedGoal: 10000, featuredTools: ['leitura', 'analise', 'estatisticas'],
    dialogueMetrics: false, starterNotes: [] },
  { id: 'cronica', label: 'Crônica e contos', hint: 'Textos curtos e independentes.',
    structure: 'textos', chapterLabel: 'Texto', sceneLabel: 'Trecho',
    suggestedGoal: 30000, featuredTools: ['analise', 'leitura', 'estatisticas'],
    dialogueMetrics: false, starterNotes: [] },
  { id: 'nao-ficcao', label: 'Ensaio e não ficção', hint: 'Ideias, argumentos e referências.',
    structure: 'capitulos-secoes', chapterLabel: 'Capítulo', sceneLabel: 'Seção',
    suggestedGoal: 60000, featuredTools: ['fichas', 'analise', 'buscar'],
    dialogueMetrics: false, starterNotes: ['Referências'] },
  { id: 'infantil-juvenil', label: 'Infantil e juvenil', hint: 'Capítulos curtos e linguagem direta.',
    structure: 'capitulos-cenas', chapterLabel: 'Capítulo', sceneLabel: 'Cena',
    suggestedGoal: 30000, featuredTools: ['leitura', 'oficina', 'fichas'],
    dialogueMetrics: true, starterNotes: [] },
  { id: 'outro', label: 'Outro', hint: 'Prefiro não dizer, ou é outro tipo de escrita.',
    structure: 'capitulos-cenas', chapterLabel: 'Capítulo', sceneLabel: 'Cena',
    suggestedGoal: 0, featuredTools: [],
    dialogueMetrics: true, starterNotes: [] },
];

const BY_ID = new Map(GENRES.map((g) => [g.id, g]));

/** Perfil padrão: livros antigos sem categoria e escolha "Outro". */
export const DEFAULT_GENRE: GenreProfile = BY_ID.get('outro')!;

export function genreProfile(id: string | undefined): GenreProfile {
  return (id && BY_ID.get(id as GenreId)) || DEFAULT_GENRE;
}

/** Valida a lista vinda de backup/armazenamento (whitelist, sem repetir). */
export function normalizeGenres(raw: unknown): GenreId[] {
  if (!Array.isArray(raw)) return [];
  const out: GenreId[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && BY_ID.has(item as GenreId) && !out.includes(item as GenreId)) {
      out.push(item as GenreId);
    }
  }
  // "Outro" é exclusivo: se há gênero nomeado, ele sai.
  return out.length > 1 ? out.filter((g) => g !== 'outro') : out;
}

export interface BookGenreView {
  /** Perfis escolhidos (padrão quando o livro não tem categoria). */
  profiles: GenreProfile[];
  /** Perfil que manda na estrutura e nos rótulos (o primeiro). */
  main: GenreProfile;
  /** Ferramentas em destaque (união dos gêneros). */
  featuredTools: Set<string>;
  /** Métricas de diálogo fazem sentido para algum dos gêneros? */
  dialogueMetrics: boolean;
  /** Meta típica sugerida (a maior entre os gêneros; 0 = nenhuma). */
  suggestedGoal: number;
  /** Rótulos para mostrar na biblioteca ("Ficção científica · Drama"). */
  label: string;
}

export function bookGenres(genres: GenreId[] | undefined): BookGenreView {
  const ids = normalizeGenres(genres);
  const profiles = ids.length ? ids.map((id) => BY_ID.get(id)!) : [DEFAULT_GENRE];
  return {
    profiles,
    main: profiles[0],
    featuredTools: new Set(profiles.flatMap((g) => g.featuredTools)),
    dialogueMetrics: profiles.some((g) => g.dialogueMetrics),
    suggestedGoal: Math.max(0, ...profiles.map((g) => g.suggestedGoal)),
    label: ids.length ? profiles.map((g) => g.label).join(' · ') : '',
  };
}
