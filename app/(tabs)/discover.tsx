import { useInfiniteQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { PosterCard } from '@/components/PosterRow';
import { C } from '@/constants/theme';
import { DiscoverSort, MediaType, useMeta } from '@/lib/meta';

const SORTS = [
  ['popular', 'Popular'],
  ['newest', 'Newest'],
  ['top', 'Top rated'],
] as const;

export default function Discover() {
  const { provider, cacheKey } = useMeta();
  const { width } = useWindowDimensions();
  const [type, setType] = useState<MediaType>('movie');
  const [filter, setFilter] = useState<string | null>(null);
  const [sort, setSort] = useState<DiscoverSort>('popular');

  const cols = width > 700 ? 5 : 3;
  const cardW = (width - 32 - (cols - 1) * 12) / cols;

  const q = useInfiniteQuery({
    queryKey: ['discover', cacheKey, type, sort, filter],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => provider.discover({ type, sort, filter }, pageParam),
    getNextPageParam: (last) => last.next,
  });

  // Dedupe across pages: catalogs can shift between requests.
  const items = useMemo(() => {
    const seen = new Set<string>();
    return (q.data?.pages.flatMap((p) => p.items) ?? []).filter((i) => !seen.has(i.id) && !!seen.add(i.id));
  }, [q.data]);
  const filters = provider.discoverFilters(type, sort);

  return (
    <FlatList
      style={{ backgroundColor: C.bg }}
      data={items}
      key={cols}
      numColumns={cols}
      keyExtractor={(i) => i.id}
      columnWrapperStyle={{ gap: 12, paddingHorizontal: 16 }}
      contentContainerStyle={{ gap: 16, paddingBottom: 40 }}
      renderItem={({ item }) => <PosterCard item={item} width={cardW} />}
      onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && q.fetchNextPage()}
      onEndReachedThreshold={0.6}
      ListHeaderComponent={
        <View style={{ gap: 10, paddingTop: 8 }}>
          <Chips
            options={[['movie', 'Movies'], ['tv', 'Series']]}
            value={type}
            onChange={(v) => {
              setType(v as MediaType);
              setFilter(null);
            }}
          />
          <Chips
            options={SORTS}
            value={sort}
            onChange={(v) => {
              setSort(v);
              setFilter(null);
            }}
          />
          <Chips
            options={[['', filters.label], ...filters.options.map((o) => [o.id, o.label] as const)]}
            value={filter ?? ''}
            onChange={(v) => setFilter(v || null)}
          />
        </View>
      }
      ListEmptyComponent={
        q.isLoading ? (
          <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} />
        ) : (
          <Text style={{ color: C.dim, textAlign: 'center', marginTop: 40 }}>{q.error ? (q.error as Error).message : 'Nothing found.'}</Text>
        )
      }
      ListFooterComponent={q.isFetchingNextPage ? <ActivityIndicator color={C.accent} /> : undefined}
    />
  );
}

function Chips<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
      {options.map(([v, label]) => {
        const active = v === value;
        return (
          <Pressable key={String(v)} onPress={() => onChange(v)} style={[styles.chip, active && styles.chipActive]}>
            <Text style={[styles.chipText, active && { color: C.text }]}>{label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  chipActive: { backgroundColor: C.accent, borderColor: C.accent },
  chipText: { color: C.dim, fontWeight: '600', fontSize: 14 },
});
