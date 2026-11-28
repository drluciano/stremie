/**
 * Source-agnostic metadata layer. Screens talk to a MetaProvider and never to TMDB or Cinemeta directly.
 *
 * - Cinemeta (Stremio's official metadata addon) is the default. It needs no key and uses IMDb IDs, the same
 *   IDs Torrentio and other stream addons use.
 * - TMDB is optional, used only when the person picks it in Settings and has a key.
 *
 * Title routes carry the provider's own ID: IMDb IDs ("tt…") are always looked up on Cinemeta and numeric IDs on
 * TMDB, so links keep working if the source is changed in Settings.
 */
import { useMemo } from 'react';

import { cinemetaProvider } from './cinemeta';
import { useSettings } from './settings';
import { MediaType, TmdbItem, backdrop, poster, titleOf, tmdbClient, typeOf, yearOf } from './tmdb';

export type { MediaType } from './tmdb';

import type { MetaSource } from './settings';
export type { MetaSource };

export type MetaItem = {
  /** Provider ID used in the title route: an IMDb ID for Cinemeta, a numeric TMDB ID for TMDB. */
  id: string;
  type: MediaType;
  title: string;
  year: string;
  overview: string;
  poster?: string;
  backdrop?: string;
  rating: number;
};

export type Person = { name: string; role?: string; photo?: string };
export type SeasonInfo = { number: number; episodeCount: number };

export type MetaEpisode = {
  id: string;
  season: number;
  episode: number;
  title: string;
  overview: string;
  still?: string;
  airDate: string | null;
  runtime: number | null;
};

export type MetaDetails = MetaItem & {
  imdbId: string | null;
  tmdbId?: number;
  runtime: number | null;
  genres: string[];
  tagline?: string;
  /** YouTube video ID. */
  trailer?: string;
  cast: Person[];
  seasons: SeasonInfo[];
  similar: MetaItem[];
  /** Every episode, when the source returns them with the show (Cinemeta does). */
  episodes?: MetaEpisode[];
};

export type Page = { items: MetaItem[]; next?: number };
export type HomeRow = { key: string; title: string; load: () => Promise<Page> };
export type DiscoverSort = 'popular' | 'newest' | 'top';
export type Option = { id: string; label: string };

export type MetaProvider = {
  id: MetaSource;
  label: string;
  hero: () => Promise<MetaItem | undefined>;
  homeRows: () => HomeRow[];
  /** Filter chips for Discover. A null id means "all". */
  discoverFilters: (type: MediaType, sort: DiscoverSort) => { label: string; options: Option[] };
  discover: (q: { type: MediaType; sort: DiscoverSort; filter: string | null }, page: number) => Promise<Page>;
  search: (query: string) => Promise<MetaItem[]>;
  details: (type: MediaType, id: string) => Promise<MetaDetails>;
  season: (show: MetaDetails, season: number) => Promise<MetaEpisode[]>;
};

// ---- TMDB adapter -------------------------------------------------------------------------------

const fromTmdb = (i: TmdbItem, fallbackType?: MediaType): MetaItem => ({
  id: String(i.id),
  type: i.media_type === 'movie' || i.media_type === 'tv' ? i.media_type : fallbackType ?? typeOf(i),
  title: titleOf(i),
  year: yearOf(i),
  overview: i.overview ?? '',
  poster: poster(i.poster_path),
  backdrop: backdrop(i.backdrop_path),
  rating: i.vote_average ?? 0,
});

const TMDB_MOVIE_GENRES: Option[] = [
  [28, 'Action'], [12, 'Adventure'], [16, 'Animation'], [35, 'Comedy'], [80, 'Crime'], [99, 'Documentary'],
  [18, 'Drama'], [14, 'Fantasy'], [27, 'Horror'], [9648, 'Mystery'], [10749, 'Romance'], [878, 'Sci-Fi'], [53, 'Thriller'],
].map(([id, label]) => ({ id: String(id), label: String(label) }));
const TMDB_TV_GENRES: Option[] = [
  [10759, 'Action'], [16, 'Animation'], [35, 'Comedy'], [80, 'Crime'], [99, 'Documentary'], [18, 'Drama'],
  [10751, 'Family'], [10762, 'Kids'], [9648, 'Mystery'], [10765, 'Sci-Fi & Fantasy'], [10764, 'Reality'],
].map(([id, label]) => ({ id: String(id), label: String(label) }));

