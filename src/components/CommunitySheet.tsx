import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Image, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { randomUUID } from 'expo-crypto';
import { useAppTheme } from '../AppTheme';
import { type } from '../theme';
import { community, PAGE_SIZE, type Comment, type ConnectionKind, type ListPassage, type Reader, type ReadingList, type Review } from '../lib/community';
import { BookMasthead, Jacket, JacketContext, ReviewRow, type CommunityJacket } from './CommunityArtwork';
import type { CatalogBook } from '../lib/catalog';
import type { RenderCommunityBookDetails } from './CommunityBookDetails';
import type { Book, HighlightEntry } from '../types';
import { sharedBook, type SharedBook } from '../lib/communityBooks';
import { displayedBookProgress } from '../lib/libraryBrowser';
import { ProgressBar } from './ui/ProgressBar';
import { Icon } from './ui/Icon';
import { ModalShell } from './ui/ModalShell';

type Route = { screen: 'home' } | { screen: 'profile-settings' } | { screen: 'publish'; entry: HighlightEntry } | { screen: 'profile'; owner: string; handle: string } | { screen: 'readlist'; owner: string; handle?: string }
  | { screen: 'thread'; list: ReadingList; parent: Comment } | { screen: 'connections'; owner: string; kind: ConnectionKind } | { screen: 'list'; list: ReadingList } | { screen: 'book'; book: SharedBook } | { screen: 'book-details'; book: SharedBook };
type Actions = {
  library?: Book[]; me: string; profile: Reader | null; revision: number; busy: boolean;
  open: (route: Route) => void; back: () => void;
  run: (action: () => Promise<unknown>, message?: string, done?: () => void) => void;
};
const ActivePageContext = createContext(true);
const ActionsContext = createContext<Actions | null>(null);
const useActions = () => useContext(ActionsContext)!;
const reason = (e: unknown) => e instanceof Error ? e.message : 'Could not load this page. Try again.';
const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  group: { gap: 8 }, card: { padding: 14, borderRadius: 10, gap: 4 },
  profileRow: { minHeight: 56, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  profileLink: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  profileTabs: { flexDirection: 'row', flexWrap: 'wrap', borderBottomWidth: StyleSheet.hairlineWidth },
  profileTab: { flexGrow: 1, minHeight: 44, padding: 6, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2 },
  publicIdentity: { alignItems: 'center', gap: 12, marginBottom: 12 },
  publicAvatar: { width: 76, height: 76, borderRadius: 38 },
  centeredConnections: { alignItems: 'center', gap: 10 },
  follow: { alignSelf: 'center', minWidth: 166, minHeight: 46, borderRadius: 24, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  avatar: { width: 60, height: 60, borderRadius: 30 },
  button: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', alignItems: 'center', borderRadius: 8 },
  banner: { borderRadius: 20, padding: 20, gap: 16 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  monogram: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  signIn: { minHeight: 48, padding: 10, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  currentCard: { padding: 16, gap: 16, borderRadius: 16, flexDirection: 'row', alignItems: 'center' },
  profileCopy: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto', minWidth: 0, gap: 3 },
  notebook: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 14, minHeight: 76, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
  field: { ...type.bodyMd, borderWidth: 1, borderRadius: 8, padding: 10, minHeight: 44 },
});

function Label({ children, heading = false }: { children: React.ReactNode; heading?: boolean }) {
  const p = useAppTheme();
  return <Text accessibilityRole={heading ? 'header' : undefined} style={[heading ? type.headlineSm : type.bodyMd, { color: heading ? p.onSurface : p.muted }]}>{children}</Text>;
}
function Button({ label, onPress, disabled, primary, selected }: { label: string; onPress(): void; disabled?: boolean; primary?: boolean; selected?: boolean }) {
  const p = useAppTheme();
  const busy = useContext(ActionsContext)?.busy;
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: disabled || busy, selected }} disabled={disabled || busy} onPress={onPress}
    style={[styles.button, { opacity: disabled || busy ? 0.5 : 1, backgroundColor: primary ? p.primaryContainer : p.surfaceContainer }]}>
    <Text style={[type.labelLg, { color: primary ? p.onPrimaryContainer : p.onSurface }]}>{label}</Text>
  </Pressable>;
}
function Field({ label, value, change, max, multi }: { label: string; value: string; change(v: string): void; max: number; multi?: boolean }) {
  const p = useAppTheme();
  return <TextInput accessibilityLabel={label} placeholder={label} placeholderTextColor={p.muted} maxLength={max} autoCapitalize={multi ? 'sentences' : 'none'}
    editable={!useActions().busy} multiline={multi} value={value} onChangeText={change} style={[styles.field, { color: p.onSurface, borderColor: p.outline, minHeight: multi ? 80 : 44 }]} />;
}
function Tile({ title, caption, onPress }: { title: string; caption?: string; onPress(): void }) {
  const p = useAppTheme();
  return <Pressable accessibilityRole="button" disabled={useActions().busy} onPress={onPress} style={[styles.card, { backgroundColor: p.surfaceContainer }]}>
    <Text style={[type.labelLg, { color: p.onSurface }]}>{title}</Text>
    {!!caption && <Text style={[type.bodySm, { color: p.muted }]}>{caption}</Text>}
  </Pressable>;
}

