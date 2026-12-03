import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useAppTheme } from '../AppTheme';
import { type } from '../theme';
import type { CatalogBook } from '../lib/catalog';
import { annaArchiveSearchUrl, archiveAddress, ARCHIVE_DIRECTORY_URL, createArchiveAddressStore, emptyArchiveAddresses, findArchiveAddresses, type ArchiveAddresses, type ArchiveAddressStorage } from '../lib/externalBookSearch';
import { Icon } from './ui/Icon';
import { ModalShell } from './ui/ModalShell';

export function ExternalBookSearch({ book, storage }: { book: Pick<CatalogBook, 'title' | 'author'>; storage?: ArchiveAddressStorage }) {
  const appName = process.env.EXPO_PUBLIC_APP_VARIANT === 'development' ? 'Folio Dev' : 'Folio';
  const palette = useAppTheme(), pending = useRef(false), mounted = useRef(true), savingRef = useRef(false);
  const store = useMemo(() => storage ? createArchiveAddressStore(storage) : null, [storage]);
  const [saved, setSaved] = useState<ArchiveAddresses>(emptyArchiveAddresses);
  const [draft, setDraft] = useState(''), [choosing, setChoosing] = useState(false);
  const [loading, setLoading] = useState(Boolean(storage)), [loadError, setLoadError] = useState(false), [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false), [error, setError] = useState<string>(), [notice, setNotice] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]), [finding, setFinding] = useState(false), [directoryError, setDirectoryError] = useState<string>();
  const lookup = useRef<AbortController | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; lookup.current?.abort(); }; }, []);
  useEffect(() => {
    let alive = true; setLoading(Boolean(store)); setLoadError(false);
    if (store) void store.load().then(value => { if (alive) setSaved(value); }, () => { if (alive) setLoadError(true); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [store, attempt]);
  const choose = () => { setDraft(''); setError(undefined); setNotice(''); setChoosing(true); };
  const open = async () => {
    if (pending.current || loading || loadError) return;
    if (!saved.selected) { choose(); return; }
    pending.current = true; setError(undefined);
    try { await Linking.openURL(annaArchiveSearchUrl(book, saved.selected)); }
    catch { if (mounted.current) setError('The browser could not be opened. Try again or search in your browser.'); }
    finally { pending.current = false; }
  };
  const change = async (action: 'save' | 'select' | 'remove', value: string) => {
    if (savingRef.current || loading || loadError) return;
    let address: string;
    try { address = archiveAddress(value); } catch (cause) { setError((cause as Error).message); return; }
    savingRef.current = true; setSaving(true); setError(undefined); setNotice('');
    try {
      let next: ArchiveAddresses;
      if (store) next = await store[action](address);
      else if (action === 'remove') next = { ...saved, addresses: saved.addresses.filter(site => site !== address), selected: saved.selected === address ? null : saved.selected };
      else next = { ...saved, addresses: [...new Set([...saved.addresses, address])], selected: address };
      if (mounted.current) { setSaved(next); if (action === 'save') setDraft(''); setNotice(action === 'remove' ? 'Address removed.' : action === 'select' ? 'Search address selected.' : 'Address saved.'); }
    } catch (cause) {
      if (mounted.current) { setError(cause instanceof Error ? cause.message : 'The address change could not be confirmed. Reload your addresses.'); setLoadError(true); }
    } finally { savingRef.current = false; if (mounted.current) setSaving(false); }
  };
  const openUrl = async (value: string) => {
    if (pending.current) return;
    pending.current = true; setError(undefined);
    try { await Linking.openURL(value); }
    catch { if (mounted.current) setError('The browser could not be opened. Try again.'); }
    finally { pending.current = false; }
  };
  const openSite = () => { try { void openUrl(archiveAddress(draft || saved.selected)); } catch (cause) { setError((cause as Error).message); } };
  const findAddresses = async () => {
    if (lookup.current) return;
    const controller = new AbortController(); lookup.current = controller; setFinding(true); setDirectoryError(undefined);
    try { const addresses = await findArchiveAddresses(controller.signal); if (mounted.current && !controller.signal.aborted) setSuggestions(addresses); }
    catch { if (mounted.current && !controller.signal.aborted) setDirectoryError('Could not read address links from open-slum.org. Open the directory in your browser and paste an address below.'); }
    finally { if (lookup.current === controller) { lookup.current = null; if (mounted.current) setFinding(false); } }
  };
  const close = () => { if (!savingRef.current) { lookup.current?.abort(); lookup.current = null; setFinding(false); setChoosing(false); setError(undefined); } };
  const locked = saving || loading || loadError;
  const button = { minHeight: 48, minWidth: 48, justifyContent: 'center' as const, paddingHorizontal: 10 };
  const label = (address: string) => address.replace('https://', '');
  return <View style={{ gap: 4, paddingVertical: 8 }}>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12 }}>
      <Pressable onPress={() => void open()} disabled={loading || loadError} accessibilityState={{ disabled: loading || loadError }} accessibilityRole={saved.selected ? 'link' : 'button'} accessibilityLabel={`Search Anna’s Archive for ${book.title}`}
        accessibilityHint={saved.selected ? 'Opens your browser' : 'Choose a saved search address first'} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start' }}>
        <Icon name="open_in_new" size={16} color={palette.primary} /><Text style={{ ...type.labelMd, color: palette.primary }}>Search Anna’s Archive</Text>
      </Pressable>
      <Pressable onPress={choose} disabled={loading} accessibilityState={{ disabled: loading }} accessibilityRole="button" accessibilityLabel="Choose Anna’s Archive address" style={[button, { flexDirection: 'row', alignItems: 'center', gap: 4 }]}>
        <Text style={{ ...type.bodySm, color: palette.muted }}>{loading ? 'Loading addresses…' : saved.selected ? label(saved.selected) : 'Choose address'}</Text><Icon name="expand_more" size={16} color={palette.muted} />
      </Pressable>
    </View>
    {loadError && <Pressable onPress={() => setAttempt(value => value + 1)} accessibilityRole="button" accessibilityLabel="Retry loading search addresses" style={button}><Text style={{ ...type.bodySm, color: palette.primary }}>Saved addresses unavailable · Retry</Text></Pressable>}
    <Text style={{ ...type.bodySm, color: palette.muted }}>{Platform.OS === 'android' ? `After downloading an EPUB, open or share it with ${appName} to add it to your Library.` : 'After downloading an EPUB, use Import EPUB in Library.'}</Text>
    {error && !choosing && <Text accessibilityRole="alert" style={{ ...type.bodySm, color: palette.onSurface }}>{error}</Text>}
    {choosing && <ModalShell onClose={close} align="center" cardStyle={{ maxHeight: '85%' }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 12 }}>
        <Text accessibilityRole="header" style={{ ...type.headlineSm, color: palette.onSurface }}>Search addresses</Text>
        <Text style={{ ...type.bodySm, color: palette.muted }}>Save an HTTPS address, then tap a saved address to use it. {storage ? 'Choices are saved for this reading space on this device.' : 'Choices last for this session.'}</Text>
        {!saved.addresses.length && <Text style={{ ...type.bodySm, color: palette.muted }}>No saved addresses yet.</Text>}
        <View style={{ gap: 6 }}>{saved.addresses.map(site => <View key={site} style={{ flexDirection: 'row', borderWidth: 1, borderRadius: 8, borderColor: palette.border, backgroundColor: saved.selected === site ? palette.surfaceContainer : palette.surface }}>
          <Pressable onPress={() => void change('select', site)} disabled={locked} accessibilityRole="radio" accessibilityLabel={`Use ${label(site)}`} accessibilityState={{ checked: saved.selected === site, disabled: locked }} style={[button, { flex: 1 }]}>
            <Text style={{ ...type.labelMd, color: palette.onSurface }}>{label(site)}</Text>
          </Pressable>
          <Pressable onPress={() => void change('remove', site)} disabled={locked} accessibilityRole="button" accessibilityLabel={`Remove saved address ${label(site)}`} accessibilityState={{ disabled: locked }} style={[button, { alignItems: 'center' }]}><Icon name="delete_outline" size={17} color={palette.muted} /></Pressable>
        </View>)}</View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Pressable onPress={() => void findAddresses()} disabled={finding || locked} accessibilityRole="button" accessibilityLabel="Find addresses on open-slum.org" accessibilityState={{ disabled: finding || locked, busy: finding }} style={button}><Text style={{ ...type.labelMd, color: palette.primary }}>{finding ? 'Finding addresses…' : 'Find addresses'}</Text></Pressable>
          <Pressable onPress={() => void openUrl(ARCHIVE_DIRECTORY_URL)} disabled={saving} accessibilityRole="link" accessibilityLabel="Open open-slum.org in browser" style={button}><Text style={{ ...type.labelMd, color: palette.primary }}>open-slum.org ↗</Text></Pressable>
        </View>
        {!!suggestions.filter(site => !saved.addresses.includes(site)).length && <View style={{ gap: 4 }}>
          <Text style={{ ...type.bodySm, color: palette.muted }}>From open-slum.org · check availability on your network.</Text>
          {suggestions.filter(site => !saved.addresses.includes(site)).map(site => <Pressable key={site} onPress={() => void change('save', site)} disabled={locked} accessibilityRole="button" accessibilityLabel={`Save directory address ${label(site)}`} style={button}><Text style={{ ...type.labelMd, color: palette.primary }}>＋ {label(site)}</Text></Pressable>)}
        </View>}
        {directoryError && <Text accessibilityRole="alert" style={{ ...type.bodySm, color: palette.onSurface }}>{directoryError}</Text>}
        <TextInput value={draft} onChangeText={setDraft} editable={!locked} autoCapitalize="none" autoCorrect={false} keyboardType="url" maxLength={2000} accessibilityLabel="Anna’s Archive site address" placeholder="https://example.org" placeholderTextColor={palette.muted}
          style={{ ...type.bodyMd, minHeight: 48, padding: 10, borderWidth: 1, borderRadius: 8, borderColor: palette.border, color: palette.onSurface }} />
        {loadError && <Pressable onPress={() => setAttempt(value => value + 1)} accessibilityRole="button" accessibilityLabel="Retry loading search addresses" style={button}><Text style={{ color: palette.primary }}>Reload saved addresses</Text></Pressable>}
        {error && <Text accessibilityRole="alert" style={{ ...type.bodySm, color: palette.onSurface }}>{error}</Text>}
        {!!notice && <Text accessibilityLiveRegion="polite" style={{ ...type.bodySm, color: palette.muted }}>{notice}</Text>}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Pressable onPress={openSite} disabled={saving || (!draft && !saved.selected)} accessibilityRole="link" accessibilityLabel="Open search site in browser" style={button}><Text style={{ ...type.labelMd, color: palette.primary }}>Open site</Text></Pressable>
          <Pressable onPress={() => void change('save', draft)} disabled={locked || !draft.trim()} accessibilityRole="button" accessibilityLabel="Save search address" accessibilityState={{ busy: saving, disabled: locked || !draft.trim() }} style={button}><Text style={{ ...type.labelMd, color: palette.primary }}>{saving ? 'Saving…' : 'Save address'}</Text></Pressable>
          <Pressable onPress={close} disabled={saving} accessibilityRole="button" accessibilityLabel="Close search addresses" style={button}><Text style={{ ...type.labelMd, color: palette.muted }}>Done</Text></Pressable>
        </View>
      </ScrollView>
    </ModalShell>}
  </View>;
}
