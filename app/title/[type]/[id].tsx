import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { PosterCard } from '@/components/PosterRow';
import { Button, Pill } from '@/components/ui';
import { C } from '@/constants/theme';
import { useDownloads } from '@/lib/downloads';
import { playDownload } from '@/lib/playLocal';
import { MediaType, MetaDetails, MetaEpisode, MetaProvider, useMeta } from '@/lib/meta';

export default function TitleScreen() {
  const { type, id } = useLocalSearchParams<{ type: MediaType; id: string }>();
  const { forId } = useMeta();
  const provider = forId(id);
  const { width } = useWindowDimensions();
  const { findDone } = useDownloads();

  const q = useQuery({
    queryKey: ['details', provider.id, type, id],
    queryFn: () => provider.details(type, id),
  });

  if (q.isLoading) return <ActivityIndicator color={C.accent} style={{ flex: 1, backgroundColor: C.bg }} />;
  if (q.error || !q.data)
    return (
      <View style={styles.center}>
        <Text style={{ color: C.bad }}>{(q.error as Error)?.message ?? 'Not found'}</Text>
      </View>
    );

  const d = q.data;
  const imdb = d.imdbId;
  const title = d.title;
  const match = { type, imdbId: imdb ?? undefined, tmdbId: d.tmdbId };
  const downloaded = type === 'movie' ? findDone(match) : undefined;

  const openStreams = (season?: number, episode?: number, epTitle?: string) => {
    if (!imdb) return;
    router.push({
      pathname: '/streams',
      params: {
        type,
        imdb,
        title,
        ...(season != null ? { season: String(season), episode: String(episode), epTitle: epTitle ?? '' } : {}),
        backdrop: d.backdrop ?? '',
        poster: d.poster ?? '',
        ...(d.tmdbId ? { tmdbId: String(d.tmdbId) } : {}),
      },
    });
  };

  return (
    <ScrollView style={{ backgroundColor: C.bg }} contentContainerStyle={{ paddingBottom: 60 }}>
      <View style={{ height: width * 0.75 }}>
        <Image source={d.backdrop} style={StyleSheet.absoluteFill} contentFit="cover" />
        <LinearGradient colors={['rgba(11,11,16,0.5)', 'transparent', C.bg]} style={StyleSheet.absoluteFill} />
      </View>
      <View style={styles.header}>
        <Image source={d.poster} style={styles.poster} contentFit="cover" />
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.meta}>
            {[d.year, d.runtime ? `${d.runtime} min` : null, type === 'tv' && d.seasons.length ? `${d.seasons.length} season${d.seasons.length === 1 ? '' : 's'}` : null]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {d.rating > 0 && <Pill text={`★ ${d.rating.toFixed(1)}`} color="#ffd166" />}
            {d.genres.slice(0, 3).map((g) => (
              <Pill key={g} text={g} />
            ))}
          </View>
        </View>
      </View>

      <View style={{ paddingHorizontal: 16, gap: 10, marginTop: 16 }}>
        {downloaded && <Button title="▶  Play downloaded" onPress={() => playDownload(downloaded)} />}
        {type === 'movie' && <Button kind={downloaded ? 'secondary' : 'primary'} title={imdb ? '▶  Find streams' : 'No IMDb ID: streams unavailable'} disabled={!imdb} onPress={() => openStreams()} />}
        {d.trailer && <Button title="Watch trailer" kind="secondary" onPress={() => WebBrowser.openBrowserAsync(`https://www.youtube.com/watch?v=${d.trailer}`)} />}
        {d.tagline ? <Text style={styles.tagline}>{d.tagline}</Text> : null}
        <Text style={styles.overview}>{d.overview}</Text>
      </View>

      {type === 'tv' && <Seasons show={d} provider={provider} onPick={(s, e, t) => openStreams(s, e, t)} hasImdb={!!imdb} />}

      {!!d.cast.length && (
        <View style={{ marginTop: 24 }}>
          <Text style={styles.h2}>Cast</Text>
          <FlatList
            horizontal
            data={d.cast}
            keyExtractor={(c, i) => `${i}-${c.name}`}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
            renderItem={({ item }) => (
              <View style={{ width: 80 }}>
                {item.photo ? (
                  <Image source={item.photo} style={styles.cast} contentFit="cover" />
                ) : (
                  <View style={[styles.cast, styles.initials]}>
                    <Text style={styles.initialsText}>{initials(item.name)}</Text>
                  </View>
                )}
                <Text style={styles.castName} numberOfLines={2}>
                  {item.name}
                </Text>
                {item.role ? (
                  <Text style={styles.castRole} numberOfLines={1}>
                    {item.role}
                  </Text>
                ) : null}
              </View>
            )}
          />
        </View>
      )}

      {!!d.similar.length && (
        <View style={{ marginTop: 24 }}>
          <Text style={styles.h2}>More like this</Text>
          <FlatList
            horizontal
            data={d.similar}
            keyExtractor={(r) => r.id}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
            renderItem={({ item }) => <PosterCard item={item} />}
          />
        </View>
      )}
    </ScrollView>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

function Seasons({
  show,
  provider,
  onPick,
  hasImdb,
}: {
  show: MetaDetails;
  provider: MetaProvider;
  onPick: (season: number, episode: number, title: string) => void;
  hasImdb: boolean;
}) {
  const seasons = show.seasons;
  const [season, setSeason] = useState(seasons[0]?.number ?? 1);
  useEffect(() => {
    if (seasons.length && !seasons.some((s) => s.number === season)) setSeason(seasons[0].number);
  }, [show.id]);

  const q = useQuery({ queryKey: ['season', provider.id, show.id, season], queryFn: () => provider.season(show, season) });
  const { findDone, findAny } = useDownloads();
  const today = new Date().toISOString().slice(0, 10);

  return (
    <View style={{ marginTop: 24 }}>
      <Text style={styles.h2}>Episodes</Text>
      {!hasImdb && <Text style={[styles.castRole, { marginHorizontal: 16 }]}>No IMDb ID for this show: streams unavailable.</Text>}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}>
        {seasons.map((s) => (
          <Pressable
            key={s.number}
            onPress={() => setSeason(s.number)}
            style={[styles.chip, season === s.number && { backgroundColor: C.accent, borderColor: C.accent }]}>
            <Text style={{ color: season === s.number ? C.text : C.dim, fontWeight: '600' }}>Season {s.number}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {q.isLoading ? (
        <ActivityIndicator color={C.accent} style={{ marginTop: 20 }} />
      ) : (
        <View style={{ paddingHorizontal: 16, marginTop: 12, gap: 10 }}>
          {q.data?.map((ep: MetaEpisode) => {
            const aired = !ep.airDate || ep.airDate <= today;
            const meta = { type: 'tv' as const, imdbId: show.imdbId ?? undefined, tmdbId: show.tmdbId, season: ep.season, episode: ep.episode };
            const done = findDone(meta);
            const dl = findAny(meta);
            return (
              <Pressable
                key={ep.id}
                disabled={!done && (!hasImdb || !aired)}
                onPress={() => (done ? playDownload(done) : onPick(ep.season, ep.episode, ep.title))}
                onLongPress={() => done && onPick(ep.season, ep.episode, ep.title)}
                style={({ pressed }) => [styles.episode, { opacity: !aired ? 0.45 : pressed ? 0.7 : 1 }]}>
                <View style={styles.still}>
                  {ep.still && <Image source={ep.still} style={StyleSheet.absoluteFill} contentFit="cover" />}
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={styles.epTitle} numberOfLines={1}>
                    {ep.episode}. {ep.title}
                  </Text>
                  <Text style={styles.castRole}>
                    {done ? '⬇ Downloaded · ' : dl && dl.status !== 'error' ? '⬇ Downloading · ' : ''}
                    {aired ? [ep.airDate, ep.runtime ? `${ep.runtime}m` : null].filter(Boolean).join(' · ') : `Airs ${ep.airDate}`}
                  </Text>
                  <Text style={styles.epOverview} numberOfLines={2}>
                    {ep.overview}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg },
  header: { flexDirection: 'row', gap: 14, paddingHorizontal: 16, marginTop: -70, alignItems: 'flex-end' },
  poster: { width: 110, height: 165, borderRadius: 10, backgroundColor: C.card },
  title: { color: C.text, fontSize: 24, fontWeight: '900', letterSpacing: -0.3 },
  meta: { color: C.dim, fontSize: 14 },
  tagline: { color: C.dim, fontStyle: 'italic', fontSize: 15 },
  overview: { color: '#d4d4e0', fontSize: 15, lineHeight: 22 },
  h2: { color: C.text, fontSize: 19, fontWeight: '700', marginHorizontal: 16, marginBottom: 10 },
  cast: { width: 80, height: 110, borderRadius: 8, backgroundColor: C.card },
  castName: { color: C.text, fontSize: 12, fontWeight: '600', marginTop: 5 },
  castRole: { color: C.dim, fontSize: 11 },
  initials: { alignItems: 'center', justifyContent: 'center' },
  initialsText: { color: C.dim, fontSize: 22, fontWeight: '700' },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  episode: { flexDirection: 'row', gap: 12, backgroundColor: C.card, borderRadius: 12, padding: 8 },
  still: { width: 128, height: 72, borderRadius: 8, overflow: 'hidden', backgroundColor: C.cardHi },
  epTitle: { color: C.text, fontWeight: '700', fontSize: 14 },
  epOverview: { color: C.dim, fontSize: 12, lineHeight: 16 },
});
