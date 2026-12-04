import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AppPalette, useAppTheme } from '../AppTheme';
import { type } from '../theme';
import type { BookRemovalResult } from '../lib/bookRemoval';
import { ModalShell } from './ui/ModalShell';

export function BookRemovalDialog({ title, titles, onRemove, onClose }: ({ title: string; titles?: never } | { titles: readonly string[]; title?: never }) & {
  onRemove: () => Promise<BookRemovalResult>; onClose: () => void;
}) {
  const palette = useAppTheme(), styles = useMemo(() => createStyles(palette), [palette]);
  const names = titles ?? [title!], multiple = names.length > 1;
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const [showTitles, setShowTitles] = useState(false);
  const pending = useRef(false), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const close = () => { if (!pending.current) onClose(); };
  const remove = async () => {
    if (!mounted.current || pending.current) return;
    pending.current = true; setBusy(true); setError(null);
    try {
      const result = await onRemove();
      if (!mounted.current) return;
      if (result.removed) onClose(); else setError(result.message);
    } catch { if (mounted.current) setError(`Removal could not be confirmed. Check ${multiple ? 'these books' : 'this book'} in Library before trying again.`); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  };
  return <ModalShell onClose={close} maxWidth={360}>
    <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={styles.body}>
      <Text accessibilityRole="header" style={styles.title}>{multiple ? `Remove ${names.length} books?` : 'Remove book?'}</Text>
      {!multiple && <Text numberOfLines={2} style={styles.bookName}>{names[0]}</Text>}
      <Text style={styles.text}>Also removes saved files, bookmarks, highlights, notes and vocabulary. Account changes sync when online.</Text>
      {multiple && <Pressable onPress={() => setShowTitles(current => !current)} disabled={busy}
        accessibilityRole="button" accessibilityState={{ expanded: showTitles, disabled: busy }}
        style={styles.disclosure}><Text style={styles.link}>{showTitles ? 'Hide titles' : 'View selected titles'}</Text></Pressable>}
      {multiple && showTitles && names.map((name, index) => <Text key={index} style={styles.text}>{name}</Text>)}
      {error && <Text accessibilityRole="alert" style={styles.text}>{error}</Text>}
      <View style={styles.actions}>
        <Pressable onPress={close} disabled={busy} accessibilityRole="button" accessibilityLabel={multiple ? 'Keep these books' : 'Keep this book'} accessibilityState={{ disabled: busy }} style={styles.button}><Text style={styles.text}>Cancel</Text></Pressable>
        <Pressable onPress={remove} disabled={busy} accessibilityRole="button" accessibilityLabel={`Remove ${multiple ? `${names.length} books` : names[0]} from Library`} accessibilityState={{ disabled: busy, busy }} style={[styles.button, { backgroundColor: palette.danger }]}><Text style={styles.remove}>{busy ? 'Removing…' : multiple ? `Remove ${names.length}` : 'Remove'}</Text></Pressable>
      </View>
    </ScrollView>
  </ModalShell>;
}
const createStyles = (palette: AppPalette) => StyleSheet.create({
  body: { padding: 16, gap: 6 }, title: { ...type.headlineSm, color: palette.onSurface }, bookName: { ...type.labelLg, color: palette.onSurface }, text: { ...type.bodySm, color: palette.muted },
  disclosure: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center' }, link: { ...type.labelMd, color: palette.primary },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginTop: 4 }, button: { minHeight: 44, paddingHorizontal: 16, paddingVertical: 6, borderRadius: 8, backgroundColor: palette.surfaceContainer, alignItems: 'center', justifyContent: 'center' }, remove: { ...type.labelMd, color: '#fff' },
});
