import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { useAppTheme } from '../AppTheme';
import type { CatalogBook } from '../lib/catalog';
import { sharedBook, type SharedBook } from '../lib/communityBooks';
import { discoveryMatchUrl, matchingDiscoveryWork, parseDiscoveryPage } from '../lib/openLibraryMetadata';
import { requestOpenLibrary } from '../lib/openLibraryRequest';
import type { Book } from '../types';
import { Icon } from './ui/Icon';

export type RenderCommunityBookDetails = (book: SharedBook, back: () => void, exit: () => void, reviews: (book: SharedBook) => void) => React.ReactNode;

export function CommunityBookDetails({ book, books, loadAdded, onBack, renderLibrary, renderBrowse }: {
  book: SharedBook;
  books: readonly Book[];
  loadAdded(): Promise<Record<string, string>>;
  onBack(): void;
  renderLibrary(book: Book): React.ReactNode;
  renderBrowse(book: CatalogBook): React.ReactNode;
}) {
  const palette = useAppTheme();
  const [added, setAdded] = useState<Record<string, string>>();
  const [catalog, setCatalog] = useState<CatalogBook>();
  const workId = /^openlibrary-(OL\d+W)$/.exec(book.book_key)?.[1];
  const fallback = useMemo<CatalogBook>(() => {
    const gutenbergId = /^gutenberg-(\d+)$/.exec(book.book_key)?.[1];
    const base = { id: book.book_key, title: book.title, author: book.author, coverUrl: '', epubUrl: '', subjects: [], downloads: 0 };
    return {
      ...base, catalogKind: 'work',
      ...(workId && { source: 'openlibrary', openLibraryWorkId: workId }),
      ...(gutenbergId && { epubEditions: [{ ...base, source: 'gutenberg',
        coverUrl: `https://www.gutenberg.org/cache/epub/${gutenbergId}/pg${gutenbergId}.cover.medium.jpg` }] }),
    };
  }, [book.book_key, book.title, book.author, workId]);
  const keys = [book.book_key, catalog?.id].filter((key): key is string => !!key);
  const linked = books.find(item => keys.includes(sharedBook(item, added).book_key)
    || keys.includes(sharedBook(item).book_key)
    || keys.some(key => added?.[key] === item.id || !!item.readingCopyOf && added?.[key] === item.readingCopyOf));
  const matches = linked || !added ? [] : books.filter(item => {
    const knownWork = /^openlibrary-OL\d+W$/.test(sharedBook(item, added).book_key);
    if (knownWork && (workId || catalog?.openLibraryWorkId)) return false;
    return matchingDiscoveryWork(catalog ?? fallback, {
      ...fallback, id: item.id, title: item.title, author: item.author,
      openLibraryWorkId: undefined, epubEditions: undefined,
    });
  });
  const local = linked ?? (matches.length === 1 ? matches[0] : undefined);

  useEffect(() => {
    let active = true;
    void loadAdded().then(value => { if (active) setAdded(value); }, () => { if (active) setAdded({}); });
    return () => { active = false; };
  }, [loadAdded]);

  const shouldResolve = !catalog && !local && !!added;
  useEffect(() => {
    if (!shouldResolve) return;
    const controller = new AbortController();
    void requestOpenLibrary(discoveryMatchUrl([fallback]), controller.signal, { timeoutMs: 5000, attempts: 1 }).then(value => {
      if (controller.signal.aborted) return;
      const matches = parseDiscoveryPage(value).books;
      const exact = workId ? matches.find(candidate => candidate.openLibraryWorkId === workId) : undefined;
      const matching = workId ? [] : matches.filter(candidate => matchingDiscoveryWork(candidate, fallback));
      const resolved = exact ?? (matching.length === 1 ? matching[0] : undefined);
      setCatalog(resolved ? { ...resolved, ...(fallback.epubEditions && { epubEditions: fallback.epubEditions }) } : fallback);
    }).catch(() => { if (!controller.signal.aborted) setCatalog(fallback); });
    return () => controller.abort();
  }, [fallback, shouldResolve, workId]);

  if (local) return <>{renderLibrary(local)}</>;
  if (catalog) return <>{renderBrowse(catalog)}</>;
  return <View style={{ flex: 1, paddingHorizontal: 16 }}>
    <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack}
      style={{ alignSelf: 'flex-start', padding: 12 }}>
      <Icon name="arrow_back" size={22} color={palette.onSurface} />
    </Pressable>
    <ActivityIndicator accessibilityLabel="Loading book details" color={palette.primary} />
  </View>;
}
