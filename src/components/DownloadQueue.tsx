import { type } from '../theme';
import React, { useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import type { DownloadJob } from '../lib/bookDownloads';
import { useAppTheme } from '../AppTheme';
import { BookDownloadProgress } from './BookDownloadProgress';
export interface DownloadControls { jobs: DownloadJob[]; enqueue: (item: DownloadJob['item']) => Promise<void>; cancel: () => void; retry: (id: string) => Promise<void>; remove: (id: string) => Promise<void>; error?: string }
export function DownloadQueue({ downloads }: { downloads: DownloadControls }) {
  const palette = useAppTheme();
  const { height } = useWindowDimensions();
  const [expanded, setExpanded] = useState(false);
  const active = downloads.jobs.find(job => job.state === 'downloading' || job.state === 'preparing');
  const waiting = downloads.jobs.filter(job => job.state === 'queued' || job.state === 'error');
  if (!active && !waiting.length && !downloads.error) return null;
  return <ScrollView style={{ maxHeight: Math.max(80, Math.min(260, height * 0.35)), flexGrow: 0 }} contentContainerStyle={{ gap: 4, paddingVertical: 6 }} keyboardShouldPersistTaps="handled">
    {downloads.error && <Text accessibilityRole="alert" style={{ ...type.bodySm, color: palette.onSurface }}>{downloads.error}</Text>}
    {active && <><Text numberOfLines={1} style={{ marginHorizontal: 20, color: palette.onSurface }}>{active.item.title}</Text><BookDownloadProgress phase={active.state as 'downloading' | 'preparing'} percent={active.progress} onCancel={downloads.cancel} /></>}
    {waiting.length > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Show download queue" accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)} style={{ marginHorizontal: 20, minHeight: 44, justifyContent: 'center' }}><Text style={{ ...type.labelSm, color: palette.primary }}>{waiting.filter(job => job.state === 'queued').length} queued · {waiting.filter(job => job.state === 'error').length} need attention</Text></Pressable>}
    {expanded && <View>{waiting.map(job => <View key={job.id} style={{ marginHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <View style={{ flex: 1, minWidth: 120 }}><Text style={{ ...type.bodySm, color: palette.onSurface }}>{job.item.title}</Text><Text style={{ ...type.bodySm, color: palette.muted }}>{job.state === 'queued' ? 'Queued' : job.error}</Text></View>
      {job.state === 'error' && <Pressable accessibilityRole="button" accessibilityLabel={`Retry download of ${job.item.title}`} onPress={() => void downloads.retry(job.id).catch(() => {})} style={{ minHeight: 44, minWidth: 44, paddingHorizontal: 4, justifyContent: 'center' }}><Text style={{ ...type.labelSm, color: palette.primary }}>Retry</Text></Pressable>}
      <Pressable accessibilityRole="button" accessibilityLabel={`Remove download of ${job.item.title}`} onPress={() => void downloads.remove(job.id).catch(() => {})} style={{ minHeight: 44, minWidth: 44, paddingHorizontal: 4, justifyContent: 'center' }}><Text style={{ ...type.labelSm, color: palette.primary }}>Remove</Text></Pressable>
    </View>)}</View>}
  </ScrollView>;
}
