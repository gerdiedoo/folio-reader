import { type } from '../theme';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text } from 'react-native';
import { ModalShell } from './ui/ModalShell';
import { useAppTheme } from '../AppTheme';
import type { ReadingUpgrade } from '../lib/readingUpgrade';
export function ReadingUpgradeSheet({ draft, onCancel, onConfirm }: { draft: ReadingUpgrade; onCancel: () => void; onConfirm: () => Promise<void> }) {
  const palette = useAppTheme(); const [busy, setBusy] = useState(false), [error, setError] = useState<string>();
  const pending = useRef(false), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const confirm = async () => { if (pending.current) return; pending.current = true; setBusy(true); setError(undefined); try { await onConfirm(); } catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : 'The new copy could not be completed. Your original is kept.'); } finally { pending.current = false; if (mounted.current) setBusy(false); } };
  return <ModalShell onClose={() => { if (!pending.current) onCancel(); }} maxWidth={480}><ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ padding: 20, gap: 12 }}>
    <Text accessibilityRole="header" style={{ ...type.headlineSm, color: palette.onSurface, fontSize: 20 }}>Prepare updated reading copy</Text>
    <Text style={{ ...type.bodyMd, color: palette.onSurface }}>A separate copy of {draft.book.title} will use the current renderer. Your original book and all its saved work stay in Library.</Text>
    <Text style={{ ...type.bodySm, color: palette.muted }}>{draft.highlights.length} highlights · {draft.vocabulary.length} vocabulary cards · {draft.bookmarks.length} bookmarks have unique matches.</Text>
    <Text style={{ ...type.bodySm, color: palette.muted }}>{draft.skipped} entries could not be matched safely and will remain only in the original copy. Reading starts at the beginning of the new copy.</Text>
    {error && <Text accessibilityRole="alert" style={{ ...type.bodyMd, color: palette.onSurface }}>{error}</Text>}
    <Pressable accessibilityRole="button" accessibilityLabel="Create updated reading copy" disabled={busy} accessibilityState={{ disabled: busy, busy }} onPress={() => void confirm()} style={{ minHeight: 48, justifyContent: 'center' }}><Text style={{ ...type.labelMd, color: palette.primary }}>{busy ? 'Saving…' : 'Create copy'}</Text></Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel="Cancel reading copy upgrade" disabled={busy} onPress={() => { if (!pending.current) onCancel(); }} style={{ minHeight: 48, justifyContent: 'center' }}><Text style={{ ...type.labelMd, color: palette.primary }}>Cancel</Text></Pressable>
  </ScrollView></ModalShell>;
}