// Discard old responses when navigating, changing pages, retrying or switching accounts.
function useLoad<T>(load: () => Promise<T>, revision: number) {
  const activePage = useContext(ActivePageContext) !== false;
  const [attempt, retry] = useState(0);
  const [state, set] = useState<{ loader: typeof load; value?: T; error?: string }>();
  const completed = useRef<{ load: typeof load; revision: number; attempt: number } | null>(null);
  useEffect(() => {
    if (!activePage) return;
    const previous = completed.current;
    if (previous?.load === load && previous.revision === revision && previous.attempt === attempt) return;
    let active = true;
    set(current => current?.loader === load ? { ...current, error: undefined } : undefined);
    void load().then(value => {
      if (!active) return;
      completed.current = { load, revision, attempt };
      set({ loader: load, value });
    }, e => {
      if (!active) return;
      completed.current = { load, revision, attempt };
      set({ loader: load, error: reason(e) });
    });
    return () => { active = false; };
  }, [load, revision, attempt, activePage]);
  return { ...(state?.loader === load ? state : undefined), retry: () => retry(n => n + 1) };
}
function Wait({ error, retry }: { error?: string; retry(): void }) {
  return error ? <View style={styles.group}><Label>{error}</Label><Button label="Try again" onPress={retry} /></View> : <ActivityIndicator accessibilityLabel="Loading" />;
}
function Pages<T>({ load, item, empty, grid }: { grid?: boolean; load(page: number): Promise<T[]>; item(v: T): React.ReactNode; empty: string }) {
  const { revision } = useActions();
  const [page, setPage] = useState(0);
  const query = useCallback(() => load(page), [load, page]);
  const state = useLoad(query, revision);
  if (!state.value) return <Wait {...state} />;
  return <View style={styles.group}>
    {state.value.length ? <View style={grid ? { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-start', columnGap: '3%', rowGap: 14 } : styles.group}>{state.value.slice(0, PAGE_SIZE).map(item)}</View> : <Label>{empty}</Label>}
    {(page > 0 || state.value.length > PAGE_SIZE) && <View style={styles.row}>
      {page > 0 && <Button label="Previous page" onPress={() => setPage(p => p - 1)} />}
      {state.value.length > PAGE_SIZE && <Button label="Next page" onPress={() => setPage(p => p + 1)} />}
    </View>}
  </View>;
}
type ReviewPageProps<T> = { load(page: number): Promise<T[]>; item(review: T): React.ReactNode; empty: string; revision: number };

// Keep each loaded batch mounted so expanding the feed preserves the rows already on screen.
function ReviewBatch<T>({ load, item, empty, revision, page, preview, last, more }: ReviewPageProps<T> & {
  page: number; preview: boolean; last: boolean; more(): void;
}) {
  const query = useCallback(() => load(page), [load, page]);
  const state = useLoad(query, revision);
  if (!state.value) return <Wait {...state} />;
  const limit = preview ? 1 : PAGE_SIZE;
  return <View style={styles.group}>
    {page === 0 && !state.value.length && <Label>{empty}</Label>}
    {state.value.slice(0, limit).map(item)}
    {last && state.value.length > limit && <Button label="Show more reviews" onPress={more} />}
  </View>;
}

function BookReviews<T>(props: ReviewPageProps<T>) {
  const [expanded, setExpanded] = useState(false);
  const [pages, setPages] = useState(1);
  function more() {
    if (expanded) setPages(n => n + 1);
    else setExpanded(true);
  }
  return <View style={styles.group}>
    {Array.from({ length: pages }, (_, page) => <ReviewBatch key={page} {...props} page={page} preview={!expanded}
      last={page === pages - 1} more={more} />)}
    {expanded && <Button label="Show fewer reviews" onPress={() => { setPages(1); setExpanded(false); }} />}
  </View>;
}

function CreateProfile() {
  const { me, run } = useActions();
  const [handle, setHandle] = useState('');
  return <View style={styles.group}><Label heading>Your reader name</Label>
    <Label>Choose a public name for your lists, reviews and comments. Use 3–24 letters, numbers or underscores.</Label>
    <Field label="Public reader name" value={handle} change={v => setHandle(v.toLowerCase())} max={24} />
    <Button primary label="Create reader profile" disabled={!/^[a-z0-9_]{3,24}$/.test(handle)} onPress={() => run(() => community.createProfile(me, handle), 'Reader profile created.')} />
  </View>;
}
function ListEditor({ list, done }: { list?: ReadingList; done?: () => void }) {
  const { run, library, busy } = useActions();
  const [name, setName] = useState(list?.name ?? '');
  const [isPublic, setPublic] = useState(list?.is_public ?? false);
  const [query, setQuery] = useState('');
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState<Book[]>([]);
  const id = useRef<string | null>(null);
  const matching = (library ?? []).filter(book =>
    (book.title + ' ' + book.author).toLowerCase().includes(query.trim().toLowerCase()));
  return <View style={styles.group}>
    <Field label={list ? 'List name' : 'New list name'} value={name} change={setName} max={100} />
    <Label>Visibility</Label>
    <View style={styles.row}>
      <Button label="Private" selected={!isPublic} primary={!isPublic} onPress={() => setPublic(false)} />
      <Button label="Public" selected={isPublic} primary={isPublic} onPress={() => setPublic(true)} />
    </View>
    <Label>{isPublic ? 'Signed-in readers can see this list and its contents.' : 'Only you can see this list and its contents.'}</Label>
    {selected.map(book => <Button key={book.id} label={'Remove ' + book.title + ' from selection'}
      onPress={() => setSelected(previous => previous.filter(item => item.id !== book.id))} />)}
    <Button label={picking ? 'Hide Library' : 'Add books from Library'} onPress={() => setPicking(!picking)} />
    {picking && <>
      <Field label="Search Library books" value={query} change={setQuery} max={200} />
      {!matching.length && <Label>No matching Library books.</Label>}
      {matching.slice(0, 12).map(book => <Button key={book.id} label={book.title + (book.author ? ' · ' + book.author : '')}
        selected={selected.some(item => item.id === book.id)} onPress={() => setSelected(previous =>
          previous.some(item => item.id === book.id) ? previous.filter(item => item.id !== book.id) : [...previous, book])} />)}
      {matching.length > 12 && <Label>Search by title or author to narrow the results.</Label>}
    </>}
    <Button primary label={list ? 'Save list changes' : 'Create list'} disabled={!name.trim() || busy} onPress={() => {
      const key = list?.id ?? (id.current ??= randomUUID());
      const books = Array.from(new Map(selected.map(book => {
        const shared = sharedBook(book);
        return [shared.book_key, shared];
      })).values());
      run(() => community.saveList(key, name.trim(), isPublic, books, !list), list ? 'List updated.' : 'List created.', () => {
        setName(''); setQuery(''); setSelected([]); setPicking(false); setPublic(false); id.current = null;
        done?.();
      });
    }} />
  </View>;
}

function EditProfile({ reader, done }: { reader: Reader; done(): void }) {
  const { run } = useActions();
  const [handle, setHandle] = useState(reader.handle);
  const [avatar, setAvatar] = useState<string | null | undefined>();
  const photo = avatar === undefined ? reader.avatar : avatar;
  return <View style={styles.group}>
    <Field label="Public reader name" value={handle} change={value => setHandle(value.toLowerCase())} max={24} />
    <Label>Use 3–24 letters, numbers or underscores. Your profile picture is visible to signed-in readers.</Label>
    {photo && <Image source={{ uri: photo }} style={styles.avatar} accessibilityLabel="Profile picture preview" />}
    <View style={styles.row}>
      <Button label="Choose profile picture" onPress={() => run(async () => {
        const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1] });
        if (result.canceled) return;
        const image = await ImageManipulator.manipulate(result.assets[0].uri).resize({ width: 192, height: 192 }).renderAsync();
        const jpg = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.75, base64: true });
        if (!jpg.base64 || jpg.base64.length > 99977) throw Error('Choose a different profile picture.');
        setAvatar('data:image/jpeg;base64,' + jpg.base64);
      })} />
      {photo && <Button label="Remove profile picture" onPress={() => setAvatar(null)} />}
    </View>
    <View style={styles.row}>
      <Button primary label="Save profile" disabled={!/^[a-z0-9_]{3,24}$/.test(handle)} onPress={() =>
        run(() => community.editProfile(reader.user_id, handle, avatar), 'Profile updated.')} />
      <Button label="Back to Profile" onPress={done} />
    </View>
  </View>;
}

