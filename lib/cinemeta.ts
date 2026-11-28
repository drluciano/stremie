/**
 * Cinemeta: Stremio's official metadata addon. Free, no API key, IMDb IDs.
 *
 *   GET {base}/catalog/{movie|series}/{top|imdbRating|year}[/{extra}].json  -> { metas: [...] }
 *       extra is "genre=Action&skip=100" or "search=dune" (URL-encoded values)
 *   GET {base}/meta/{movie|series}/{tt…}.json                              -> { meta: {...} }
 *
 * Series metas include every episode in `videos`, so seasons need no extra request.
 * Images come from metahub (Stremio's image CDN), keyed by IMDb ID.
 */
import type { DiscoverSort, MediaType, MetaDetails, MetaEpisode, MetaItem, MetaProvider, Option, Page } from './meta';

export const CINEMETA_URL = 'https://v3-cinemeta.strem.io';
const METAHUB = 'https://images.metahub.space';

export class CinemetaError extends Error {}

type RawVideo = {
  id: string;
  season?: number;
  episode?: number;
  number?: number;
  name?: string;
  title?: string;
  overview?: string;
  description?: string;
  thumbnail?: string;
  released?: string;
  firstAired?: string;
};

type RawMeta = {
  id: string;
  imdb_id?: string;
  type: string;
  name: string;
  poster?: string;
  background?: string;
  description?: string;
  releaseInfo?: string | number;
  year?: string | number;
  released?: string;
  imdbRating?: string | number;
  runtime?: string;
  genres?: string[];
  genre?: string[];
  cast?: string[];
  director?: string[];
  links?: { name: string; category: string }[];
  trailers?: { source: string; type?: string }[];
  trailerStreams?: { ytId: string; title?: string }[];
  videos?: RawVideo[];
};

const stremioType = (t: MediaType) => (t === 'tv' ? 'series' : 'movie');
const appType = (t: string): MediaType => (t === 'series' ? 'tv' : 'movie');

async function get<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${CINEMETA_URL}${path}`, { headers: { accept: 'application/json' } });
  } catch {
    throw new CinemetaError('Could not reach Cinemeta. Check your connection.');
  }
  if (!res.ok) throw new CinemetaError(`Cinemeta request failed (${res.status})`);
  return res.json();
}

function extras(e: Record<string, string | number | undefined>) {
  const parts = Object.entries(e)
    .filter(([, v]) => v !== undefined && v !== '' && v !== 0)
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return parts.length ? `/${parts.join('&')}` : '';
}

const imdbOf = (m: RawMeta) => (m.imdb_id || m.id || '').split(':')[0];
const yearFrom = (m: RawMeta) => String(m.releaseInfo ?? m.year ?? m.released ?? '').match(/\d{4}/)?.[0] ?? '';
const ratingFrom = (m: RawMeta) => {
  const n = parseFloat(String(m.imdbRating ?? ''));
  return Number.isFinite(n) ? n : 0;
};
const posterFor = (id: string, m?: RawMeta) => m?.poster || `${METAHUB}/poster/medium/${id}/img`;
const backdropFor = (id: string, m?: RawMeta) => m?.background || `${METAHUB}/background/medium/${id}/img`;

/** "142 min", "2h 22min", "45m" → minutes. */
function minutes(s?: string): number | null {
  if (!s) return null;
  const h = Number(s.match(/(\d+)\s*h/i)?.[1] ?? 0);
  const m = Number(s.match(/(\d+)\s*m/i)?.[1] ?? 0);
  const total = h * 60 + m || Number(s.match(/\d+/)?.[0] ?? 0);
  return total || null;
}

function toItem(m: RawMeta): MetaItem {
  const id = imdbOf(m);
  return {
    id,
    type: appType(m.type),
    title: m.name || 'Untitled',
    year: yearFrom(m),
    overview: m.description ?? '',
    poster: posterFor(id, m),
    backdrop: backdropFor(id, m),
    rating: ratingFrom(m),
  };
}

async function catalog(type: MediaType, id: string, e: Record<string, string | number | undefined> = {}): Promise<Page> {
  const skip = Number(e.skip ?? 0);
  const r = await get<{ metas?: RawMeta[] }>(`/catalog/${stremioType(type)}/${id}${extras(e)}.json`);
  const metas = (r.metas ?? []).filter((m) => imdbOf(m).startsWith('tt'));
  return { items: metas.map(toItem), next: metas.length ? skip + (r.metas?.length ?? 0) : undefined };
}

function toEpisode(v: RawVideo, imdbId: string): MetaEpisode | null {
  const episode = v.episode ?? v.number;
  if (v.season == null || episode == null) return null;
  const released = v.released || v.firstAired;
  return {
    id: v.id,
    season: v.season,
    episode,
    title: v.name || v.title || `Episode ${episode}`,
    overview: v.overview || v.description || '',
    still: v.thumbnail || (imdbId.startsWith('tt') ? `https://episodes.metahub.space/${imdbId}/${v.season}/${episode}/w780.jpg` : undefined),
    airDate: released ? released.slice(0, 10) : null,
    runtime: null,
  };
}

