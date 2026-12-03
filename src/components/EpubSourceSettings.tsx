import React from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { useAppTheme } from '../AppTheme';
import { CATALOG_SOURCES } from '../lib/catalogProviders';
import { EPUB_SOURCE_IDS, type EpubSourceControls } from '../lib/epubSourcePreferences';
import { type } from '../theme';

export function EpubSourceSettings({ sources }: { sources: EpubSourceControls }) {
  const palette = useAppTheme(), locked = sources.status !== 'ready' || sources.saving;
  return <View style={{ gap: 12 }}>
    <Text accessibilityRole="header" style={{ ...type.headlineSm, color: palette.onSurface }}>Book sources</Text>
    <Text style={{ ...type.bodyMd, color: palette.muted }}>Choose where Folio checks for EPUBs when you open book details. Changes save automatically for this reading space.</Text>
    <Text style={{ ...type.bodySm, color: palette.muted }}>Open Library continues to provide the book catalog and covers. Turned-off EPUB sources are also disabled in Browse filters.</Text>
    {sources.status === 'loading' && !sources.saving && <Text accessibilityLiveRegion="polite" style={{ ...type.bodySm, color: palette.muted }}>Loading source choices…</Text>}
    {sources.error && <View style={{ gap: 4 }}><Text accessibilityRole="alert" style={{ ...type.bodySm, color: palette.onSurface }}>{sources.error}</Text>
      <Pressable onPress={sources.retry} disabled={sources.saving} accessibilityRole="button" accessibilityLabel="Retry loading book sources" style={{ minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' }}><Text style={{ ...type.labelMd, color: palette.primary }}>Retry</Text></Pressable></View>}
    {EPUB_SOURCE_IDS.map(id => {
      const source = CATALOG_SOURCES.find(source => source.id === id); if (!source) return null;
      return <View key={id} style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: palette.borderSoft, paddingVertical: 6 }}>
        <View style={{ flex: 1 }}><Text style={{ ...type.labelMd, color: palette.onSurface }}>{source.label}</Text><Text style={{ ...type.bodySm, color: palette.muted }}>{source.description}</Text></View>
        <Switch value={sources.enabled.includes(id)} onValueChange={enabled => void sources.toggle(id, enabled)} disabled={locked}
          accessibilityLabel={`Check ${source.label} for EPUBs`} accessibilityState={{ disabled: locked, checked: sources.enabled.includes(id) }}
          trackColor={{ false: palette.surfaceHighest, true: palette.primaryContainer }} thumbColor={palette.onPrimaryContainer} />
      </View>;
    })}
    <Text accessibilityLiveRegion="polite" style={{ ...type.bodySm, color: palette.muted }}>{sources.saving ? 'Saving source choices…' : sources.status === 'ready' ? sources.enabled.length ? `${sources.enabled.length} EPUB source${sources.enabled.length === 1 ? '' : 's'} enabled` : 'EPUB checks are off. Enable a source here to check availability.' : ''}</Text>
  </View>;
}