function Home() {
  const { me, profile, open } = useActions();
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [profileForm, setProfileForm] = useState(false);
  const [section, setSection] = useState<'Reviews' | 'Lists' | 'Readers'>('Reviews');
  const p = useAppTheme();
  const readers = useCallback((p: number) => community.readers(query, p), [query]);
  const lists = useCallback((p: number) => community.lists(null, p), []);
  return <>
    <View style={styles.row}><Button label="My readlist" onPress={() => open({ screen: 'readlist', owner: me })} />
      {profile ? <Button label="My profile" onPress={() => open({ screen: 'profile', owner: me, handle: profile.handle })} />
        : <Button label={profileForm ? 'Close profile form' : 'Create reader profile'} onPress={() => setProfileForm(!profileForm)} />}</View>
    {!profile && profileForm && <CreateProfile />}
    <View style={{ flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: p.border }}>
      {(['Reviews', 'Lists', 'Readers'] as const).map(name => <Pressable key={name} accessibilityRole="tab" accessibilityState={{ selected: section === name }}
        onPress={() => setSection(name)} style={{ flex: 1, minHeight: 44, justifyContent: 'center', alignItems: 'center',
          borderBottomWidth: 2, borderBottomColor: section === name ? p.primary : 'transparent' }}>
        <Text style={[type.labelLg, { color: section === name ? p.primary : p.muted }]}>{name}</Text></Pressable>)}
    </View>
    {section === 'Reviews' ? <Pages key="reviews" load={community.recentReviews} empty="No reviews have been published yet." item={r =>
      <ReviewCard key={JSON.stringify([r.book_key, r.user_id])} review={r} />} /> : section === 'Readers' ? <View style={styles.group}><Field label="Reader name" value={input} change={setInput} max={24} />
      <Button label="Search readers" onPress={() => setQuery(input.trim().toLowerCase().replace(/^@/, ''))} />
      <Pages key={query} load={readers} empty="No readers found." item={r => <Tile key={r.user_id} title={'@' + r.handle} onPress={() => open({ screen: 'profile', owner: r.user_id, handle: r.handle })} />} />
    </View> : <Pages load={lists} empty="No published lists yet." item={l => <ListTile key={l.id} list={l} />} />}
  </>;
}
function ListTile({ list }: { list: ReadingList }) {
  const { open, busy } = useActions();
  const p = useAppTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={list.name + ', by @' + list.reader_profiles.handle} disabled={busy}
    onPress={() => open({ screen: 'list', list })} style={[styles.card, { backgroundColor: p.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: p.border }]}>
    {!!list.reader_list_books.length && <View style={{ flexDirection: 'row', gap: 6, paddingBottom: 6 }}>
      {list.reader_list_books.map(b => <Jacket key={b.book_key} book={b} width={62} />)}
    </View>}
    <Text style={[type.headlineSm, { color: p.onSurface }]}>{list.name}</Text>
    <Text style={[type.labelMd, { color: p.muted }]}>@{list.reader_profiles.handle}</Text>
  </Pressable>;
}
function ReviewCard({ review, byBook }: { review: Review; byBook?: boolean }) {
  const { open, busy } = useActions();
  const book = { book_key: review.book_key, title: review.title, author: review.author };
  return <ReviewRow book={book} handle={review.reader_profiles.handle} rating={review.rating} body={review.body} showBook={!byBook} disabled={busy}
    onPress={() => byBook ? open({ screen: 'profile', owner: review.user_id, handle: review.reader_profiles.handle })
      : open({ screen: 'book', book })} />;
}
function BookReviewHeading({ book, signedIn, revision }: { book: SharedBook; signedIn: boolean; revision: number }) {
  const count = useRatingCount(book.book_key, signedIn, revision);
  return <View style={styles.group}><BookMasthead book={book} /><Label>{ratingLabel(count.value, count.error)}</Label></View>;
}
function GuestReviews({ book, open, onSignIn }: { book?: SharedBook; open: Actions['open']; onSignIn(): void }) {
  const Reviews = book ? BookReviews : Pages;
  const key = book?.book_key;
  const load = useCallback((page: number) => community.publicReviews(key, page), [key]);
  return <>
    {book && <BookReviewHeading book={book} signedIn={false} revision={0} />}
    <Label heading>{book ? 'Reader reviews' : 'Recent reader reviews'}</Label>
    <Reviews load={load} revision={0} empty={book ? 'No reviews for this book yet.' : 'No reviews have been published yet.'} item={r => {
      const reviewedBook = { book_key: r.book_key, title: r.title, author: r.author };
      return <ReviewRow key={JSON.stringify([r.book_key, r.handle])} book={reviewedBook} handle={r.handle}
        rating={r.rating} body={r.body} showBook={!book} onPress={book ? undefined : () => open({ screen: 'book', book: reviewedBook })} />;
    }} />
    <Button label="Sign in to rate or review" onPress={onSignIn} />
  </>;
}
interface PersonalShelf {
  current?: Book;
  notes: HighlightEntry[];
  bookStatus: 'ready' | 'loading' | 'error';
  noteStatus: 'ready' | 'loading' | 'error';
  openNotebook(): void;
  openAccount(): void;
  streakDays: number;
  finishedThisYear: number;
  resume(id: string): void;
  bottomSpace: number;
  resolveBook(book: Book): Promise<SharedBook>;
}

function ProfileBanner({ onSignIn, busy }: { onSignIn: () => void; busy: boolean }) {
  const p = useAppTheme();
  return <View style={[styles.banner, { backgroundColor: p.profileBanner }]}>
    <View style={styles.identity}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.monogram, { backgroundColor: p.surfaceContainer }]}>
        <Text maxFontSizeMultiplier={1.3} style={[type.headlineMd, { color: p.primary }]}>G</Text>
      </View>
      <View style={styles.profileCopy}>
        <Text accessibilityRole="header" style={[type.headlineMd, { color: p.onProfileBanner }]}>Guest reader</Text>
        <Text style={[type.bodySm, { color: p.onProfileBanner }]}>Sign in to access your synced library and notes.</Text>
      </View>
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel="Sign in with Google" disabled={busy}
      accessibilityState={{ busy, disabled: busy }} onPress={onSignIn} style={[styles.signIn, { backgroundColor: p.onProfileBanner }]}>
      <Text style={[type.labelLg, { color: p.profileBanner }]}>{busy ? 'Signing in…' : 'Sign in with Google'}</Text>
    </Pressable>
  </View>;
}

