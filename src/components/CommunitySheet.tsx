import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { useAppTheme } from '../AppTheme';
import { type } from '../theme';
import { community, PAGE_SIZE, type Reader, type ReadingList, type Review } from '../lib/community';
import type { SharedBook } from '../lib/communityBooks';
import { Icon } from './ui/Icon';
import { ModalShell } from './ui/ModalShell';

type Route = { screen: 'home' } | { screen: 'profile'; owner: string; handle: string } | { screen: 'readlist'; owner: string; handle?: string }
  | { screen: 'list'; list: ReadingList } | { screen: 'book'; book: SharedBook };
type Actions = {
  me: string; profile: Reader | null; revision: number; busy: boolean;
  open: (route: Route) => void; back: () => void;
  run: (action: () => Promise<unknown>, message?: string, done?: () => void) => void;
};
const ActionsContext = createContext<Actions | null>(null);
const useActions = () => useContext(ActionsContext)!;
const reason = (e: unknown) => e instanceof Error ? e.message : 'Could not load this page. Try again.';
const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  group: { gap: 8 }, card: { padding: 14, borderRadius: 10, gap: 4 },
  button: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', alignItems: 'center', borderRadius: 8 },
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
  const [attempt, retry] = useState(0);
  const [state, set] = useState<{ loader: typeof load; value?: T; error?: string }>();
  useEffect(() => {
    let active = true;
    set(previous => previous?.loader === load ? { ...previous, error: undefined } : undefined);
    void load().then(value => { if (active) set({ loader: load, value }); },
      e => { if (active) set({ loader: load, error: reason(e) }); });
    return () => { active = false; };
  }, [load, revision, attempt]);
  return { ...(state?.loader === load ? state : undefined), retry: () => retry(n => n + 1) };
}
function Wait({ error, retry }: { error?: string; retry(): void }) {
  return error ? <View style={styles.group}><Label>{error}</Label><Button label="Try again" onPress={retry} /></View> : <ActivityIndicator accessibilityLabel="Loading" />;
}
function Pages<T>({ load, item, empty }: { load(page: number): Promise<T[]>; item(v: T): React.ReactNode; empty: string }) {
  const { revision } = useActions();
  const [page, setPage] = useState(0);
  const query = useCallback(() => load(page), [load, page]);
  const state = useLoad(query, revision);
  if (!state.value) return <Wait {...state} />;
  return <View style={styles.group}>
    {state.value.length ? state.value.slice(0, PAGE_SIZE).map(item) : <Label>{empty}</Label>}
    {(page > 0 || state.value.length > PAGE_SIZE) && <View style={styles.row}>
      {page > 0 && <Button label="Previous page" onPress={() => setPage(p => p - 1)} />}
      {state.value.length > PAGE_SIZE && <Button label="Next page" onPress={() => setPage(p => p + 1)} />}
    </View>}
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
function CreateList() {
  const { me, run } = useActions();
  const [name, setName] = useState('');
  const id = useRef<string | null>(null);
  return <View style={styles.group}><Field label="New list name" value={name} change={setName} max={100} />
    <Button label="Create public list" disabled={!name.trim()} onPress={() => {
      const key = id.current ??= randomUUID();
      run(() => community.createList(key, me, name.trim()), 'List created.', () => { setName(''); id.current = null; });
    }} /></View>;
}
function Home() {
  const { me, profile, open } = useActions();
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [directory, setDirectory] = useState(false);
  const readers = useCallback((p: number) => community.readers(query, p), [query]);
  const lists = useCallback((p: number) => community.lists(null, p), []);
  return <>
    <View style={styles.row}><Button label="My readlist" onPress={() => open({ screen: 'readlist', owner: me })} />
      {profile && <Button label="My profile" onPress={() => open({ screen: 'profile', owner: me, handle: profile.handle })} />}</View>
    {!profile && <CreateProfile />}
    <View style={styles.row}><Button label="Community lists" selected={!directory} primary={!directory} onPress={() => setDirectory(false)} />
      <Button label="Find readers" selected={directory} primary={directory} onPress={() => setDirectory(true)} /></View>
    {directory ? <View style={styles.group}><Field label="Reader name" value={input} change={setInput} max={24} />
      <Button label="Search readers" onPress={() => setQuery(input.trim().toLowerCase().replace(/^@/, ''))} />
      <Pages key={query} load={readers} empty="No readers found." item={r => <Tile key={r.user_id} title={'@' + r.handle} onPress={() => open({ screen: 'profile', owner: r.user_id, handle: r.handle })} />} />
    </View> : <Pages load={lists} empty="No published lists yet." item={l => <ListTile key={l.id} list={l} />} />}
  </>;
}
function ListTile({ list }: { list: ReadingList }) {
  const { open } = useActions();
  return <Tile title={list.name} caption={'@' + list.reader_profiles.handle} onPress={() => open({ screen: 'list', list })} />;
}
function ReviewCard({ review, byBook }: { review: Review; byBook?: boolean }) {
  const { open } = useActions();
  return <Tile title={byBook ? '@' + review.reader_profiles.handle : review.title}
    caption={[review.rating ? '★ ' + review.rating + ' / 5' : '', review.body].filter(Boolean).join('\n')}
    onPress={() => byBook ? open({ screen: 'profile', owner: review.user_id, handle: review.reader_profiles.handle })
      : open({ screen: 'book', book: { book_key: review.book_key, title: review.title, author: review.author } })} />;
}
function GuestReviews({ book, open, onSignIn }: { book?: SharedBook; open: Actions['open']; onSignIn(): void }) {
  const palette = useAppTheme();
  const key = book?.book_key;
  const load = useCallback((page: number) => community.publicReviews(key, page), [key]);
  return <>
    {book && <Label>{book.author}</Label>}
    <Label heading>{book ? 'Reader reviews' : 'Recent reader reviews'}</Label>
    <Pages load={load} empty={book ? 'No reviews for this book yet.' : 'No reviews have been published yet.'} item={r => {
      const caption = ['@' + r.handle, r.rating === null ? '' : r.rating + ' / 5 stars', r.body].filter(Boolean).join('\n');
      const id = JSON.stringify([r.book_key, r.handle]);
      return book ? <View key={id} style={[styles.card, { backgroundColor: palette.surfaceContainer }]}><Label>{caption}</Label></View>
        : <Tile key={id} title={r.title} caption={caption}
            onPress={() => open({ screen: 'book', book: { book_key: r.book_key, title: r.title, author: r.author } })} />;
    }} />
    <Button label="Sign in to rate or review" onPress={onSignIn} />
  </>;
}
function Profile({ owner }: { owner: string }) {
  const { me, open, run, revision } = useActions();
  const reader = useLoad(useCallback(() => community.profile(owner), [owner]), revision);
  const lists = useCallback((p: number) => community.lists(owner, p), [owner]);
  const reviews = useCallback((p: number) => community.reviews('user_id', owner, p), [owner]);
  if (reader.value === undefined) return <Wait {...reader} />;
  if (!reader.value) return <Label>This profile is unavailable.</Label>;
  const shared = reader.value.share_readlist;
  return <>
    {(me === owner || shared) && <Button label={me === owner ? 'My readlist' : 'View readlist'} onPress={() => open({ screen: 'readlist', owner, handle: reader.value?.handle })} />}
    {me === owner && <><Label>{shared ? 'Your readlist is visible on your profile.' : 'Your readlist is private.'}</Label>
      <Button label={shared ? 'Make readlist private' : 'Show readlist on profile'} onPress={() => run(() => community.shareReadlist(me, !shared))} /></>}
    <Label heading>Lists</Label>{me === owner && <CreateList />}
    <Pages load={lists} empty="No published lists yet." item={l => <ListTile key={l.id} list={l} />} />
    <Label heading>Ratings and reviews</Label><Pages load={reviews} empty="No reviews yet." item={r => <ReviewCard key={r.book_key} review={r} />} />
  </>;
}
function Readlist({ owner }: { owner: string }) {
  const { open } = useActions();
  const books = useCallback((p: number) => community.readlist(owner, p), [owner]);
  return <Pages load={books} empty="No books to show. Save a title from its Reviews & lists page." item={b =>
    <Tile key={b.book_key} title={b.title} caption={b.author} onPress={() => open({ screen: 'book', book: b })} />} />;
}
function ListDetail({ list }: { list: ReadingList }) {
  const { me, profile, run, open, back } = useActions();
  const [body, setBody] = useState('');
  const id = useRef<string | null>(null);
  const books = useCallback((p: number) => community.listBooks(list.id, p), [list.id]);
  const comments = useCallback((p: number) => community.comments(list.id, p), [list.id]);
  const own = me === list.user_id;
  return <>
    <Button label={'By @' + list.reader_profiles.handle} onPress={() => open({ screen: 'profile', owner: list.user_id, handle: list.reader_profiles.handle })} />
    <Label heading>Books</Label><Pages load={books} empty={own ? 'Add books from Reviews & lists in Library or Browse.' : 'This list is empty.'} item={b => <View key={b.book_key}>
      <Tile title={b.title} caption={b.author} onPress={() => open({ screen: 'book', book: b })} />
      {own && <Button label={'Remove from list'} onPress={() => run(() => community.removeBook(list.id, b.book_key), 'Book removed.')} />}
    </View>} />
    <Label heading>Comments</Label>
    <Pages load={comments} empty="No comments yet." item={c => <View key={c.id}><Tile title={'@' + c.reader_profiles.handle} caption={c.body}
      onPress={() => open({ screen: 'profile', owner: c.user_id, handle: c.reader_profiles.handle })} />
      {(own || c.user_id === me) && <Button label="Remove comment" onPress={() => run(() => community.deleteComment(c.id), 'Comment removed.')} />}</View>} />
    {profile ? <View style={styles.group}><Field label="Write a comment" value={body} change={setBody} max={1500} multi />
      <Button primary label="Post comment" disabled={!body.trim()} onPress={() => {
        const key = id.current ??= randomUUID();
        run(() => community.comment(key, list.id, me, body.trim()), 'Comment posted.', () => { setBody(''); id.current = null; });
      }} /></View> : <CreateProfile />}
    {own && <Button label="Delete list" onPress={() => Alert.alert('Delete this list?', 'Its book entries and comments will also be removed.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => run(() => community.deleteList(list.id, me), 'List deleted.', back) },
    ])} />}
  </>;
}
function ReviewEditor({ book, initial }: { book: SharedBook; initial: Review | null }) {
  const { me, run } = useActions();
  const [rating, setRating] = useState(initial?.rating ?? null);
  const [body, setBody] = useState(initial?.body ?? '');
  return <View style={styles.group}><Label heading>Your review</Label>
    <View style={styles.row}>{[1,2,3,4,5].map(n => <Button key={n} label={n + ' ★'} selected={rating === n} primary={rating === n} onPress={() => setRating(rating === n ? null : n)} />)}</View>
    <Label>Your reader name, rating and review are visible to everyone.</Label>
    <Field label="Write a review (optional)" value={body} change={setBody} max={4000} multi />
    <View style={styles.row}><Button primary label={initial ? 'Update public review' : 'Publish review'} disabled={!rating && !body.trim()}
      onPress={() => run(() => community.publish(me, book, rating, body.trim()), 'Review published.')} />
      {initial && <Button label="Delete review" onPress={() => run(() => community.deleteReview(me, book.book_key), 'Review deleted.')} />}</View>
  </View>;
}
function BookPage({ book }: { book: SharedBook }) {
  const { me, profile, revision, run, open } = useActions();
  const [picking, setPicking] = useState(false);
  const saved = useLoad(useCallback(() => community.saved(me, book.book_key), [me, book.book_key]), revision);
  const mine = useLoad(useCallback(() => community.myReview(me, book.book_key), [me, book.book_key]), revision);
  const lists = useCallback((p: number) => community.lists(me, p), [me]);
  const reviews = useCallback((p: number) => community.reviews('book_key', book.book_key, p), [book.book_key]);
  return <>
    <Label>{book.author}</Label>
    <View style={styles.row}>{saved.value === undefined ? <Wait {...saved} /> : <Button label={saved.value ? 'Remove from readlist' : 'Save to readlist'}
      onPress={() => run(() => saved.value ? community.unsave(me, book.book_key) : community.save(me, book), saved.value ? 'Removed from readlist.' : 'Saved to readlist.')} />}
      {profile && <Button label={picking ? 'Close list picker' : 'Add to list'} onPress={() => setPicking(!picking)} />}</View>
    {picking && <View style={styles.group}><Label heading>Your lists</Label><CreateList />
      <Pages load={lists} empty="Create your first list above." item={l => <Tile key={l.id} title={l.name} caption="Add book to this list"
        onPress={() => run(() => community.addBook(l.id, book), 'Book saved to list.', () => open({ screen: 'list', list: l }))} />} /></View>}
    {profile ? mine.value === undefined ? <Wait {...mine} /> : <ReviewEditor key={mine.value ? 'existing' : 'new'} book={book} initial={mine.value} /> : <CreateProfile />}
    <Label heading>Reader reviews</Label><Pages load={reviews} empty="No reviews yet." item={r => <ReviewCard key={r.user_id} review={r} byBook />} />
  </>;
}

