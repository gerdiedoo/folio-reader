import React, { useEffect, useRef, useState } from 'react';
import { Linking, Platform, Pressable, Text, View } from 'react-native';
import { useAppTheme } from '../AppTheme';
import { type } from '../theme';
import type { CatalogBook } from '../lib/catalog';
import { annaArchiveSearchUrl } from '../lib/externalBookSearch';
import { Icon } from './ui/Icon';

export function ExternalBookSearch({ book }: { book: Pick<CatalogBook, 'title' | 'author'> }) {
  const appName = process.env.EXPO_PUBLIC_APP_VARIANT === 'development' ? 'Folio Dev' : 'Folio';
  const palette = useAppTheme(), pending = useRef(false);
  const [error, setError] = useState<string>();
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const open = async () => {
    if (pending.current) return;
    pending.current = true; setError(undefined);
    try { await Linking.openURL(annaArchiveSearchUrl(book)); }
    catch { if (mounted.current) setError('The browser could not be opened. Try again or search in your browser.'); }
    finally { pending.current = false; }
  };
  return <View style={{ gap: 4, paddingVertical: 8 }}>
    <Pressable onPress={() => void open()} accessibilityRole="link" accessibilityLabel={`Search Anna’s Archive for ${book.title}`}
      accessibilityHint="Opens your browser" style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start' }}>
      <Icon name="open_in_new" size={16} color={palette.primary} />
      <Text style={{ ...type.labelMd, color: palette.primary }}>Search Anna’s Archive</Text>
    </Pressable>
    <Text style={{ ...type.bodySm, color: palette.muted }}>{Platform.OS === 'android'
      ? `After downloading an EPUB, open or share it with ${appName} to add it to your Library.`
      : 'After downloading an EPUB, use Import EPUB in Library.'}</Text>
    {error && <Text accessibilityRole="alert" style={{ ...type.bodySm, color: palette.onSurface }}>{error}</Text>}
  </View>;
}
