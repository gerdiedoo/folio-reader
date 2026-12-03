import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useAppTheme } from '../AppTheme';
import { type } from '../theme';
import type { CatalogBook } from '../lib/catalog';
import { annaArchiveSearchUrl, archiveAddress, ARCHIVE_ADDRESSES, DEFAULT_ARCHIVE_ADDRESS, createArchiveAddressStore, type ArchiveAddressStorage } from '../lib/externalBookSearch';
import { Icon } from './ui/Icon';
import { ModalShell } from './ui/ModalShell';

export function ExternalBookSearch({ book, storage }: { book: Pick<CatalogBook, 'title' | 'author'>; storage?: ArchiveAddressStorage }) {
  const appName = process.env.EXPO_PUBLIC_APP_VARIANT === 'development' ? 'Folio Dev' : 'Folio';
  const palette = useAppTheme(), pending = useRef(false);
  const [error, setError] = useState<string>();
  const store = useMemo(() => storage ? createArchiveAddressStore(storage) : null, [storage]);
  const [address, setAddress] = useState(DEFAULT_ARCHIVE_ADDRESS), [draft, setDraft] = useState(DEFAULT_ARCHIVE_ADDRESS);
  const [choosing, setChoosing] = useState(false), [loading, setLoading] = useState(Boolean(storage)), [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0), [saving, setSaving] = useState(false), savingRef = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    let alive = true; setLoading(Boolean(store)); setLoadError(false);
    if (store) void store.load().then(value => { if (alive) { setAddress(value); setDraft(value); } }, () => { if (alive) setLoadError(true); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [store, attempt]);
  const open = async () => {
    if (pending.current || loading || loadError) return;
    pending.current = true; setError(undefined);
    try { await Linking.openURL(annaArchiveSearchUrl(book, address)); }
    catch { if (mounted.current) setError('The browser could not be opened. Try again or search in your browser.'); }
    finally { pending.current = false; }
  };
  const save = async () => {
    if (savingRef.current || loading || loadError) return;
    savingRef.current = true; setSaving(true); setError(undefined);
    try { const next = store ? await store.save(draft) : archiveAddress(draft); if (mounted.current) { setAddress(next); setDraft(next); setChoosing(false); } }
    catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : 'The address could not be saved. Retry.'); }
    finally { savingRef.current = false; if (mounted.current) setSaving(false); }
  };
  const openSite = async () => {
    if (pending.current) return;
    pending.current = true; setError(undefined);
    try { await Linking.openURL(archiveAddress(draft)); }
    catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : 'The site could not be opened.'); }
    finally { pending.current = false; }
  };
  const close = () => { if (!savingRef.current) { setChoosing(false); setError(undefined); } };
  const button = { minHeight: 48, minWidth: 48, justifyContent: 'center' as const, paddingHorizontal: 10 };
  return <View style={{ gap: 4, paddingVertical: 8 }}>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12 }}>
    <Pressable onPress={() => void open()} disabled={loading || loadError} accessibilityState={{ disabled: loading || loadError }} accessibilityRole="link" accessibilityLabel={`Search Anna’s Archive for ${book.title}`}
      accessibilityHint="Opens your browser" style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start' }}>
      <Icon name="open_in_new" size={16} color={palette.primary} />
      <Text style={{ ...type.labelMd, color: palette.primary }}>Search Anna’s Archive</Text>
    </Pressable>
    <Pressable onPress={() => { setDraft(address); setError(undefined); setChoosing(true); }} disabled={loading} accessibilityState={{ disabled: loading }} accessibilityRole="button" accessibilityLabel="Choose Anna’s Archive address" style={[button, { flexDirection: 'row', alignItems: 'center', gap: 4 }]}>
      <Text style={{ ...type.bodySm, color: palette.muted }}>{loading ? 'Checking address…' : address.replace('https://', '')}</Text><Icon name="expand_more" size={16} color={palette.muted} />
    </Pressable>
    </View>
    {loadError && <Pressable onPress={() => setAttempt(value => value + 1)} accessibilityRole="button" accessibilityLabel="Retry loading search address" style={button}><Text style={{ ...type.bodySm, color: palette.primary }}>Saved address unavailable · Retry</Text></Pressable>}
    <Text style={{ ...type.bodySm, color: palette.muted }}>{Platform.OS === 'android'
      ? `After downloading an EPUB, open or share it with ${appName} to add it to your Library.`
      : 'After downloading an EPUB, use Import EPUB in Library.'}</Text>
    {error && !choosing && <Text accessibilityRole="alert" style={{ ...type.bodySm, color: palette.onSurface }}>{error}</Text>}
    {choosing && <ModalShell onClose={close} align="center" cardStyle={{ maxHeight: '85%' }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 12 }}>
        <Text accessibilityRole="header" style={{ ...type.headlineSm, color: palette.onSurface }}>Search address</Text>
        <Text style={{ ...type.bodySm, color: palette.muted }}>Choose either address or paste another HTTPS site address. Your choice is saved on this device for this reading space.</Text>
        <View style={{ gap: 6 }}>{ARCHIVE_ADDRESSES.map(site => <Pressable key={site} onPress={() => setDraft(site)} disabled={saving || loading || loadError}
          accessibilityRole="radio" accessibilityLabel={`Use ${site.replace('https://', '')}`} accessibilityState={{ checked: draft.replace(/\/$/, '') === site, disabled: saving || loading || loadError }}
          style={[button, { borderWidth: 1, borderRadius: 8, borderColor: palette.border, backgroundColor: draft.replace(/\/$/, '') === site ? palette.surfaceContainer : palette.surface }]}>
          <Text style={{ ...type.labelMd, color: palette.onSurface }}>{site.replace('https://', '')}</Text>
        </Pressable>)}</View>
        <TextInput value={draft} onChangeText={setDraft} editable={!saving && !loading && !loadError} autoCapitalize="none" autoCorrect={false} keyboardType="url" maxLength={2000}
          accessibilityLabel="Anna’s Archive site address" placeholder="https://example.org" placeholderTextColor={palette.muted}
          style={{ ...type.bodyMd, minHeight: 48, padding: 10, borderWidth: 1, borderRadius: 8, borderColor: palette.border, color: palette.onSurface }} />
        <Text style={{ ...type.bodySm, color: palette.muted }}>Open the site to check whether this address works on your network.</Text>
        {loadError && <Pressable onPress={() => setAttempt(value => value + 1)} accessibilityRole="button" accessibilityLabel="Retry loading search address" style={button}><Text style={{ color: palette.primary }}>Retry loading saved address</Text></Pressable>}
        {error && <Text accessibilityRole="alert" style={{ ...type.bodySm, color: palette.onSurface }}>{error}</Text>}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Pressable onPress={() => void openSite()} disabled={saving} accessibilityRole="link" accessibilityLabel="Open search site in browser" style={button}><Text style={{ ...type.labelMd, color: palette.primary }}>Open site</Text></Pressable>
          <Pressable onPress={() => void save()} disabled={saving || loading || loadError} accessibilityRole="button" accessibilityLabel="Save search address" accessibilityState={{ busy: saving, disabled: saving || loading || loadError }} style={button}><Text style={{ ...type.labelMd, color: palette.primary }}>{saving ? 'Saving…' : 'Save address'}</Text></Pressable>
          <Pressable onPress={close} disabled={saving} accessibilityRole="button" accessibilityLabel="Cancel search address changes" style={button}><Text style={{ ...type.labelMd, color: palette.muted }}>Cancel</Text></Pressable>
        </View>
      </ScrollView>
    </ModalShell>}
  </View>;
}
