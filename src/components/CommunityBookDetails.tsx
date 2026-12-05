import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useAppTheme } from '../AppTheme';
import { loadCatalogBookDetails, loadDiscoveryDetails, type CatalogBook } from '../lib/catalog';
import type { SharedBook } from '../lib/communityBooks';
import { type } from '../theme';
import type { Book } from '../types';
import { BookDescription } from './BookDescription';
import { ExpandableCover } from './BookCover';
import { Icon } from './ui/Icon';

export function CommunityBookDetails({ book, local, onOpenLibrary, onReviews }: {
  book: SharedBook; local?: Book; onOpenLibrary?: () => void; onReviews(): void;
}) {
  const palette = useAppTheme();
  const { width, fontScale } = useWindowDimensions();
  const [retry, setRetry] = useState(0);
  const [details, setDetails] = useState<CatalogBook>();
  const [error, setError] = useState(false);
  const workId = /^openlibrary-(OL\d+W)$/.exec(book.book_key)?.[1];
  const gutenbergId = /^gutenberg-(\d+)$/.exec(book.book_key)?.[1];
  const source = useMemo<CatalogBook | undefined>(() => {
    if (!workId && !gutenbergId) return undefined;
    return {
      id: book.book_key, title: book.title, author: book.author, coverUrl: local?.coverUrl
        || (gutenbergId ? `https://www.gutenberg.org/cache/epub/${gutenbergId}/pg${gutenbergId}.cover.medium.jpg` : ''),
      epubUrl: '', downloads: 0, subjects: [],
      ...(workId ? { source: 'openlibrary', catalogKind: 'work', openLibraryWorkId: workId } : { source: 'gutenberg' }),
    };
  }, [book.book_key, book.title, book.author, local?.coverUrl, workId, gutenbergId]);
  const shouldLoad = !!source && !local?.annotation?.trim();

  useEffect(() => {
    if (!source || !shouldLoad) return;
    const request = new AbortController();
    setError(false);
    const load = workId ? loadDiscoveryDetails : loadCatalogBookDetails;
    void load(source, request.signal).then(value => {
      if (!request.signal.aborted) setDetails(value);
    }, () => {
      if (!request.signal.aborted) setError(true);
    });
    return () => request.abort();
  }, [source, workId, shouldLoad, retry]);

  return <View style={styles.body}>
    <View style={[styles.hero, (width < 340 || fontScale > 1.4) && styles.stacked]}>
      <ExpandableCover book={{
        title: book.title, author: book.author,
        coverUrl: local?.coverUrl || details?.coverUrl || source?.coverUrl || '',
        coverTint: local?.coverTint, coverAlt: 'Cover of ' + book.title,
      }} style={local?.coverStyle ?? 'image'} containerStyle={{ width: Math.min(138, width * 0.34), aspectRatio: 2 / 3 }} />
      <View style={styles.copy}>
        <Text accessibilityRole="header" style={[type.headlineLg, { color: palette.onSurface }]}>{book.title}</Text>
        {!!book.author && <Text style={[type.bodyMd, { color: palette.muted }]}>{book.author}</Text>}
      </View>
    </View>

    <View style={styles.copy}>
      <Text accessibilityRole="header" style={[type.headlineSm, { color: palette.onSurface }]}>About this book</Text>
      <BookDescription value={local?.annotation?.trim() || details?.description}
        emptyText={error ? 'The description is temporarily unavailable.' : shouldLoad && !details ? 'Loading description…' : 'No description is available.'} />
      {error && <Pressable accessibilityRole="button" onPress={() => setRetry(count => count + 1)} style={styles.action}>
        <Text style={[type.labelLg, { color: palette.primary }]}>Retry description</Text>
      </Pressable>}
    </View>

    {onOpenLibrary && <Pressable accessibilityRole="button" onPress={onOpenLibrary}
      style={[styles.action, { backgroundColor: palette.surfaceContainer }]}>
      <Icon name="menu_book" size={20} color={palette.primary} />
      <Text style={[type.labelLg, { color: palette.primary }]}>Open in Library</Text>
    </Pressable>}
    <Pressable accessibilityRole="button" onPress={onReviews} style={[styles.action, { backgroundColor: palette.surfaceContainer }]}>
      <Text style={[type.labelLg, { color: palette.primary }]}>Ratings and reviews</Text>
      <Icon name="chevron_right" size={20} color={palette.primary} />
    </Pressable>
  </View>;
}

const styles = StyleSheet.create({
  body: { gap: 18 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  stacked: { flexDirection: 'column', alignItems: 'stretch' },
  copy: { flexShrink: 1, minWidth: 0, gap: 6 },
  action: { minHeight: 48, padding: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 12 },
});
