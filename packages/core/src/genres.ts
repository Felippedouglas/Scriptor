/**
 * Gêneros do livro (0.10.0; simplificado na 0.11.0).
 *
 * Ao criar um livro, a pessoa escolhe um ou mais tipos de escrita
 * (ou "Outro", para não dizer). O gênero só identifica o livro e dá
 * os nomes usados ao criar itens novos (ex.: "Poema" em poesia):
 * todos os gêneros têm as mesmas ferramentas, sem destaque nem
 * métrica condicional. Estrutura inicial, fichas e meta vêm do
 * layout escolhido na criação (ver layouts.ts). Livros de versões
 * anteriores, sem o campo, usam o perfil padrão ("outro"). A
 * categoria pode ser alterada a qualquer momento em
 * Ferramentas → Livro, sem tocar no texto.
 */

export type GenreId =
  | 'romance' | 'drama' | 'ficcao-cientifica' | 'fantasia'
  | 'suspense' | 'terror' | 'aventura' | 'poesia' | 'cronica'
  | 'nao-ficcao' | 'infantil-juvenil' | 'outro';

export interface GenreProfile {
  id: GenreId;
  label: string;
  /** Frase curta mostrada na escolha do gênero. */
  hint: string;
  /** Rótulo do item de capítulo ao criar (ex.: "Poema"). */
  chapterLabel: string;
  /** Rótulo do item de cena ao criar (ex.: "Seção"). */
  sceneLabel: string;
}

export const GENRES: GenreProfile[] = [
  { id: 'romance', label: 'Romance', hint: 'História longa, personagens e arco narrativo.',
chapterLabel: 'Capítulo', sceneLabel: 'Cena', },
  { id: 'drama', label: 'Drama', hint: 'Conflitos, relações e emoções no centro.',
chapterLabel: 'Capítulo', sceneLabel: 'Cena', },
  { id: 'ficcao-cientifica', label: 'Ficção científica', hint: 'Mundos, tecnologia e cronologia própria.',
chapterLabel: 'Capítulo', sceneLabel: 'Cena', },
  { id: 'fantasia', label: 'Fantasia', hint: 'Mundo inventado, magia e jornadas.',
chapterLabel: 'Capítulo', sceneLabel: 'Cena', },
  { id: 'suspense', label: 'Suspense e mistério', hint: 'Pistas, tensão e revelações.',
chapterLabel: 'Capítulo', sceneLabel: 'Cena', },
  { id: 'terror', label: 'Terror', hint: 'Medo, atmosfera e o desconhecido.',
chapterLabel: 'Capítulo', sceneLabel: 'Cena', },
  { id: 'aventura', label: 'Aventura', hint: 'Ação, viagens e ritmo rápido.',
chapterLabel: 'Capítulo', sceneLabel: 'Cena', },
  { id: 'poesia', label: 'Poesia', hint: 'Poemas curtos, ritmo e imagem.',
chapterLabel: 'Poema', sceneLabel: 'Texto', },
  { id: 'cronica', label: 'Crônica e contos', hint: 'Textos curtos e independentes.',
chapterLabel: 'Texto', sceneLabel: 'Trecho', },
  { id: 'nao-ficcao', label: 'Ensaio e não ficção', hint: 'Ideias, argumentos e referências.',
chapterLabel: 'Capítulo', sceneLabel: 'Seção', },
  { id: 'infantil-juvenil', label: 'Infantil e juvenil', hint: 'Capítulos curtos e linguagem direta.',
chapterLabel: 'Capítulo', sceneLabel: 'Cena', },
  { id: 'outro', label: 'Outro', hint: 'Prefiro não dizer, ou é outro tipo de escrita.',
chapterLabel: 'Capítulo', sceneLabel: 'Cena', },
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
  /** Rótulos para mostrar na biblioteca ("Ficção científica · Drama"). */
  label: string;
}

export function bookGenres(genres: GenreId[] | undefined): BookGenreView {
  const ids = normalizeGenres(genres);
  const profiles = ids.length ? ids.map((id) => BY_ID.get(id)!) : [DEFAULT_GENRE];
  return {
    profiles,
    main: profiles[0],
    label: ids.length ? profiles.map((g) => g.label).join(' · ') : '',
  };
}