function PersonalReading({ shelf, part }: { shelf: PersonalShelf; part?: 'book' | 'shortcuts' }) {
  const p = useAppTheme();
  const { width, fontScale } = useWindowDimensions();
  const current = shelf.current;
  const progress = current ? displayedBookProgress(current) : 0;
  const preview = shelf.noteStatus === 'ready' && shelf.notes[0]?.note;
  return <View style={{ gap: 16 }}>
    {part !== 'shortcuts' && <View style={{ gap: 10 }}>
      {!part && <Label heading>Currently reading</Label>}
      {shelf.bookStatus !== 'ready' ? <Label>{shelf.bookStatus === 'loading' ? 'Loading your library…' : 'Your library is unavailable.'}</Label>
        : current ? <Pressable accessibilityRole="button" accessibilityLabel={'Resume ' + current.title}
          accessibilityValue={{ text: progress + '% read' }} onPress={() => shelf.resume(current.id)}
          style={[styles.currentCard, { backgroundColor: p.surfaceContainer }, (width < 330 || fontScale > 1.45) && { flexDirection: 'column', alignItems: 'stretch' }]}>
          <Jacket book={sharedBook(current)} width={part ? 54 : 82} />
          <View style={styles.profileCopy}>
            <Text style={[type.headlineSm, { color: p.onSurface }]}>{current.title}</Text>
            {!part && !!current.author && <Text style={[type.bodySm, { color: p.muted }]}>{current.author}</Text>}
            <Text style={[type.bodySm, { color: p.muted }]}>{part ? `Continue reading · ${progress}%` : `${progress}% read`}</Text>
            <ProgressBar percent={progress} height={5} />
            {!part && <Text style={[type.labelLg, { color: p.primary, marginTop: 8 }]}>Continue reading →</Text>}
          </View>
          {part && <Icon name="chevron_right" size={22} color={p.muted} />}
        </Pressable> : <Label>Open a book in Library to start reading.</Label>}
    </View>}
    {part !== 'book' && <>
    <Pressable accessibilityRole="button" onPress={shelf.openNotebook} style={[styles.notebook, { borderColor: p.border }]}>
      <Icon name="edit" size={20} color={p.primary} />
      <View style={styles.profileCopy}>
        <Text style={[type.labelLg, { color: p.onSurface }]}>My notebook{preview ? ` · ${shelf.notes.length} ${shelf.notes.length === 1 ? 'note' : 'notes'}` : ''}</Text>
        <Text numberOfLines={preview && fontScale < 1.45 ? 2 : undefined} style={[type.bodySm, { color: p.muted }]}>
          {preview || (shelf.noteStatus === 'loading' ? 'Loading notes…' : shelf.noteStatus === 'error' ? 'Notes are unavailable.' : 'No notes yet. Highlight a passage to start.')}
        </Text>
      </View>
      <Icon name="chevron_right" size={20} color={p.muted} />
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel="Account and backup" onPress={shelf.openAccount}
      style={[styles.notebook, { borderColor: p.border }]}>
      <Icon name="account_circle" size={20} color={p.primary} />
      <View style={styles.profileCopy}>
        <Text style={[type.labelLg, { color: p.onSurface }]}>Account and backup</Text>
        <Text style={[type.bodySm, { color: p.muted }]}>{shelf.streakDays}-day streak · {shelf.finishedThisYear} finished this year</Text>
      </View>
      <Icon name="chevron_right" size={20} color={p.muted} />
    </Pressable>
    </>}
  </View>;
}

function Connections({ owner, kind }: { owner: string; kind: ConnectionKind }) {
  const { open } = useActions();
  const load = useCallback((page: number) => community.connections(owner, kind, page), [owner, kind]);
  return <Pages load={load} empty={kind === 'following' ? 'No readers followed yet.' : 'No followers yet.'} item={({ reader }) =>
    <Tile key={reader.user_id} title={'@' + reader.handle} onPress={() => open({ screen: 'profile', owner: reader.user_id, handle: reader.handle })} />} />;
}
function ProfileConnections({ owner, centered = false }: { owner: string; centered?: boolean }) {
  const { me, profile, open, run, revision, busy } = useActions();
  const p = useAppTheme();
  const stats = useLoad(useCallback(() => Promise.all([
    community.connectionCount(owner, 'followers'), community.connectionCount(owner, 'following'),
    me !== owner && profile ? community.follows(me, owner) : Promise.resolve(false),
  ]), [owner, me, profile?.user_id]), revision);
  if (!stats.value) return <Wait {...stats} />;
  const [followers, following, follows] = stats.value;
  const links = [
    { kind: 'followers' as const, label: followers + (followers === 1 ? ' follower' : ' followers') },
    { kind: 'following' as const, label: following + ' following' },
  ];
  return <View style={centered ? styles.centeredConnections : styles.group}>
    <View style={[styles.row, centered && { justifyContent: 'center', columnGap: 20 }]}>
      {links.map(({ kind, label }) => <Pressable key={kind} accessibilityRole="button" disabled={busy}
        onPress={() => open({ screen: 'connections', owner, kind })} style={styles.profileLink}>
        <Text style={[type.bodySm, { color: p.muted }]}>{label}</Text>
      </Pressable>)}
    </View>
    {me !== owner && profile && <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy}
      onPress={() => run(() => follows ? community.unfollow(me, owner) : community.follow(me, owner))}
      style={[styles.follow, { backgroundColor: follows ? p.surfaceContainer : p.primaryContainer }]}>
      <Text style={[type.labelLg, { color: follows ? p.onSurface : p.onPrimaryContainer }]}>{follows ? 'Unfollow' : 'Follow'}</Text>
    </Pressable>}
  </View>;
}
type CurrentReading = Pick<PersonalShelf, 'current' | 'resolveBook'>;

function PublicReading({ owner, shelf }: { owner: string; shelf?: CurrentReading }) {
  const { me, revision, run, open, busy } = useActions();
  const p = useAppTheme();
  const book = useLoad(useCallback(() => community.currentBook(owner), [owner]), revision);
  if (book.value === undefined) return <Wait {...book} />;
  const current = shelf?.current;
  return <View style={styles.group}>
    {shelf ? book.value && <Label>On your public profile · {book.value.title}</Label> : book.value && (
      <Pressable accessibilityRole="button" accessibilityLabel={'Book details for ' + book.value.title} disabled={busy}
        onPress={() => { if (book.value) open({ screen: 'book-details', book: book.value }); }}
        style={[styles.currentCard, { backgroundColor: p.surfaceContainer }]}>
        <Jacket book={book.value} width={48} />
        <View style={styles.profileCopy}>
          <Text style={[type.bodySm, { color: p.muted }]}>Currently reading</Text>
          <Text style={[type.headlineSm, { color: p.onSurface }]}>{book.value.title}</Text>
          {!!book.value.author && <Text style={[type.bodySm, { color: p.muted }]}>{book.value.author}</Text>}
        </View>
        <Icon name="chevron_right" size={20} color={p.muted} />
      </Pressable>
    )}
    {me === owner && <View style={styles.row}>
      {shelf && current && <Button label="Share my current book" onPress={() => run(async () =>
        community.shareCurrent(me, await shelf.resolveBook(current)), 'Reading status shared.')} />}
      {book.value && <Button label="Clear reading status" onPress={() => run(() => community.clearCurrent(me))} />}
    </View>}
  </View>;
}
function ProfileLink({ label, onPress, row = false, subtitle }: { label: string; onPress(): void; row?: boolean; subtitle?: string }) {
  const p = useAppTheme();
  const { busy } = useActions();
  return <Pressable accessibilityRole="button" disabled={busy} onPress={onPress}
    style={row ? [styles.profileRow, { borderColor: p.border }] : styles.profileLink}>
    <View style={{ flexShrink: 1 }}>
      <Text style={[row ? type.headlineSm : type.labelMd, { color: row ? p.onSurface : p.primary }]}>{label}</Text>
      {subtitle && <Text style={[type.bodySm, { color: p.muted }]}>{subtitle}</Text>}
    </View>
    {row && <Icon name="chevron_right" size={20} color={p.muted} />}
  </Pressable>;
}

