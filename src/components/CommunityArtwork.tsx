import React, { createContext, useContext } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../AppTheme';
import type { SharedBook } from '../lib/communityBooks';
import { type } from '../theme';
import type { Book } from '../types';
import { BookCover } from './BookCover';

export type CommunityJacket = Pick<Book, 'coverUrl' | 'coverStyle' | 'coverTint'>;
export const JacketContext = createContext<ReadonlyMap<string, CommunityJacket>>(new Map());

export function Jacket({ book, width }: { book: SharedBook; width?: number }) {
  const local = useContext(JacketContext).get(book.book_key);
  const gutenbergId = /^gutenberg-(\d+)$/.exec(book.book_key)?.[1];
  const coverUrl = local?.coverUrl || (gutenbergId ? `https://www.gutenberg.org/cache/epub/${gutenbergId}/pg${gutenbergId}.cover.medium.jpg` : '');
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: width ?? '100%', aspectRatio: 2 / 3 }}>
    <BookCover style={local?.coverStyle ?? 'image'} size="compact" fallback="illustration"
      book={{ title: book.title, author: book.author, coverAlt: '', coverUrl, coverTint: local?.coverTint }} containerStyle={{ flex: 1 }} />
  </View>;
}

export function ReviewRow({ book, handle, rating, body, showBook, onPress, disabled }: {
  book: SharedBook; handle: string; rating: number | null; body: string; showBook: boolean; onPress?: () => void; disabled?: boolean;
}) {
  const p = useAppTheme();
  const accessibilityLabel = [showBook && book.title, showBook && book.author, '@' + handle,
    rating !== null && rating + ' / 5 stars', body].filter(Boolean).join('. ');
  const content = <>
    {showBook && <Jacket book={book} width={76} />}
    <View style={s.copy}>
      {showBook && <Text style={[type.headlineSm, { color: p.onSurface }]}>{book.title}</Text>}
      {showBook && !!book.author && <Text style={[type.bodySm, { color: p.muted }]}>{book.author}</Text>}
      <View style={s.byline}>
        <Text style={[type.labelMd, { color: p.muted }]}>@{handle}</Text>
        {rating !== null && <Text style={{ color: p.primary, fontSize: 17 }}>{'★'.repeat(rating)}{'☆'.repeat(5 - rating)}</Text>}
      </View>
      {!!body && <Text style={[type.editorialMd, { color: p.onSurface }]}>{body}</Text>}
    </View>
  </>;
  const style = [s.review, { borderBottomColor: p.border }];
  return onPress
    ? <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} disabled={disabled} onPress={onPress} style={style}>{content}</Pressable>
    : <View accessible accessibilityLabel={accessibilityLabel} style={style}>{content}</View>;
}

export function BookMasthead({ book }: { book: SharedBook }) {
  const p = useAppTheme();
  return <View style={[s.hero, { borderColor: p.border, backgroundColor: p.surface }]}>
    <Jacket book={book} width={88} />
    <View style={s.copy}><Text accessibilityRole="header" style={[type.headlineMd, { color: p.onSurface }]}>{book.title}</Text>
      {!!book.author && <Text style={[type.bodyMd, { color: p.muted }]}>{book.author}</Text>}</View>
  </View>;
}

const s = StyleSheet.create({
  copy: { flex: 1, minWidth: 0, gap: 3 },
  byline: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 8, marginVertical: 3 },
  review: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12 },
});