export function CommunityEntry({ userId, resolveBook, signIn }: { userId?: string; resolveBook?: () => Promise<SharedBook>; signIn(): Promise<void> }) {
  const [route, setRoute] = useState<Route | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const p = useAppTheme();
  const enter = async () => {
    if (!resolveBook) { setRoute({ screen: 'home' }); return; }
    setLoading(true); setError('');
    try {
      const book = await resolveBook();
      if (mounted.current) setRoute({ screen: 'book', book });
    } catch { if (mounted.current) setError('Could not open this book’s reviews. Try again.'); }
    finally { if (mounted.current) setLoading(false); }
  };
  return <><Pressable accessibilityRole="button" disabled={loading} accessibilityState={{ busy: loading }} onPress={enter}
    style={[styles.row, { minHeight: 44, justifyContent: 'center' }]}>
    <Icon name={resolveBook ? 'menu_book' : 'account_circle'} size={18} color={p.primary} />
    <Text style={[type.labelLg, { color: p.primary }]}>{resolveBook ? 'Reviews & lists' : 'Community'}</Text>
  </Pressable>{!!error && <Label>{error}</Label>}
    {route && <CommunitySheet userId={userId} initial={route} signIn={signIn} close={() => setRoute(null)} />}</>;
}
function CommunitySheet({ userId, initial, signIn, close }: { userId?: string; initial: Route; signIn(): Promise<void>; close(): void }) {
  const palette = useAppTheme();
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
  const open = (r: Route) => { setFeedback(''); setStack(s => [...s, r]); };
  const back = () => { setFeedback(''); if (stack.length === 1) close(); else setStack(s => s.slice(0, -1)); };
  const route = stack[stack.length - 1];
  const title = route.screen === 'book' ? route.book.title : route.screen === 'list' ? route.list.name : route.screen === 'profile' ? '@' + route.handle
    : route.screen === 'readlist' ? route.owner === userId ? 'My readlist' : '@' + route.handle + '’s readlist' : 'Community';
  return <ModalShell align="bottom" maxWidth={560} onClose={() => { if (!pending.current) back(); }}>
    <ActionsContext.Provider value={{ me: userId ?? '', profile: profile.value ?? null, run, open, back, revision, busy }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 10, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}><Label heading>{title}</Label></View><Button label={stack.length > 1 ? 'Back' : 'Close'} onPress={back} />
      </View>
      <ScrollView key={stack.length} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 16 }}>
        {!!feedback && <Text accessibilityLiveRegion="polite" style={[type.labelLg, { color: palette.primary }]}>{feedback}</Text>}
        {!userId ? <GuestReviews book={route.screen === 'book' ? route.book : undefined} open={open} onSignIn={() => run(signIn)} />
          : profile.value === undefined ? <Wait {...profile} />
          : route.screen === 'home' ? <Home />
          : route.screen === 'profile' ? <Profile owner={route.owner} />
          : route.screen === 'readlist' ? <Readlist owner={route.owner} />
          : route.screen === 'list' ? <ListDetail list={route.list} />
          : <BookPage book={route.book} />}
      </ScrollView>
    </ActionsContext.Provider>
  </ModalShell>;
}
