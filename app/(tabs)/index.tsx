import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Link, router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { PosterRow } from '@/components/PosterRow';
import { C } from '@/constants/theme';
import { useSettings } from '@/lib/settings';
import { MetaProvider, useMeta } from '@/lib/meta';

export default function Home() {
  const { allDebridKey } = useSettings();
  const { provider, cacheKey } = useMeta();

  return (
    <ScrollView style={{ backgroundColor: C.bg }} contentContainerStyle={{ paddingBottom: 40 }}>
      <Hero provider={provider} cacheKey={cacheKey} />
      {!allDebridKey && (
        <Pressable onPress={() => router.push('/settings')} style={styles.banner}>
          <Text style={styles.bannerText}>Connect AllDebrid in Settings to play streams →</Text>
        </Pressable>
      )}
      {provider.homeRows().map((r) => (
        <PosterRow key={`${cacheKey}-${r.key}`} title={r.title} queryKey={['home', cacheKey, r.key]} queryFn={r.load} />
      ))}
    </ScrollView>
  );
}

function Hero({ provider, cacheKey }: { provider: MetaProvider; cacheKey: string }) {
  const { width } = useWindowDimensions();
  const q = useQuery({ queryKey: ['hero', cacheKey], queryFn: provider.hero, staleTime: 30 * 60 * 1000 });
  const item = q.data;
  const height = Math.min(width * 1.15, 520);
  if (!item) return <View style={{ height: height * 0.6 }} />;
  const type = item.type;
  return (
    <Link href={{ pathname: '/title/[type]/[id]', params: { type, id: item.id } }} asChild>
      <Pressable style={{ height }}>
        <Image source={item.backdrop} style={StyleSheet.absoluteFill} contentFit="cover" />
        <LinearGradient colors={['rgba(11,11,16,0.2)', 'rgba(11,11,16,0.1)', C.bg]} style={StyleSheet.absoluteFill} />
        <View style={styles.heroText}>
          <Text style={styles.heroKicker}>{provider.id === 'tmdb' ? '#1 TRENDING TODAY' : 'MOST POPULAR'}</Text>
          <Text style={styles.heroTitle} numberOfLines={2}>
            {item.title}
          </Text>
          <Text style={styles.heroMeta}>
            {[item.year, type === 'tv' ? 'Series' : 'Movie', item.rating > 0 ? `★ ${item.rating.toFixed(1)}` : null].filter(Boolean).join(' · ')}
          </Text>
          <Text style={styles.heroOverview} numberOfLines={3}>
            {item.overview}
          </Text>
        </View>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  heroText: { position: 'absolute', left: 16, right: 16, bottom: 8 },
  heroKicker: { color: C.accent, fontWeight: '800', fontSize: 12, letterSpacing: 1 },
  heroTitle: { color: C.text, fontSize: 32, fontWeight: '900', marginTop: 4, letterSpacing: -0.5 },
  heroMeta: { color: C.dim, fontSize: 14, marginTop: 4 },
  heroOverview: { color: '#cfcfdc', fontSize: 14, lineHeight: 20, marginTop: 8 },
  banner: { marginHorizontal: 16, marginTop: 16, backgroundColor: C.accentSoft, borderRadius: 12, padding: 12 },
  bannerText: { color: C.text, fontWeight: '600' },
});