const GENRES = [
  'Action', 'Adventure', 'Animation', 'Biography', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Family', 'Fantasy',
  'History', 'Horror', 'Mystery', 'Romance', 'Sci-Fi', 'Sport', 'Thriller', 'War', 'Western',
];
const SERIES_GENRES = [...GENRES, 'Reality-TV', 'Talk-Show', 'Game-Show'].sort();
const thisYear = () => new Date().getFullYear();
const years = (): Option[] => Array.from({ length: 15 }, (_, i) => String(thisYear() - i)).map((y) => ({ id: y, label: y }));

const CATALOG_FOR: Record<DiscoverSort, string> = { popular: 'top', top: 'imdbRating', newest: 'year' };

export const cinemetaProvider: MetaProvider = {
  id: 'cinemeta',
  label: 'Cinemeta',
  hero: async () => (await catalog('movie', 'top')).items[0],
  homeRows: () => {
    const y = String(thisYear());
    return [
      { key: 'movie-top', title: 'Popular movies', load: () => catalog('movie', 'top') },
      { key: 'series-top', title: 'Popular series', load: () => catalog('tv', 'top') },
      { key: `movie-year-${y}`, title: `New movies of ${y}`, load: () => catalog('movie', 'year', { genre: y }) },
      { key: `series-year-${y}`, title: `New series of ${y}`, load: () => catalog('tv', 'year', { genre: y }) },
      { key: 'movie-featured', title: 'Featured movies', load: () => catalog('movie', 'imdbRating') },
      { key: 'series-featured', title: 'Featured series', load: () => catalog('tv', 'imdbRating') },
      { key: 'movie-action', title: 'Action movies', load: () => catalog('movie', 'top', { genre: 'Action' }) },
      { key: 'movie-comedy', title: 'Comedy movies', load: () => catalog('movie', 'top', { genre: 'Comedy' }) },
      { key: 'series-drama', title: 'Drama series', load: () => catalog('tv', 'top', { genre: 'Drama' }) },
    ];
  },
  // Cinemeta's "year" catalog filters by year instead of genre, so Newest swaps the chips for years.
  discoverFilters: (type, sort) =>
    sort === 'newest'
      ? { label: 'This year', options: years().slice(1) }
      : { label: 'All genres', options: (type === 'tv' ? SERIES_GENRES : GENRES).map((g) => ({ id: g, label: g })) },
  discover: ({ type, sort, filter }, skip) =>
    catalog(type, CATALOG_FOR[sort], { genre: sort === 'newest' ? filter ?? String(thisYear()) : filter ?? undefined, skip }),
  search: async (query) => {
    const [movies, series] = await Promise.all([
      catalog('movie', 'top', { search: query }),
      catalog('tv', 'top', { search: query }),
    ]);
    // Interleave so the best match of each type shows near the top.
    const out: MetaItem[] = [];
    for (let i = 0; i < Math.max(movies.items.length, series.items.length); i++) {
      if (movies.items[i]) out.push(movies.items[i]);
      if (series.items[i]) out.push(series.items[i]);
    }
    return out;
  },
  details: async (type, id): Promise<MetaDetails> => {
    const r = await get<{ meta?: RawMeta | null }>(`/meta/${stremioType(type)}/${encodeURIComponent(id)}.json`);
    const m = r.meta;
    if (!m) throw new CinemetaError('Title not found on Cinemeta.');
    const imdbId = imdbOf(m) || id;
    const episodes = (m.videos ?? [])
      .map((v) => toEpisode(v, imdbId))
      .filter((e): e is MetaEpisode => !!e)
      .sort((a, b) => a.season - b.season || a.episode - b.episode);
    const counts = new Map<number, number>();
    for (const e of episodes) if (e.season > 0) counts.set(e.season, (counts.get(e.season) ?? 0) + 1);
    const castNames = m.cast?.length ? m.cast : (m.links ?? []).filter((l) => l.category === 'Cast').map((l) => l.name);
    const directors = m.director?.length ? m.director : (m.links ?? []).filter((l) => l.category === 'Directors').map((l) => l.name);
    return {
      ...toItem(m),
      id: imdbId,
      type,
      imdbId: imdbId.startsWith('tt') ? imdbId : null,
      runtime: minutes(m.runtime),
      genres: m.genres ?? m.genre ?? [],
      tagline: directors.length ? `Directed by ${directors.slice(0, 2).join(', ')}` : undefined,
      trailer: m.trailers?.find((t) => !t.type || t.type === 'Trailer')?.source ?? m.trailerStreams?.[0]?.ytId,
      cast: castNames.slice(0, 20).map((name) => ({ name })),
      seasons: [...counts].map(([number, episodeCount]) => ({ number, episodeCount })),
      similar: [],
      episodes: type === 'tv' ? episodes : undefined,
    };
  },
  season: async (show, n) => (show.episodes ?? []).filter((e) => e.season === n),
};