function Profile({ owner, shelf }: { owner: string; shelf?: PersonalShelf }) {
  const { me, open, run, revision, profile, busy } = useActions();
  const p = useAppTheme();
  const [creating, setCreating] = useState(false);
  const sections = ['Lists', 'Likes', 'Reviews', 'Notes'] as const;
  type Section = typeof sections[number];
  const [section, setSection] = useState<Section>('Lists');
  const [visitedSections, setVisitedSections] = useState<Section[]>(['Lists']);
  const pageActive = useContext(ActivePageContext) !== false;
  const ownProfile = me === owner ? profile : undefined;
  const reader = useLoad(useCallback(() => ownProfile === undefined ? community.profile(owner) : Promise.resolve(ownProfile), [owner, ownProfile]), revision);
  const lists = useCallback((page: number) => community.lists(owner, page), [owner]);
  const reviews = useCallback((page: number) => community.reviews('user_id', owner, page), [owner]);
  const likes = useCallback((page: number) => community.likedBooks(owner, page), [owner]);
  const notes = useCallback((page: number) => community.profileNotes(owner, page), [owner]);
  if (reader.value === undefined) return <Wait {...reader} />;
  if (!reader.value) return me === owner ? <>{shelf && <PersonalReading shelf={shelf} />}<Label>Open Settings → Profile to create your reader profile.</Label></> : <Label>This profile is unavailable.</Label>;
  const shared = reader.value.share_readlist;
  const centered = me !== owner;
  return <>
    <View style={centered ? styles.publicIdentity : styles.identity}>
      {reader.value.avatar ? <Image source={{ uri: reader.value.avatar }} style={centered ? styles.publicAvatar : styles.avatar} accessibilityLabel="Profile picture" />
        : <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={[styles.monogram, centered && styles.publicAvatar, { backgroundColor: p.profileBanner }]}>
          <Text maxFontSizeMultiplier={1.3} style={[centered ? type.headlineLg : type.headlineMd, { color: p.onProfileBanner }]}>{reader.value.handle[0].toUpperCase()}</Text>
        </View>}
      <View style={centered ? styles.centeredConnections : styles.profileCopy}>
        <Text accessibilityRole="header" style={[centered ? type.headlineLg : type.headlineMd,
          { color: p.onSurface, textAlign: centered ? 'center' : 'left' }]}>@{reader.value.handle}</Text>
        <ProfileConnections owner={owner} centered={centered} />
      </View>
    </View>
    {shelf && <>
      <Label>{shelf.finishedThisYear} {shelf.finishedThisYear === 1 ? 'book' : 'books'} finished this year</Label>
      <PersonalReading shelf={shelf} part="book" />
    </>}
    {!shelf && <PublicReading owner={owner} />}
    <View style={[styles.profileTabs, { borderColor: p.border }]}>
      {sections.map(label =>
        <Pressable key={label} accessibilityRole="tab" accessibilityState={{ selected: section === label }}
          disabled={busy} onPress={() => {
            setSection(label);
            setVisitedSections(previous => previous.includes(label) ? previous : [...previous, label]);
          }}
          style={[styles.profileTab, { borderBottomColor: section === label ? p.primary : 'transparent' }]}>
          <Text style={[type.labelLg, { color: section === label ? p.onSurface : p.muted }]}>{label}</Text>
        </Pressable>)}
    </View>
    {visitedSections.map(label => {
      const selected = section === label;
      return <ActivePageContext.Provider key={label} value={pageActive && selected}>
        <View style={selected ? undefined : { display: 'none' }}>
          {label === 'Lists' && <View style={styles.group}>
            {(me === owner || shared) && <ProfileLink row label={me === owner ? 'My readlist' : 'View readlist'}
              onPress={() => open({ screen: 'readlist', owner, handle: reader.value?.handle })} />}
            <Pages load={lists} empty="No lists yet." item={list => <ProfileLink key={list.id} row label={list.name}
              subtitle={me === owner ? list.is_public ? 'Public' : 'Private' : undefined}
              onPress={() => open({ screen: 'list', list })} />} />
            {me === owner && <ProfileLink label={creating ? 'Cancel new list' : '+ New list'} onPress={() => setCreating(!creating)} />}
            {creating && <ListEditor done={() => setCreating(false)} />}
          </View>}
          {label === 'Notes' && <Pages load={notes} empty="No notes shared in lists yet." item={note =>
            <View key={JSON.stringify([note.list_id, note.entry_id])} style={[styles.card, { backgroundColor: p.surfaceLow }]}>
              <Label heading>{note.book_title}</Label><Label>{note.body}</Label><Button label={note.reader_lists.name} onPress={() =>
                open({ screen: 'list', list: { ...note.reader_lists, reader_profiles: { handle: reader.value!.handle }, reader_list_books: [] } })} />
            </View>} />}
          {label === 'Likes' && <Pages grid load={likes} empty="No liked books yet." item={book => <ShelfBook key={book.book_key} book={book}
            remove={me === owner ? () => run(() => community.unlike(me, book.book_key)) : undefined} removeLabel="Unlike book" />} />}
          {label === 'Reviews' && <Pages load={reviews} empty="No reviews yet." item={r => <ReviewCard key={r.book_key} review={r} />} />}
        </View>
      </ActivePageContext.Provider>;
    })}
    {shelf && <PersonalReading shelf={shelf} part="shortcuts" />}
  </>;
}
function ShelfBook({ book, remove, removeLabel }: { book: SharedBook; remove?: () => void; removeLabel?: string }) {
  const { open, busy } = useActions();
  const p = useAppTheme();
  const { width, fontScale } = useWindowDimensions();
  const wideText = fontScale > 1.6;
  return <View style={{ width: wideText ? '100%' : width < 360 || fontScale > 1.2 ? '48.5%' : '31.3%', gap: 4 }}>
    <Pressable disabled={busy} accessibilityRole="button" accessibilityLabel={book.title + ', ' + book.author}
      onPress={() => open({ screen: 'book-details', book })} style={{ gap: 5 }}>
      <Jacket book={book} />
      <Text numberOfLines={wideText ? undefined : 2} style={[type.headlineSm, { fontSize: 17, lineHeight: 21, color: p.onSurface }]}>{book.title}</Text>
      {!!book.author && <Text numberOfLines={wideText ? undefined : 2} style={[type.bodySm, { color: p.muted }]}>{book.author}</Text>}
    </Pressable>
    {remove && <Pressable accessibilityRole="button" accessibilityLabel={removeLabel ? removeLabel + ': ' + book.title : 'Remove ' + book.title + ' from list'} disabled={busy} onPress={remove}
      style={{ minHeight: 44, justifyContent: 'center' }}><Text style={[type.labelMd, { color: p.primary }]}>{removeLabel ?? 'Remove'}</Text></Pressable>}
  </View>;
}
function Readlist({ owner }: { owner: string }) {
  const books = useCallback((p: number) => community.readlist(owner, p), [owner]);
  return <Pages grid load={books} empty="No books to show. Tap the rating count on a book to save it here." item={b => <ShelfBook key={b.book_key} book={b} />} />;
}
function CommentThread({ list, parent }: { list: ReadingList; parent?: Comment }) {
  const { me, profile, open, run } = useActions();
  const palette = useAppTheme();
  const [body, setBody] = useState('');
  const id = useRef<string | null>(null);
  const parentId = parent?.id ?? null;
  const load = useCallback((page: number) => community.comments(list.id, page, parentId), [list.id, parentId]);
  return <>
    {parent && <View style={{ borderLeftWidth: 2, borderColor: palette.primary, paddingLeft: 12, gap: 4 }}>
      <Label heading>{'@' + parent.handle}</Label><Label>{parent.body}</Label>
    </View>}
    <Label heading>{parent ? 'Replies' : 'Comments'}</Label>
    <Pages load={load} empty={parent ? 'No replies yet.' : 'No comments yet.'} item={comment =>
      <View key={comment.id} style={styles.group}>
        <Tile title={'@' + comment.handle} caption={comment.body}
          onPress={() => open({ screen: 'profile', owner: comment.user_id, handle: comment.handle })} />
        <View style={styles.row}>
          <Button label={comment.reply_count ? `Replies (${comment.reply_count})` : 'Reply'}
            onPress={() => open({ screen: 'thread', list, parent: comment })} />
          {(me === list.user_id || me === comment.user_id) && <Button label="Remove comment"
            onPress={() => run(() => community.deleteComment(comment.id), 'Comment removed.')} />}
        </View>
      </View>} />
    {profile ? <View style={styles.group}>
      <Field label={parent ? 'Reply to @' + parent.handle : 'Write a comment'} value={body} change={setBody} max={1500} multi />
      <Button primary label={parent ? 'Post reply' : 'Post comment'} disabled={!body.trim()} onPress={() => {
        const key = id.current ??= randomUUID();
        run(() => community.comment(key, list.id, me, body.trim(), parentId), parent ? 'Reply posted.' : 'Comment posted.',
          () => { setBody(''); id.current = null; });
      }} />
    </View> : <CreateProfile />}
  </>;
}