export function tmdbProvider(key: string | null): MetaProvider {
  const tmdb = tmdbClient(key);
  const page = (r: { page: number; total_pages: number; results: TmdbItem[] }, type?: MediaType): Page => ({
    items: r.results.filter((i) => i.media_type !== 'person').map((i) => fromTmdb(i, type)),
    next: r.page < r.total_pages ? r.page + 1 : undefined,
  });
  return {
    id: 'tmdb',
    label: 'TMDB',
    hero: async () => {
      const r = await tmdb.trending('all', 'day');
      const i = r.results.find((x) => x.backdrop_path && x.media_type !== 'person');
      return i && fromTmdb(i);
    },
    homeRows: () => [
      { key: 'trending-all', title: 'Trending this week', load: async () => page(await tmdb.trending('all', 'week')) },
      { key: 'movie-now_playing', title: 'New in theaters', load: async () => page(await tmdb.list('movie', 'now_playing'), 'movie') },
      { key: 'movie-popular', title: 'Popular movies', load: async () => page(await tmdb.list('movie', 'popular'), 'movie') },
      { key: 'trending-tv', title: 'Trending series', load: async () => page(await tmdb.trending('tv', 'week'), 'tv') },
      { key: 'tv-on_the_air', title: 'Airing this week', load: async () => page(await tmdb.list('tv', 'on_the_air'), 'tv') },
      { key: 'tv-popular', title: 'Popular series', load: async () => page(await tmdb.list('tv', 'popular'), 'tv') },
      { key: 'movie-upcoming', title: 'Upcoming movies', load: async () => page(await tmdb.list('movie', 'upcoming'), 'movie') },
      { key: 'movie-top_rated', title: 'Top rated movies', load: async () => page(await tmdb.list('movie', 'top_rated'), 'movie') },
      { key: 'tv-top_rated', title: 'Top rated series', load: async () => page(await tmdb.list('tv', 'top_rated'), 'tv') },
    ],
    discoverFilters: (type) => ({ label: 'All genres', options: type === 'movie' ? TMDB_MOVIE_GENRES : TMDB_TV_GENRES }),
    discover: async ({ type, sort, filter }, p) => {
      const today = new Date().toISOString().slice(0, 10);
      const dateField = type === 'tv' ? 'first_air_date' : 'primary_release_date';
      const sortBy = sort === 'popular' ? 'popularity.desc' : sort === 'top' ? 'vote_average.desc' : `${dateField}.desc`;
      const r = await tmdb.discover(type, {
        page: p || 1,
        sort_by: sortBy,
        ...(filter ? { with_genres: filter } : {}),
        ...(sort === 'top' ? { 'vote_count.gte': 300 } : {}),
        ...(sort === 'newest' ? { [`${dateField}.lte`]: today, 'vote_count.gte': 20 } : {}),
      });
      return page(r, type);
    },
    search: async (query) => {
      const r = await tmdb.search(query);
      return r.results.filter((i) => i.media_type === 'movie' || i.media_type === 'tv').map((i) => fromTmdb(i));
    },
    details: async (type, id) => {
      const d = type === 'tv' ? await tmdb.tv(Number(id)) : await tmdb.movie(Number(id));
      const tv = type === 'tv' ? (d as Awaited<ReturnType<typeof tmdb.tv>>) : null;
      return {
        ...fromTmdb(d, type),
        type,
        imdbId: d.external_ids?.imdb_id || d.imdb_id || null,
        tmdbId: d.id,
        runtime: tv ? tv.episode_run_time?.[0] ?? null : d.runtime,
        genres: d.genres.map((g) => g.name),
        tagline: d.tagline || undefined,
        trailer: d.videos?.results.find((v) => v.site === 'YouTube' && v.type === 'Trailer')?.key,
        cast: (d.credits?.cast ?? []).slice(0, 20).map((c) => ({ name: c.name, role: c.character, photo: poster(c.profile_path, 'w185') })),
        seasons: (tv?.seasons ?? [])
          .filter((s) => s.season_number > 0 && s.episode_count > 0)
          .map((s) => ({ number: s.season_number, episodeCount: s.episode_count })),
        similar: (d.recommendations?.results ?? []).map((r) => fromTmdb(r, type)),
      };
    },
    season: async (show, n) => {
      const r = await tmdb.season(Number(show.id), n);
      return r.episodes.map((e) => ({
        id: String(e.id),
        season: e.season_number,
        episode: e.episode_number,
        title: e.name,
        overview: e.overview,
        still: backdrop(e.still_path, 'w300'),
        airDate: e.air_date,
        runtime: e.runtime,
      }));
    },
  };
}

// ---- Hook ---------------------------------------------------------------------------------------

export function useMeta() {
  const { metaSource, tmdbKey } = useSettings();
  return useMemo(() => {
    const tmdb = tmdbKey ? tmdbProvider(tmdbKey) : null;
    const provider = metaSource === 'tmdb' && tmdb ? tmdb : cinemetaProvider;
    /** The provider that owns a title ID: IMDb IDs go to Cinemeta, numeric IDs to TMDB. */
    const forId = (id: string): MetaProvider => (/^\d+$/.test(id) ? tmdb ?? tmdbProvider(null) : cinemetaProvider);
    const cacheKey = provider.id === 'tmdb' ? `tmdb-${tmdbKey!.slice(-6)}` : 'cinemeta';
    return { provider, forId, cacheKey };
  }, [metaSource, tmdbKey]);
}
