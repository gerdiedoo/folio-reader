import React from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useAppTheme } from '../AppTheme';
import { type } from '../theme';
import type { IncomingState } from '../lib/useIncomingEpub';

export function IncomingEpubStatus({ state }: { state: IncomingState | null }) {
  const palette = useAppTheme();
  if (!state) return null;
  return <View style={{ marginHorizontal: 20, padding: 12, borderRadius: 10, gap: 8, backgroundColor: palette.surfaceContainer }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      {state.busy && <ActivityIndicator color={palette.primary} accessibilityLabel="Importing shared EPUB" />}
      <Text accessibilityLiveRegion="polite" style={{ ...type.bodySm, color: palette.onSurface, flex: 1 }}>{state.busy ? `Adding ${state.name}…` : state.error}</Text>
    </View>
    {!state.busy && <View style={{ flexDirection: 'row', gap: 16 }}>
      {state.retry && <Pressable onPress={state.retry} accessibilityRole="button" accessibilityLabel="Retry shared EPUB import" style={{ minHeight: 48, justifyContent: 'center' }}><Text style={{ ...type.labelMd, color: palette.primary }}>Retry</Text></Pressable>}
      {state.dismiss && <Pressable onPress={state.dismiss} accessibilityRole="button" accessibilityLabel="Dismiss shared EPUB import" style={{ minHeight: 48, justifyContent: 'center' }}><Text style={{ ...type.labelMd, color: palette.muted }}>Dismiss</Text></Pressable>}
    </View>}
  </View>;
}