function ListDetail({ list: selected }: { list: ReadingList }) {
  const { me, run, open, back, revision } = useActions();
  const [editing, setEditing] = useState(false);
  const state = useLoad(useCallback(() => community.list(selected.id), [selected.id]), revision);
  const list = state.value;

  const books = useCallback((p: number) => community.listBooks(selected.id, p), [selected.id]);
  const passages = useCallback((p: number) => community.listPassages(selected.id, p), [selected.id]);
  if (list === undefined) return <Wait {...state} />;
  if (!list) return <Label>This list is unavailable.</Label>;
  const own = me === list.user_id;
  return <>
    <Button label={'By @' + list.reader_profiles.handle} onPress={() => open({ screen: 'profile', owner: list.user_id, handle: list.reader_profiles.handle })} />
    <Label heading>{list.name}</Label>
    {own && <>
      <Label>{list.is_public ? 'Public list' : 'Private list'}</Label>
      <Button label={editing ? 'Cancel editing' : 'Edit list'} onPress={() => setEditing(!editing)} />
      {editing && <ListEditor list={list} done={() => setEditing(false)} />}
    </>}
    <Label heading>Books</Label><Pages grid load={books} empty={own ? 'Use Edit list to add books from Library.' : 'No books in this list.'} item={b =>
      <ShelfBook key={b.book_key} book={b} remove={own ? () => run(() => community.removeBook(list.id, b.book_key), 'Book removed.') : undefined} />} />
    <Label heading>Highlights and notes</Label>
    <Pages load={passages} empty={own ? 'Choose Add to list on a highlight or note in Notebook.' : 'No shared passages.'}
      item={entry => <View key={entry.kind + entry.entry_id} style={styles.group}>
        <Label heading>{entry.book_title}</Label>
        <Label>{entry.kind === 'highlight' ? 'Highlight' : 'Note'}</Label>
        <Label>{entry.body}</Label>
        {own && <Button label={'Remove ' + entry.kind + ' from list'} onPress={() => run(() => community.removePassage(list.id, entry), 'Removed from list.')} />}
      </View>} />
    <CommentThread list={list} />
    {own && <Button label="Delete list" onPress={() => Alert.alert('Delete this list?', 'Its books, shared passages and comments will also be removed.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => run(() => community.deleteList(list.id, me), 'List deleted.', back) },
    ])} />}
  </>;
}
function ReviewEditor({ book, initial }: { book: SharedBook; initial: Review | null }) {
  const { me, run, busy } = useActions();
  const palette = useAppTheme();
  const [rating, setRating] = useState(initial?.rating ?? null);
  const [body, setBody] = useState(initial?.body ?? '');
  return <View style={styles.group}><Label heading>Your review</Label>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{[1, 2, 3, 4, 5].map(n =>
      <Pressable key={n} accessibilityRole="button" accessibilityLabel={n === 1 ? '1 star' : n + ' stars'}
        accessibilityHint={rating === n ? 'Tap again to clear rating' : undefined}
        accessibilityState={{ selected: rating === n, disabled: busy }} disabled={busy} onPress={() => setRating(rating === n ? null : n)}
        style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 30, color: rating && n <= rating ? palette.primary : palette.muted }}>{rating && n <= rating ? '★' : '☆'}</Text>
      </Pressable>)}</View>
    <Label>Your reader name, rating and review are visible to everyone.</Label>
    <Field label="Write a review (optional)" value={body} change={setBody} max={4000} multi />
    <View style={styles.row}><Button primary label={initial ? 'Update public review' : 'Publish review'} disabled={!rating && !body.trim()}
      onPress={() => run(() => community.publish(me, book, rating, body.trim()), 'Review published.')} />
      {initial && <Button label="Delete review" onPress={() => run(() => community.deleteReview(me, book.book_key), 'Review deleted.')} />}</View>
  </View>;
}
function LikeBook({ book }: { book: SharedBook }) {
  const { me, revision, run } = useActions();
  const liked = useLoad(useCallback(() => community.liked(me, book.book_key), [me, book.book_key]), revision);
  if (liked.value === undefined) return <Wait {...liked} />;
  return <Button label={liked.value ? 'Unlike book' : 'Like book'} selected={liked.value}
    onPress={() => run(() => liked.value ? community.unlike(me, book.book_key) : community.like(me, book))} />;
}

function BookPage({ book }: { book: SharedBook }) {
  const { me, profile, revision, run, open } = useActions();
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState(false);
  const saved = useLoad(useCallback(() => community.saved(me, book.book_key), [me, book.book_key]), revision);
  const mine = useLoad(useCallback(() => community.myReview(me, book.book_key), [me, book.book_key]), revision);
  const lists = useCallback((p: number) => community.lists(me, p), [me]);
  const reviews = useCallback((p: number) => community.reviews('book_key', book.book_key, p), [book.book_key]);
  return <>
    <BookReviewHeading book={book} signedIn revision={revision} />
    <View style={styles.row}>{saved.value === undefined ? <Wait {...saved} /> : <Button label={saved.value ? 'Remove from readlist' : 'Save to readlist'}
      onPress={() => run(() => saved.value ? community.unsave(me, book.book_key) : community.save(me, book), saved.value ? 'Removed from readlist.' : 'Saved to readlist.')} />}
      {profile && <LikeBook book={book} />}
      <Button label={editing ? 'Close editor' : mine.value ? 'Edit review' : 'Rate or review'} onPress={() => setEditing(!editing)} />
      {profile && <Button label={picking ? 'Close list picker' : 'Add to list'} onPress={() => setPicking(!picking)} />}</View>
    {picking && <View style={styles.group}><Label heading>Your lists</Label><ListEditor />
      <Pages load={lists} empty="Create your first list above." item={l => <Tile key={l.id} title={l.name} caption="Add book to this list"
        onPress={() => run(() => community.addBook(l.id, book), 'Book saved to list.', () => open({ screen: 'list', list: l }))} />} /></View>}
    {editing && (profile ? mine.value === undefined ? <Wait {...mine} /> : <ReviewEditor key={mine.value ? 'existing' : 'new'} book={book} initial={mine.value} /> : <CreateProfile />)}
    <Label heading>Reader reviews</Label><BookReviews revision={revision} load={reviews} empty="No reviews yet." item={r => <ReviewCard key={r.user_id} review={r} byBook />} />
  </>;
}

type EntryProps = { library?: Book[]; renderBookDetails?: RenderCommunityBookDetails; userId?: string; signIn(): Promise<void> };

export function CommunityHome({ library, userId, signIn, close, renderBookDetails }: EntryProps & { close(): void }) {
  return <CommunitySheet library={library} userId={userId} initial={{ screen: 'home' }} signIn={signIn} close={close} renderBookDetails={renderBookDetails} />;
}

export function NotebookListEntry({ entry, userId, signIn, library, renderBookDetails }: EntryProps & { entry: HighlightEntry }) {
  const [open, setOpen] = useState(false);
  const palette = useAppTheme();
  return <><Pressable accessibilityRole="button" accessibilityLabel={'Add to list from ' + entry.bookTitle}
    onPress={() => setOpen(true)} style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' }}>
    <Text style={[type.labelMd, { color: palette.primary }]}>Add to list</Text>
  </Pressable>{open && <CommunitySheet library={library} userId={userId} signIn={signIn} initial={{ screen: 'publish', entry }} renderBookDetails={renderBookDetails} close={() => setOpen(false)} />}</>;
}

function PublishPassage({ entry }: { entry: HighlightEntry }) {
  const { me, profile, run, open } = useActions();
  const [kind, setKind] = useState<ListPassage['kind']>('highlight');
  const lists = useCallback((page: number) => community.lists(me, page), [me]);
  const body = kind === 'note' ? entry.note : entry.text;
  if (!profile) return <CreateProfile />;
  return <>
    <Label heading>{entry.bookTitle}</Label>
    {!!entry.note?.trim() && <View style={styles.row}>
      <Button label="Highlight" selected={kind === 'highlight'} primary={kind === 'highlight'} onPress={() => setKind('highlight')} />
      <Button label="Note" selected={kind === 'note'} primary={kind === 'note'} onPress={() => setKind('note')} />
    </View>}
    <Label>{body}</Label>
    <Label>Choose a list for this copy. Text added to a public list is visible to signed-in readers.</Label>
    <Pages load={lists} empty="Create a list to share this passage." item={list =>
      <Tile key={list.id} title={list.name} caption={list.is_public ? 'Public list' : 'Private list'} onPress={() => {
        if (!body?.trim()) return;
        const audience = list.is_public ? 'Signed-in readers can see this copy.' : 'Only you can see this copy unless you make the list public.';
        Alert.alert(`Share this ${kind} in “${list.name}”?`, `${audience} The book title is included.\n\n${body}`, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Add to list', onPress: () => run(() => community.publishPassage(list.id, { entry_id: entry.id, kind, body, book_title: entry.bookTitle }),
            'Added to list.', () => open({ screen: 'list', list })) },
        ]);
      }} />} />
    <ListEditor />
  </>;
}

function useRatingCount(key: string | undefined, signedIn: boolean, revision: number) {
  return useLoad(useCallback(() => key ? community.ratingCount(key, signedIn) : Promise.resolve(undefined), [key, signedIn]), revision);
}

function ratingLabel(count: number | undefined, error?: string) {
  if (error) return 'Rating count unavailable';
  if (count === undefined) return 'Loading ratings…';
  return count === 1 ? '1 reader rated' : count.toLocaleString() + ' readers rated';
}

export function BookRatingEntry({ source, resolveBook, library, userId, signIn, renderBookDetails, onReviews, sharedEntry }: EntryProps & {
  onReviews?: () => void; sharedEntry?: SharedBook; source: Book | CatalogBook; resolveBook(book: Book | CatalogBook): Promise<SharedBook>;
}) {
  const p = useAppTheme();
  const [open, setOpen] = useState(false);
  const [revision, refresh] = useState(0);
  const book = useLoad(useCallback(() => sharedEntry ? Promise.resolve(sharedEntry) : resolveBook(source), [sharedEntry, source, resolveBook]), 0);
  const communityRevision = useContext(ActionsContext)?.revision ?? 0;
  const count = useRatingCount(book.value?.book_key, !!userId, revision + communityRevision);
  const error = book.error || count.error;
  const label = count.value === 0 && !error ? 'Be the first to rate' : ratingLabel(count.value, error);
  return <><Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={book.error ? 'Retry loading this book' : 'Open ratings, reviews and lists'}
    disabled={!book.value && !book.error} onPress={() => book.value ? (onReviews ? onReviews() : setOpen(true)) : book.retry()}
    style={[styles.row, { minHeight: 44, justifyContent: 'center' }]}>
    <Text style={[type.labelLg, { color: p.primary }]}>{count.value ? '★' : '☆'}  {label}</Text><Icon name="chevron_right" size={16} color={p.muted} />
  </Pressable>{book.value && open && <CommunitySheet library={library} jacket={source} userId={userId}
    initial={{ screen: 'book', book: book.value }} renderBookDetails={renderBookDetails} signIn={signIn} close={() => { setOpen(false); refresh(n => n + 1); }} />}</>;
}
export function ReaderProfilePage({ library, userId, shelf, signIn, close, renderBookDetails }: EntryProps & { shelf: PersonalShelf; close(): void }) {
  return <CommunitySheet initial={{ screen: 'profile', owner: userId ?? '', handle: '' }} library={library}
    userId={userId} signIn={signIn} close={close} shelf={shelf} renderBookDetails={renderBookDetails} />;
}

export function ReaderProfileSettings({ userId, signIn, currentReading, close }: EntryProps & {
  currentReading: CurrentReading; close(): void;
}) {
  return <CommunitySheet initial={{ screen: 'profile-settings' }} userId={userId}
    signIn={signIn} currentReading={currentReading} close={close} />;
}

function CommunitySheet({ userId, initial, library, jacket, signIn, close, shelf, currentReading, renderBookDetails }: { renderBookDetails?: RenderCommunityBookDetails; shelf?: PersonalShelf; currentReading?: CurrentReading; library?: Book[]; jacket?: CommunityJacket; userId?: string; initial: Route; signIn(): Promise<void>; close(): void }) {
  const palette = useAppTheme();
  const jackets = useMemo(() => {
    const map = new Map<string, CommunityJacket>();
    for (const book of library ?? []) map.set(sharedBook(book).book_key, book);
    if (initial.screen === 'book' && jacket) map.set(initial.book.book_key, jacket);
    return map;
  }, [library, initial, jacket]);
  const [stack, setStack] = useState<Route[]>([initial]);
  const [revision, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const profile = useLoad(useCallback(() => userId ? community.profile(userId) : Promise.resolve(null), [userId]), revision);
  const run: Actions['run'] = async (act, message = '', done) => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setFeedback('');
    try { await act(); if (mounted.current) { done?.(); setFeedback(message); refresh(n => n + 1); } }
    catch (e) { if (mounted.current) setFeedback(reason(e)); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  };
  const open = (r: Route) => { Keyboard.dismiss(); setFeedback(''); setStack(s => [...s, r]); };
  const back = () => { Keyboard.dismiss(); setFeedback(''); if (stack.length === 1) close(); else setStack(s => s.slice(0, -1)); };
  useEffect(() => {
    if (!shelf) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (!pending.current) back(); return true; });
    return () => sub.remove();
  }, [shelf, stack.length, close]);
  const fullPage = initial.screen === 'home';
  const rootProfile = !!shelf && stack.length === 1;
  const route = stack[stack.length - 1];
  const title = route.screen === 'thread' ? route.list.name : route.screen === 'connections' ? (route.kind === 'followers' ? 'Followers' : 'Following') : route.screen === 'publish' ? 'Add to list' : route.screen === 'book' ? 'Book reviews' : route.screen === 'book-details' ? 'Book details' : route.screen === 'list' ? 'Reading list' : route.screen === 'profile' ? 'Reader profile'
    : route.screen === 'readlist' ? route.owner === userId ? 'My readlist' : '@' + route.handle + '’s readlist' : 'Community';
  const actions = { library, me: userId ?? '', profile: profile.value ?? null, run, open, back, revision, busy };
  if (route.screen === 'profile-settings') return (
    <ActionsContext.Provider value={actions}>
      <View style={styles.group}>
        {!!feedback && <Text accessibilityLiveRegion="polite" style={[type.labelLg, { color: palette.primary }]}>{feedback}</Text>}
        <Label heading>Reader profile</Label>
        {!userId ? <Button label="Sign in with Google" onPress={() => run(signIn)} />
          : profile.value === undefined ? <Wait {...profile} />
          : !profile.value ? <CreateProfile />
          : <>
            <EditProfile key={profile.value.handle} reader={profile.value} done={close} />
            <Label heading>Sharing</Label>
            <PublicReading owner={userId} shelf={currentReading} />
            <Button label={profile.value.share_readlist ? 'Make readlist private' : 'Show readlist on profile'}
              onPress={() => run(() => community.shareReadlist(userId, !profile.value?.share_readlist), 'Readlist visibility updated.')} />
          </>}
      </View>
    </ActionsContext.Provider>
  );
  const requestBack = () => { if (!pending.current) back(); };
  const showingDetails = route.screen === 'book-details' && !!renderBookDetails;
  const publicProfile = route.screen === 'profile' && route.owner !== userId;
  const content = <JacketContext.Provider value={jackets}><ActionsContext.Provider value={actions}>
      {!rootProfile && !showingDetails && <View style={{ paddingHorizontal: 16, paddingVertical: 8, flexDirection: fullPage ? 'row-reverse' : 'row', alignItems: 'center', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: palette.border }}>
        <View style={{ flex: 1 }}>{!publicProfile && <Label heading>{title}</Label>}</View><Pressable accessibilityRole="button" accessibilityLabel={fullPage || stack.length > 1 ? 'Back' : 'Close'} onPress={requestBack}
          disabled={busy} style={{ minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' }}>
          <Icon name={fullPage || stack.length > 1 ? 'arrow_back' : 'close'} color={palette.muted} size={22} />
        </Pressable>
      </View>}
      <View style={{ flexGrow: 1, flexShrink: 1, minHeight: 0 }}>
        {stack.map((route, index) => {
          const active = index === stack.length - 1;
          const rootProfile = !!shelf && index === 0;
          if (route.screen === 'book-details' && renderBookDetails) {
            return <ActivePageContext.Provider key={index} value={active}>
              <View pointerEvents={active ? 'auto' : 'none'} accessibilityElementsHidden={!active}
                importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
                style={active ? { flex: 1 } : [StyleSheet.absoluteFill, { opacity: 0 }]}>
                {renderBookDetails(route.book, requestBack, shelf ? () => {} : close, book => open({ screen: 'book', book }))}
              </View>
            </ActivePageContext.Provider>;
          }
          return <ActivePageContext.Provider key={index} value={active}>
            <ScrollView pointerEvents={active ? 'auto' : 'none'} accessibilityElementsHidden={!active}
              importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
              style={active ? undefined : [StyleSheet.absoluteFill, { opacity: 0 }]} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: shelf ? 20 : 16, paddingTop: rootProfile ? 8 : 16, paddingBottom: shelf?.bottomSpace ?? 16, gap: rootProfile ? 26 : 16 }}>
              {active && !!feedback && <Text accessibilityLiveRegion="polite" style={[type.labelLg, { color: palette.primary }]}>{feedback}</Text>}
              {rootProfile && shelf && userId && profile.value === undefined && <PersonalReading shelf={shelf} />}
              {rootProfile && shelf && !userId ? <>
                <ProfileBanner onSignIn={() => run(signIn)} busy={busy} />
                <PersonalReading shelf={shelf} />
              </>
                : route.screen === 'book-details' ? <BookPage book={route.book} />
                : !userId && route.screen === 'publish' ? <Button label="Sign in to share a passage" onPress={() => run(signIn)} />
                : !userId ? <GuestReviews book={route.screen === 'book' ? route.book : undefined} open={open} onSignIn={() => run(signIn)} />
                : profile.value === undefined ? <Wait {...profile} />
                : route.screen === 'publish' ? <PublishPassage entry={route.entry} />
                : route.screen === 'home' ? <Home />
                : route.screen === 'connections' ? <Connections owner={route.owner} kind={route.kind} />
                : route.screen === 'profile' ? <Profile key={route.owner} owner={route.owner} shelf={rootProfile ? shelf : undefined} />
                : route.screen === 'readlist' ? <Readlist owner={route.owner} />
                : route.screen === 'thread' ? <CommentThread list={route.list} parent={route.parent} />
                : route.screen === 'list' ? <ListDetail list={route.list} />
                : route.screen === 'book' ? <BookPage book={route.book} /> : null}
            </ScrollView>
          </ActivePageContext.Provider>;
        })}
      </View>
    </ActionsContext.Provider></JacketContext.Provider>;
  if (shelf) return content;
  if (fullPage) return (
    <Modal visible presentationStyle="fullScreen" statusBarTranslucent navigationBarTranslucent onRequestClose={requestBack}>
      <SafeAreaProvider style={{ flex: 1, backgroundColor: palette.background }}>
        <SafeAreaView style={{ flex: 1 }} accessibilityViewIsModal onAccessibilityEscape={requestBack}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
            {content}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
  return <ModalShell align="bottom" maxWidth={560} cardStyle={showingDetails ? { height: '88%' } : undefined} onClose={requestBack}>{content}</ModalShell>;
}
