import { formatAddedDate } from '../lib/addedDate';
import type { DownloadControls } from './DownloadQueue';
import { DownloadQueue } from './DownloadQueue';
import { isBookFinished } from '../lib/bookStatus';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, BackHandler,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { browseLibrary, continueReadingBook, hasReadingHistory, libraryBookStatus, displayedBookProgress, type LibraryFilter, type LibrarySort } from '../lib/libraryBrowser';
import { libraryViewPreferences, type LibraryViewPreferences } from '../lib/libraryViewPreferences';
import { bookShelfLayout } from '../lib/bookShelfLayout';
import { bookMetadata, coverImageUrl, normalizeCoverTint, type BookCoverDraft, type CoverSaveResult } from '../lib/bookCover';
import { useIncomingEpub } from '../lib/useIncomingEpub';
import { IncomingEpubStatus } from './IncomingEpubStatus';
import type { BookRemovalResult } from '../lib/bookRemoval';
import { previewEpubCover } from '../lib/epubParser';
import { parseLocalBook } from '../lib/localBook';
import type { LocalStore } from '../lib/localStore';
import { colors, F, NAV_SPACE, type } from '../theme';
import { AppPalette, useAppTheme } from '../AppTheme';
import { Book, BookContentPage, ReadingGoal } from '../types';
import { LibraryRecoveryBook, type CatalogBook } from '../lib/catalog';
import { BookRemovalDialog } from './BookRemovalDialog';
import { BookCover, ExpandableCover, CLOTH, ClothTint } from './BookCover';
import { BrowseBooksScreen } from './BrowseBooksScreen';
import { BookDescription } from './BookDescription';
import { Icon } from './ui/Icon';
import { choiceAppearance, choiceStyles } from './ui/choiceStyles';
import { ModalShell } from './ui/ModalShell';
import { ProgressBar } from './ui/ProgressBar';
import { renderShelfChip, renderShelfSort, renderShelfViewOptions, shelfStyles } from './ui/ShelfControls';

import type { EpubSourceControls } from '../lib/epubSourcePreferences';

interface LibraryViewProps {
  downloads?: DownloadControls;
  completedDownloads?: number;
  renderCommunity?: (book: Book | CatalogBook) => React.ReactNode;
  sourceSettings?: EpubSourceControls;
  visible?: boolean;
  showTodayReading?: boolean;
  showContinueReading?: boolean;
  searchRequest?: number;
  onSearchRequestHandled?: () => void;
  storage: LocalStore;
  bookmarkCount?: number;
  onOpenBookmarks?: () => void;
  books: Book[];
  availableBookIds: readonly string[];
  libraryStatus: 'loading' | 'ready' | 'error';
  openingBookId?: string | null;
  recoveryBooks: LibraryRecoveryBook[];
  selectedBookId: string | null;
  readingGoal: ReadingGoal;
  globalCoverStyle: 'image' | 'typographic';
  onOpenBook: (bookId: string) => void;
  onSelectBook: (bookId: string | null) => void;
  onAddEpubBook: (book: Book, pages: BookContentPage[]) => Promise<void>;
  onIncomingBookSaved?: (bookId: string) => void;
  incomingPaused?: boolean;
  spaceLabel?: string;
  syncLabel?: string;
  onRepairBook?: (book: Book, chosen?: { uri: string; name: string }) => Promise<void>;
  onPrepareReadingCopy?: (book: Book) => Promise<void>;
  onSetBookFinished?: (id: string, finished: boolean) => Promise<boolean>;
  onRestoreImportedProgress: (book: Book, pages: BookContentPage[]) => Promise<Book>;
  onReimportRecoveryBook: (
    recovery: LibraryRecoveryBook,
    book: Book,
    pages: BookContentPage[]
  ) => Promise<void>;
  onUpdateBookCover: (bookId: string, draft: BookCoverDraft) => Promise<CoverSaveResult>;
  onRemoveBook: (bookId: string) => Promise<BookRemovalResult>;
  onRemoveBooks: (bookIds: readonly string[], recoveryIds?: readonly string[]) => Promise<BookRemovalResult>;
  showToast: (msg: string) => void;
  bottomInset: number;
  showBookActions?: boolean;
  closeBookActions?: () => void;
}

type Filter = LibraryFilter;
type Sort = LibrarySort;
type LibraryViewMode = 'grid' | 'list';
type RemovalChoice = { id: string; key: string; title: string; kind: 'book' | 'recovery' };

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All Books' },
  { id: 'reading', label: 'Reading' },
  { id: 'finished', label: 'Finished' },
  { id: 'downloaded', label: 'Downloaded' },
  { id: 'want', label: 'Want to Read' },
];

const SORTS: { id: Sort; label: string }[] = [
  { id: 'recent', label: 'Recent' },
  { id: 'title', label: 'Title' },
  { id: 'progress', label: 'Progress' },
];

function formatFileSize(bytes?: number): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return 'Unavailable';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatLastRead(value: string): string {
  if (!value || /^uploaded\b/i.test(value)) return 'Not yet read';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value || 'Not yet read' : date.toLocaleString();
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  spaceLabel, syncLabel, onRepairBook, visible: isVisible = true, showTodayReading = true, showContinueReading = true,
  searchRequest = 0,
  onSearchRequestHandled,
  storage, sourceSettings, renderCommunity,
  bookmarkCount = 0, onOpenBookmarks,
  books,
  availableBookIds,
  libraryStatus,
  openingBookId,
  recoveryBooks,
  selectedBookId, showBookActions, closeBookActions, downloads, completedDownloads = 0,
  readingGoal,
  globalCoverStyle,
  onOpenBook,
  onSelectBook,
  onAddEpubBook, onSetBookFinished, onPrepareReadingCopy, onIncomingBookSaved, incomingPaused = false,
  onRestoreImportedProgress,
  onReimportRecoveryBook,
  onUpdateBookCover,
  onRemoveBook,
  onRemoveBooks,
  showToast,
  bottomInset,
}) => {
  const { width, fontScale } = useWindowDimensions();
  const [showFormats, setShowFormats] = useState(false);
  const summaryStacked = width < 350 || fontScale > 1.25;
  const colors = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [viewPreferences, setViewPreferences] = useState(() => libraryViewPreferences(null));
  const [preferencesReady, setPreferencesReady] = useState(false);
  const preferencesTouched = useRef(false);
  const { query, filter, sort, viewMode, gridColumns } = viewPreferences;
  const changeView = (change: Partial<LibraryViewPreferences>) => {
    preferencesTouched.current = true; setPreferencesReady(true);
    setViewPreferences(previous => ({ ...previous, ...change }));
  };
  const setQuery = (query: string) => changeView({ query });
  const setFilter = (filter: Filter) => changeView({ filter });
  const setSort = (sort: Sort) => changeView({ sort });
  const setViewMode = (viewMode: LibraryViewMode) => changeView({ viewMode });
  useEffect(() => {
    let active = true;
    void Promise.resolve(storage.loadJSON?.('libraryViewPreferences')).then(value => {
      if (active) { if (!preferencesTouched.current) setViewPreferences(libraryViewPreferences(value)); setPreferencesReady(true); }
    }).catch(() => { /* Library data stays available if optional view preferences cannot be read. */ });
    return () => { active = false; };
  }, [storage]);
  useEffect(() => {
    if (preferencesReady) void Promise.resolve(storage.saveJSONStrict?.('libraryViewPreferences', viewPreferences)).catch(() => undefined);
  }, [storage, preferencesReady, viewPreferences]);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInput = useRef<TextInput>(null);
  const searching = searchOpen || Boolean(query);
  const openSearch = () => { setSearchOpen(true); setFilter('all'); };
  useEffect(() => { if (isVisible && searchRequest) { openSearch(); onSearchRequestHandled?.(); } }, [searchRequest, isVisible]);
  useEffect(() => { if (isVisible && searchOpen) searchInput.current?.focus(); else if (!isVisible) searchInput.current?.blur(); }, [searchOpen, searchRequest, isVisible]);
  const [browseViewMode, setBrowseViewMode] = useState<LibraryViewMode>('grid');
  const [importing, setImporting] = useState(false);
  const [reimportingId, setReimportingId] = useState<string | null>(null);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [editing, setEditing] = useState<Book | null>(null);
  const [removingBook, setRemovingBook] = useState<Book | null>(null);
  const [selection, setSelection] = useState<string[] | null>(null);
  const [removingSelection, setRemovingSelection] = useState<RemovalChoice[] | null>(null);
  const selecting = selection !== null;
  const selectedIds = new Set(selection ?? []);
  const removalChoices: RemovalChoice[] = [...books.map(book => ({ id: book.id, key: `book:${book.id}`, title: book.title, kind: 'book' as const })), ...recoveryBooks.map(book => ({ id: book.id, key: `recovery:${book.id}`, title: book.title, kind: 'recovery' as const }))];
  const selectedBooks = selecting ? removalChoices.filter(book => selectedIds.has(book.key)) : [];
  const toggleSelection = (id: string) => setSelection(current => current?.includes(id) ? current.filter(value => value !== id) : [...(current ?? []), id]);
  const selectBook = (id: string) => {
    if (libraryStatus !== 'ready') return;
    searchInput.current?.blur();
    if (!selecting) {
      // Native haptics respect Android's system feedback setting. Selection still
      // works on devices that have no haptic engine or have feedback disabled.
      const feedback = Platform.OS === 'android'
        ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Long_Press)
        : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      void feedback.catch(() => undefined);
    }
    toggleSelection(id);
  };
  useEffect(() => {
    setSelection(current => {
      if (current === null) return current;
      const remaining = current.filter(key => removalChoices.some(book => book.key === key));
      return remaining.length === current.length ? current : remaining;
    });
  }, [books, recoveryBooks]);
  useEffect(() => { if (libraryStatus !== 'ready') setSelection(null); }, [libraryStatus]);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const libraryMounted = useRef(true);
  useEffect(() => { libraryMounted.current = true; return () => { libraryMounted.current = false; }; }, []);
  useEffect(() => { setShowDiagnostics(false); }, [selectedBookId]);
  const removalDialog = removingBook ? <BookRemovalDialog title={removingBook.title} onClose={() => setRemovingBook(null)} onRemove={async () => {
    const result = await onRemoveBook(removingBook.id);
    if (result.removed && libraryMounted.current) { setRemovingBook(null); onSelectBook(null); }
    return result;
  }} /> : null;
  const selectionDialog = removingSelection ? <BookRemovalDialog titles={removingSelection.map(book => book.title)} onClose={() => setRemovingSelection(null)} onRemove={async () => {
    const ids = removingSelection.filter(book => book.kind === 'book').map(book => book.id);
    const recoveryIds = removingSelection.filter(book => book.kind === 'recovery').map(book => book.id);
    const result = await onRemoveBooks(ids, recoveryIds.length ? recoveryIds : undefined);
    if (result.removed && libraryMounted.current) { setRemovingSelection(null); setSelection(null); }
    return result;
  }} /> : null;
  const selectedBook = isVisible ? books.find((book) => book.id === selectedBookId) ?? null : null;

  useEffect(() => {
    if (!isVisible || !selecting) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setSelection(null);
      return true;
    });
    return () => subscription.remove();
  }, [selecting, isVisible]);

  useEffect(() => {
    if (!isVisible || !selectedBook) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onSelectBook(null);
      return true;
    });
    return () => subscription.remove();
  }, [selectedBook, onSelectBook, isVisible]);

  const { columns, cardWidth } = bookShelfLayout(width, fontScale, gridColumns);
  const available = useMemo(() => new Set(availableBookIds), [availableBookIds]);
  const featured = isVisible && libraryStatus === 'ready' ? continueReadingBook(books, available) : undefined;
  const results = useMemo(() => {
    if (!isVisible) return { books: [], recovery: [] };
    const result = browseLibrary(books, recoveryBooks, query, filter, sort, available);
    return result;
  }, [books, recoveryBooks, query, filter, sort, available, isVisible]);
  const visible = results.books;
  const visibleRecoveryBooks = results.recovery;
  const shownKeys = [...visible.map(book => `book:${book.id}`), ...visibleRecoveryBooks.map(book => `recovery:${book.id}`)];
  const allShownSelected = shownKeys.length > 0 && shownKeys.every(key => selectedIds.has(key));
  const hiddenSelectedCount = selectedBooks.filter(book => !shownKeys.includes(book.key)).length;
  const filtered = Boolean(query.trim()) || filter !== 'all';
  const resetFilters = () => { setQuery(''); setFilter('all'); };
  const textStatus = (id: string) => libraryStatus === 'loading' ? 'Checking saved text.' : libraryStatus === 'error' ? 'Saved text could not be checked.' : available.has(id) ? 'Text saved on this device.' : 'File needed on this device.';
  const addToLibrary = async (book: Book, pages: BookContentPage[]) => {
    book = { ...book, addedAt: book.addedAt || new Date().toISOString() };
    await onAddEpubBook(book, pages);
    if (!libraryMounted.current) return;
    showNewBook();
  };
  const showNewBook = () => {
    changeView({ query: '', filter: 'all', sort: 'recent' });
    setSearchOpen(false);
    setSelection(null);
  };
  const previousDownloads = useRef(completedDownloads);
  useEffect(() => {
    if (previousDownloads.current === completedDownloads) return;
    previousDownloads.current = completedDownloads;
    showNewBook();
  }, [completedDownloads]);
  const incoming = useIncomingEpub({
    storage, enabled: libraryStatus === 'ready' && !incomingPaused && !importing && !reimportingId && !editing && !removingBook && !removingSelection,
    commit: addToLibrary, restore: onRestoreImportedProgress,
    onStart: () => { setBrowseOpen(false); showToast('Adding shared EPUB to your Library…'); },
    onSaved: id => { if (isVisible) { if (onIncomingBookSaved) onIncomingBookSaved(id); else onSelectBook(id); } },
    showToast,
  });
  const canImport = libraryStatus === 'ready' && !importing && !reimportingId && !incoming?.busy;
  const readingTime = readingGoal.minutesReadToday;
  const readingTimeLabel =
    readingTime >= 60
      ? `${Math.floor(readingTime / 60)}h ${readingTime % 60}m`
      : `${readingTime} min`;

  const handleImport = async () => {
    if (!canImport) return;
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      setImporting(true);
      const { book, pages } = await parseLocalBook(asset.uri, asset.name, storage);
      if (book.fileFormat?.endsWith('(text copy)')) {
        const sample = pages.slice(0, 2).map(page => page.dropCap + page.paragraph1 + ' ' + page.paragraph2Lead + page.highlightedText + page.paragraph2Rest).join(' ').slice(0, 240);
        const accepted = await new Promise<boolean>(resolve => Alert.alert(book.title,
          `${pages.length} passages · Text only. Keep the original for images and formatting.\n\n${sample}`,
          [{ text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Add to Library', onPress: () => resolve(true) }], { cancelable: false }));
        if (!accepted) { storage.removeBookFiles(book.id, book.coverUrl); return; }
      }
      const bookWithProgress = await onRestoreImportedProgress(book, pages);
      await addToLibrary(bookWithProgress, pages);
    } catch (err: unknown) {
      console.warn('Book import failed:', err);
      showToast(err instanceof Error ? err.message : 'Failed to read this file');
    } finally {
      setImporting(false);
    }
  };

  const handleReimportRecovery = async (recovery: LibraryRecoveryBook) => {
    if (!canImport) return;
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      setReimportingId(recovery.id);
      const { book, pages } = await parseLocalBook(asset.uri, asset.name, storage);
      await onReimportRecoveryBook(recovery, book, pages);
    } catch (err: unknown) {
      console.warn(`Book re-import failed for "${recovery.title}":`, err);
      showToast(err instanceof Error ? err.message : 'Failed to re-import this book');
    } finally {
      setReimportingId(null);
    }
  };

  // The download controller remains alive while the expensive shelf is hidden.
  if (!isVisible) return null;

  if (selectedBook) return renderLibraryDetails({
    selectedBook, libraryStatus, available: available.has(selectedBook.id), renderCommunity,
    globalCoverStyle, onOpenBook, openingBookId, onSetBookFinished, onRepairBook, onPrepareReadingCopy, bottomInset,
    showBookActions, closeBookActions, showDiagnostics, setShowDiagnostics, removalDialog,
    incomingStatus: <IncomingEpubStatus state={incoming} />,
    onEdit: () => { setEditing(selectedBook); onSelectBook(null); },
    onRemove: () => setRemovingBook(selectedBook),
  }, styles, colors, width, summaryStacked);

  const renderBook = (b: Book) => (
            <View key={b.id} style={viewMode === 'grid' ? { width: cardWidth } : { width: '100%' }}>
              <Pressable
                onPress={() => selecting ? toggleSelection(`book:${b.id}`) : onSelectBook(b.id)}
                onLongPress={() => selectBook(`book:${b.id}`)}
                delayLongPress={400}
                accessibilityRole={selecting ? 'checkbox' : 'button'}
                accessibilityState={selecting ? { checked: selectedIds.has(`book:${b.id}`) } : undefined}
                accessibilityLabel={`${b.title} by ${b.author}. ${libraryBookStatus(b)}. ${textStatus(b.id)}`}
                accessibilityHint={selecting ? 'Select or deselect this book' : 'Open book details'}
                accessibilityActions={[{ name: 'longpress', label: selecting ? 'Toggle book selection' : 'Select book' }]}
                onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'longpress') selectBook(`book:${b.id}`); }}
                style={viewMode === 'grid' ? undefined : [styles.libraryListCard, { paddingRight: 60 }]}
              >
                <BookCover
                  book={b}
                  style={b.coverStyle || globalCoverStyle}
                  size={viewMode === 'list' ? 'compact' : 'regular'}
                  variant={viewMode === 'grid' ? 'library' : 'default'}
                  containerStyle={
                    viewMode === 'grid'
                      ? { width: '100%', aspectRatio: 2 / 3 }
                      : styles.libraryListCover
                  }
                  badge={
                    viewMode === 'grid'
                      ? { kind: 'percent', value: displayedBookProgress(b) }
                      : undefined
                  }
                />
                {selecting && <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={[styles.selectionMark, selectedIds.has(`book:${b.id}`) && styles.selectionMarkChecked]}>
                  {selectedIds.has(`book:${b.id}`) && <Icon name="check" size={18} color={colors.onPrimaryContainer} />}
                </View>}
                <View style={viewMode === 'list' ? styles.libraryListCopy : undefined}>
                  <Text style={[viewMode === 'grid' ? styles.shelfTitle : styles.cardTitle, viewMode === 'grid' && columns === 3 && shelfStyles.denseTitle]} numberOfLines={2} ellipsizeMode="tail">{b.title}</Text>
                  <Text style={[viewMode === 'grid' ? styles.shelfAuthor : styles.cardAuthor, viewMode === 'grid' && columns === 3 && shelfStyles.denseAuthor]} numberOfLines={viewMode === 'grid' ? 2 : 1} ellipsizeMode="tail">{b.author}</Text>
                  {viewMode === 'list' ? (
                    <Text style={styles.listBookProgress}>
                      {libraryBookStatus(b)} · Position {b.currentPage} of {b.totalPages}
                    </Text>
                  ) : null}
                  {libraryStatus === 'ready' && !available.has(b.id) && <Text style={styles.listBookProgress}>File needed on this device</Text>}
                </View>
              </Pressable>
              {!selecting && <View pointerEvents="box-none" style={viewMode === 'grid' ? styles.coverActions : StyleSheet.absoluteFill}>
                <Pressable onPress={() => { if (libraryStatus === 'ready') setEditing(b); }} disabled={libraryStatus !== 'ready'}
                  accessibilityRole="button" accessibilityLabel={`Edit book ${b.title}`} accessibilityState={{ disabled: libraryStatus !== 'ready' }}
                  style={viewMode === 'grid' ? styles.shelfEditTarget : styles.editBookAction}>
                  <View pointerEvents="none" style={styles.shelfEditFace}>
                    <Icon name="edit" size={16} color={colors.muted} />
                  </View>
                </Pressable>
              </View>}
            </View>
  );
  const renderRecovery = (recovery: LibraryRecoveryBook) => {
            const isReimporting = reimportingId === recovery.id;
            const key = `recovery:${recovery.id}`;
            const disabled = selecting ? libraryStatus !== 'ready' : !canImport;
            return (
              <View key={key} style={viewMode === 'grid' ? { width: cardWidth } : { width: '100%' }}>
              <Pressable
                onPress={() => { if (disabled) return; if (selecting) toggleSelection(key); else void handleReimportRecovery(recovery); }}
                onLongPress={() => { if (canImport) selectBook(key); }}
                delayLongPress={400}
                disabled={disabled}
                style={[
                  viewMode === 'grid' ? undefined : [styles.libraryListCard, { paddingRight: 60 }],
                  { opacity: reimportingId && !isReimporting ? 0.55 : 1 },
                ]}
                accessibilityRole={selecting ? 'checkbox' : 'button'}
                accessibilityState={{ disabled, busy: isReimporting, ...(selecting ? { checked: selectedIds.has(key) } : {}) }}
                accessibilityLabel={selecting ? `${recovery.title} by ${recovery.author}. Needs re-import.` : `Re-import ${recovery.title} from a local file`}
                accessibilityHint={selecting ? 'Select or deselect this book' : 'Choose the original file. Hold to select for removal.'}
                accessibilityActions={[{ name: 'longpress', label: selecting ? 'Toggle book selection' : 'Select book' }]}
                onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'longpress' && canImport) selectBook(key); }}
              >
                <View style={viewMode === 'list' ? styles.libraryListCover : undefined}>
                  <BookCover
                    book={{
                      title: recovery.title,
                      author: recovery.author,
                      coverUrl: '',
                      coverAlt: `Typographic cover for ${recovery.title}`,
                    }}
                    style="typographic"
                    size={viewMode === 'list' ? 'compact' : 'regular'}
                    variant={viewMode === 'grid' ? 'library' : 'default'}
                    containerStyle={
                      viewMode === 'grid'
                        ? { width: '100%', aspectRatio: 2 / 3 }
                        : styles.libraryListCoverInner
                    }
                  />
                  {viewMode === 'grid' ? (
                    <View style={[styles.reimportBadge, { backgroundColor: colors.primaryContainer }]}>
                      <Icon
                        name={isReimporting ? 'sync' : 'upload_file'}
                        size={13}
                        color={colors.onPrimaryContainer}
                        spin={isReimporting}
                      />
                      <Text style={[styles.reimportBadgeText, { color: colors.onPrimaryContainer }]}>
                        {isReimporting ? 'Importing' : 'Re-import'}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <View style={viewMode === 'list' ? styles.libraryListCopy : undefined}>
                  <Text style={[viewMode === 'grid' ? styles.shelfTitle : styles.cardTitle, viewMode === 'grid' && columns === 3 && shelfStyles.denseTitle]} numberOfLines={2} ellipsizeMode="tail">{recovery.title}</Text>
                  <Text style={[viewMode === 'grid' ? styles.shelfAuthor : styles.cardAuthor, viewMode === 'grid' && columns === 3 && shelfStyles.denseAuthor]} numberOfLines={viewMode === 'grid' ? 2 : 1} ellipsizeMode="tail">{recovery.author}</Text>
                  {viewMode === 'list' ? (
                    <>
                      <Text style={styles.listBookProgress}>Needs the original file</Text>
                      <View style={[styles.listRecoveryBadge, { backgroundColor: colors.primaryContainer }]}>
                        <Icon
                          name={isReimporting ? 'sync' : 'upload_file'}
                          size={13}
                          color={colors.onPrimaryContainer}
                          spin={isReimporting}
                        />
                        <Text style={[styles.reimportBadgeText, { color: colors.onPrimaryContainer }]}>
                          {isReimporting ? 'Importing' : 'Re-import'}
                        </Text>
                      </View>
                    </>
                  ) : null}
                </View>
                {selecting && <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={[styles.selectionMark, selectedIds.has(key) && styles.selectionMarkChecked]}>
                  {selectedIds.has(key) && <Icon name="check" size={18} color={colors.onPrimaryContainer} />}
                </View>}
              </Pressable>
              {!selecting && <Pressable onPress={() => { if (canImport) setRemovingSelection([{ id: recovery.id, key, title: recovery.title, kind: 'recovery' }]); }} disabled={!canImport}
                accessibilityRole="button" accessibilityLabel={`Remove re-import entry ${recovery.title}`} accessibilityState={{ disabled: !canImport }}
                style={[styles.recoveryRemoveTarget, !canImport && { opacity: 0.4 }]}>
                <View pointerEvents="none" style={styles.shelfEditFace}><Icon name="delete_outline" size={16} color={colors.muted} /></View>
              </Pressable>}
              </View>
            );
  };
  const entries = [
    ...visible.map(book => ({ key: `book:${book.id}`, book, recovery: null as LibraryRecoveryBook | null })),
    ...visibleRecoveryBooks.map(recovery => ({ key: `recovery:${recovery.id}`, book: null as Book | null, recovery })),
  ];
  const rowSize = viewMode === 'grid' ? columns : 1;
  const rows: (typeof entries)[] = [];
  for (let index = 0; index < entries.length; index += rowSize) rows.push(entries.slice(index, index + rowSize));
  return <>
    <View style={{ flex: 1 }}>
    {downloads && !browseOpen && <DownloadQueue downloads={downloads} />}
    {selecting && <View style={styles.selectionDock}>
      <View style={styles.selectionBar}>
        <Pressable onPress={() => setSelection(null)} accessibilityRole="button" accessibilityLabel="Exit book selection" style={styles.smallAction}><Icon name="close" size={22} color={colors.onSurface} /></Pressable>
        <Text accessibilityLiveRegion="polite" style={styles.selectionCount}>{selectedBooks.length} selected</Text>
        <Pressable onPress={() => setSelection(current => allShownSelected ? (current ?? []).filter(key => !shownKeys.includes(key)) : [...new Set([...(current ?? []), ...shownKeys])])}
          disabled={!shownKeys.length} accessibilityRole="button" accessibilityLabel={allShownSelected ? 'Deselect all shown books' : 'Select all shown books'} accessibilityState={{ disabled: !shownKeys.length }} style={styles.selectionAction}>
          <Text style={styles.selectionActionText}>{allShownSelected ? 'Deselect shown' : 'Select shown'}</Text>
        </Pressable>
        <Pressable onPress={() => { if (selectedBooks.length) setRemovingSelection(selectedBooks); }} disabled={!selectedBooks.length}
          accessibilityRole="button" accessibilityLabel={`Remove ${selectedBooks.length} selected ${selectedBooks.length === 1 ? 'book' : 'books'}`} accessibilityState={{ disabled: !selectedBooks.length }} style={[styles.selectionAction, !selectedBooks.length && { opacity: 0.4 }]}>
          <Icon name="delete_outline" size={20} color={colors.danger} /><Text style={styles.selectionRemoveText}>Remove</Text>
        </Pressable>
      </View>
      {hiddenSelectedCount > 0 && <Text accessibilityLiveRegion="polite" style={styles.selectionHint}>{hiddenSelectedCount} selected {hiddenSelectedCount === 1 ? 'book is' : 'books are'} outside this view.</Text>}
    </View>}
    {searching && <View style={styles.searchDock}>
      <View style={styles.librarySearch}>
        <Icon name="search" size={20} color={colors.muted} />
        <TextInput ref={searchInput} value={query} onChangeText={value => setQuery(value.slice(0, 200))} maxLength={200}
          accessibilityLabel="Search Library by title or author" placeholder="Search titles or authors" placeholderTextColor={colors.muted}
          autoFocus={searchOpen} autoCapitalize="none" autoCorrect={false} returnKeyType="search" onSubmitEditing={() => searchInput.current?.blur()} style={styles.librarySearchInput} />
        {query.length > 0 && <Pressable onPress={() => setQuery('')} accessibilityRole="button" accessibilityLabel="Clear Library search" style={styles.smallAction}>
          <Icon name="close" size={18} color={colors.muted} />
        </Pressable>}
      </View>
      <Pressable onPress={() => { searchInput.current?.blur(); setSearchOpen(false); setQuery(''); }} accessibilityRole="button" accessibilityLabel="Hide Library search" accessibilityState={{ expanded: true }} style={styles.smallAction}>
        <Text style={{ ...type.labelSm, color: colors.primary }}>Cancel</Text>
      </Pressable>
    </View>}
    <FlatList
      testID="library-collection"
      accessibilityLabel={`Library ${viewMode === 'grid' ? `grid, ${columns} ${columns === 1 ? 'column' : 'columns'}` : 'list'}`}
      key={`${viewMode}:${rowSize}`}
      data={rows}
      keyExtractor={row => row.map(entry => entry.key).join('|')}
      renderItem={({ item }) => <View style={viewMode === 'grid' ? styles.collectionRow : styles.collectionListRow}>
        {item.map(entry => entry.book ? renderBook(entry.book) : renderRecovery(entry.recovery!))}
      </View>}
      ListHeaderComponent={<View style={styles.collectionHeader}>
      <IncomingEpubStatus state={incoming} />
      {!!spaceLabel && <Text style={{ ...type.bodySm, color: colors.muted }}>
        {spaceLabel} · {available.size} on device · {syncLabel}
      </Text>}
      {libraryStatus !== 'ready' && (
        <View style={styles.statusCard}>
          <Text accessibilityRole={libraryStatus === 'error' ? 'alert' : undefined} accessibilityLiveRegion="polite" style={styles.statusText}>
            {libraryStatus === 'loading' ? 'Loading your saved library and reading files…' : 'Your saved library could not be loaded. Existing data has been kept. Restart Folio before importing or changing books.'}
          </Text>
        </View>
      )}
      {!searching && !selecting && <>
      {/* Continue reading */}
      {libraryStatus === 'ready' && showContinueReading && (featured ? (
        <View>

          <Pressable onPress={() => onOpenBook(featured.id)} accessibilityRole="button" accessibilityLabel={`Resume ${featured.title} by ${featured.author}`} style={styles.featured}>
            <BookCover
              book={featured}
              style={featured.coverStyle || globalCoverStyle}
              size="compact"
              containerStyle={{ width: 60, aspectRatio: 2 / 3 }}
            />
            <View style={{ flex: 1, justifyContent: 'space-between' }}>
              <View>
                <Text style={styles.sectionLabel}>Continue reading</Text>
                <Text style={styles.featTitle} numberOfLines={2}>
                  {featured.title}
                </Text>
                <Text style={styles.featAuthor}>{featured.author}</Text>
              </View>
              <View style={{ gap: 6 }}>
                <ProgressBar percent={displayedBookProgress(featured)} height={5} />
                <View style={styles.featFoot}>
                  <Text style={styles.featPct}>{displayedBookProgress(featured)}% complete</Text>

                </View>
              </View>
            </View>
          </Pressable>
        </View>
      ) : !filtered && (
        <View style={styles.emptyCard}>
          <Icon name="local_library" size={36} color={colors.secondaryFixedDim} />
          <Text accessibilityRole="header" style={styles.emptyTitle}>{books.length || recoveryBooks.length ? 'Choose your next read' : 'Your library is empty'}</Text>
          <Text style={styles.emptyBody}>{books.length || recoveryBooks.length ? 'Open a book below to start reading, or re-import a book whose text is missing.' : 'Browse books or import a file from your device to start reading.'}</Text>
        </View>
      ))}

      {showTodayReading && <View testID="library-reading-summary" style={[styles.goalCard, summaryStacked && styles.goalCardStacked]}>
        <View style={[styles.readingToday, summaryStacked && styles.readingTodayStacked]}>
          <View style={styles.readingTimeIcon}><Icon name="schedule" size={20} color={colors.primary} /></View>
          <View style={{ flex: 1 }}><Text accessibilityRole="header" style={styles.goalTitle}>Today’s reading</Text><Text style={styles.goalSub}>{readingTimeLabel} read today</Text></View>
        </View>
        <View style={[styles.readingStats, summaryStacked && styles.readingStatsStacked]}>
          <View accessible accessibilityLabel={`${readingGoal.streakDays} day streak`} style={styles.readingStat}>
            <View style={styles.statTotal}><Icon name="local_fire_department" size={15} color={colors.primary} /><Text style={styles.statValue}>{readingGoal.streakDays}</Text></View>
            <Text style={styles.statLabel}>Streak</Text>
          </View>
          <View accessible accessibilityLabel={`${readingGoal.booksFinishedYear} ${readingGoal.booksFinishedYear === 1 ? 'book' : 'books'} finished this year`} style={styles.readingStat}>
            <View style={styles.statTotal}><Icon name="book" size={15} color={colors.primary} /><Text style={styles.statValue}>{readingGoal.booksFinishedYear}</Text></View>
            <Text style={styles.statLabel}>Finished</Text>
          </View>
        </View>
      </View>}

      {/* Get books: browse the free catalog, or import a file */}
      <View style={styles.bookSourceActions}>
        <Pressable onPress={() => { if (libraryStatus === 'ready') setBrowseOpen(true); }} disabled={libraryStatus !== 'ready'} accessibilityRole="button" accessibilityLabel="Browse books" accessibilityState={{ disabled: libraryStatus !== 'ready' }} style={styles.browseBtn}>
          <Icon name="explore" size={20} color="#fff" />
          <View style={{ flex: 1 }}>
            <Text style={styles.browseTitle}>Browse books</Text>
            <Text style={styles.browseSub}>Explore the catalog</Text>
          </View>
          <Icon name="chevron_right" size={20} color="#fff" />
        </Pressable>
        <Pressable onPress={handleImport} disabled={!canImport} accessibilityRole="button" accessibilityLabel="Import file" accessibilityState={{ disabled: !canImport, busy: importing }} style={[styles.importBtn, !canImport && { opacity: 0.7 }]}>
          <Icon name={importing ? 'sync' : 'upload_file'} size={20} color={colors.primary} spin={importing} />
          <Text style={styles.importText}>{importing ? 'Reading…' : 'Import file'}</Text>
        </Pressable>
      </View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: showFormats }} onPress={() => setShowFormats(!showFormats)}
        style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={{ ...type.labelSm, color: colors.primary }}>{showFormats ? 'Hide supported formats' : 'Supported file formats'}</Text>
      </Pressable>
      {showFormats && <Text style={{ ...type.bodySm, color: colors.muted }}>
        EPUB up to 64 MB. Text copies from UTF-8 TXT, Markdown, HTML and FB2 up to 4 MB or DOCX up to 16 MB. Keep your original for images and layout.
      </Text>}
      </>}

      {/* Saved passages sit beside collection filters, without a separate shortcut row. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        <Pressable onPress={onOpenBookmarks} disabled={!onOpenBookmarks || selecting} accessibilityRole="button" accessibilityLabel={`Library bookmarks, ${bookmarkCount} saved`} accessibilityHint="Open saved bookmarks across your library" accessibilityState={{ disabled: !onOpenBookmarks || selecting }} style={styles.bookmarkTarget}>
          <View pointerEvents="none" style={styles.bookmarkFace}><Icon name="bookmark" size={15} color={colors.primary} /><Text style={styles.bookmarkText}>Bookmarks</Text><Text style={styles.bookmarkCountText}>{bookmarkCount}</Text></View>
        </Pressable>
        {FILTERS.map(f => renderShelfChip(colors, f.label, filter === f.id, () => setFilter(f.id)))}
      </ScrollView>

      {/* Sort + cover style */}
      <View style={styles.toolRow}>
        <View style={styles.sortGroup}>
          <Icon name="sort" size={16} color={colors.muted} />
          {SORTS.map(s => renderShelfSort(colors, s.label, `Sort Library by ${s.label}`, sort === s.id, () => setSort(s.id)))}
        </View>
        {renderShelfViewOptions(colors, viewMode, gridColumns, setViewMode, gridColumns => changeView({ gridColumns }))}
      </View>
      {viewMode === 'grid' && columns !== gridColumns && <Text style={styles.resultCount}>Using {columns} {columns === 1 ? 'column' : 'columns'} to keep this layout readable.</Text>}

      {(searching || filtered || libraryStatus !== 'ready') && <Text accessibilityLiveRegion="polite" style={styles.resultCount}>
        {libraryStatus === 'loading' ? 'Checking saved books…' : libraryStatus === 'error' ? 'Saved library unavailable' : `${visible.length} ${visible.length === 1 ? 'book' : 'books'} · ${readingTimeLabel} read today${visibleRecoveryBooks.length ? ` · ${visibleRecoveryBooks.length} need a file` : ''}`}
      </Text>}

      </View>}
      ListEmptyComponent={
        <View style={styles.noResults}>
          <Text style={styles.emptyBody}>{libraryStatus === 'loading' ? 'Checking saved books…' : libraryStatus === 'error' ? 'Library results are unavailable until loading succeeds.' : filtered ? 'No books match this search and filter. Try another title or author.' : 'No books to show yet.'}</Text>
          {filtered && (
            <Pressable
              onPress={resetFilters} accessibilityRole="button" accessibilityLabel="Clear Library search and filters" style={styles.smallAction}
            >
              <Text style={styles.reset}>Clear search and filters</Text>
            </Pressable>
          )}
        </View>
      }
      contentContainerStyle={[styles.collectionContent, { paddingBottom: NAV_SPACE + bottomInset }]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      initialNumToRender={4}
      maxToRenderPerBatch={4}
      windowSize={5}
      removeClippedSubviews={false}
    />
    </View>
      {browseOpen && (
        <BrowseBooksScreen
          storage={storage} sourceSettings={sourceSettings} renderCommunity={renderCommunity}
          books={books}
          availableBookIds={availableBookIds}
          viewMode={browseViewMode}
          onViewModeChange={setBrowseViewMode}
          gridColumns={gridColumns}
          onGridColumnsChange={gridColumns => changeView({ gridColumns })}
          onAddEpubBook={addToLibrary}
          downloads={downloads}
          onOpenBook={onOpenBook}
          showToast={showToast}
          onClose={() => setBrowseOpen(false)}
        />
      )}

      {removalDialog}
      {selectionDialog}
      {editing && (
        <CoverEditor
          key={editing.id}
          book={editing}
          globalStyle={globalCoverStyle}
          onClose={() => setEditing(null)}
          onSave={draft => onUpdateBookCover(editing.id, draft)}
        />
      )}

  </>;
};

type LibraryDetailsProps = Pick<LibraryViewProps, 'libraryStatus' | 'renderCommunity' | 'globalCoverStyle' | 'onOpenBook' | 'openingBookId' | 'onSetBookFinished' | 'onRepairBook' | 'onPrepareReadingCopy' | 'bottomInset' | 'showBookActions' | 'closeBookActions'> & {
  selectedBook: Book;
  available: boolean;
  showDiagnostics: boolean;
  setShowDiagnostics: React.Dispatch<React.SetStateAction<boolean>>;
  incomingStatus?: React.ReactNode;
  removalDialog?: React.ReactNode;
  onEdit(): void;
  onRemove(): void;
};
function renderLibraryDetails({
  selectedBook, libraryStatus, available, renderCommunity, globalCoverStyle, onOpenBook, openingBookId,
  onSetBookFinished, onRepairBook, onPrepareReadingCopy, bottomInset, showBookActions, closeBookActions,
  showDiagnostics, setShowDiagnostics, incomingStatus, removalDialog, onEdit, onRemove,
}: LibraryDetailsProps, styles: ReturnType<typeof createStyles>, colors: AppPalette, width: number, summaryStacked: boolean) {
  const status = libraryBookStatus(selectedBook);
  const canRead = libraryStatus === 'ready' && available;
  const genres = selectedBook.genres?.filter(Boolean) ?? [];

  return (
    <View style={styles.detailsPage}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.detailsPageContent} showsVerticalScrollIndicator={false}>
        {incomingStatus}
        <View style={[styles.detailsHero, summaryStacked && { flexDirection: 'column', alignItems: 'flex-start' }]}>
          <ExpandableCover book={selectedBook} style={selectedBook.coverStyle || globalCoverStyle}
            containerStyle={{ width: Math.min(168, width * 0.33), aspectRatio: 2 / 3 }} />
          <View style={{ flexShrink: 1, gap: 5, alignItems: 'flex-start' }}>
            <Text accessibilityRole="header" style={styles.detailsTitle}>{selectedBook.title}</Text>
            <Text style={styles.detailsAuthor}>{selectedBook.author}</Text>
            {renderCommunity?.(selectedBook)}
          </View>
        </View>

        {!canRead && <Text style={styles.emptyBody}>{libraryStatus === 'loading' ? 'Checking the saved reading files…'
          : libraryStatus === 'error' ? 'Your saved library could not be loaded. Restart Folio before making changes.'
          : 'Reading text unavailable. Use the matching original to recover your saved passage.'}</Text>}

        {!canRead && libraryStatus === 'ready' && onRepairBook && selectedBook.documentFingerprint && <>
          {!!selectedBook.fileLocation && <Pressable accessibilityRole="button" disabled={!!openingBookId}
            onPress={() => void onRepairBook(selectedBook)} style={styles.photoBtn}>
            <Text style={styles.photoText}>{openingBookId ? 'Repairing…' : 'Repair from saved file'}</Text>
          </Pressable>}
          <Pressable accessibilityRole="button" disabled={!!openingBookId} style={styles.photoBtn} onPress={async () => {
            try {
              const pick = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
              if (!pick.canceled && pick.assets[0]) await onRepairBook(selectedBook, pick.assets[0]);
            } catch { Alert.alert('Cannot open file picker', 'Try choosing your file again.'); }
          }}><Text style={styles.photoText}>Choose matching file</Text></Pressable>
        </>}
        {!canRead && libraryStatus === 'ready' && !selectedBook.documentFingerprint &&
          <Text style={styles.emptyBody}>This older book has no edition identifier. Import it separately from Library.</Text>}

        <View style={styles.detailsPageSection}>
          <View style={styles.detailsSectionHeader}>
            <Text style={styles.detailsProgressPercent}>{displayedBookProgress(selectedBook)}% <Text style={styles.detailsProgressCaption}>read</Text></Text>
            <Text style={styles.detailsProgressCaption}>Passage {selectedBook.currentPage.toLocaleString()} of {selectedBook.totalPages.toLocaleString()}</Text>
          </View>
          <ProgressBar percent={displayedBookProgress(selectedBook)} height={6} />
          <View style={{ alignItems: 'flex-start' }}>
            {onSetBookFinished && <Pressable accessibilityRole="button" accessibilityLabel={isBookFinished(selectedBook) ? 'Mark book as reading' : 'Mark book as finished'} style={[styles.smallAction, { flexDirection: 'row', gap: 7 }]} onPress={() => void onSetBookFinished(selectedBook.id, !isBookFinished(selectedBook))}><Icon name="check_circle" size={16} color={colors.primary} /><Text style={{ ...type.labelMd, color: colors.primary }}>{isBookFinished(selectedBook) ? 'Mark as reading' : 'Mark as finished'}</Text></Pressable>}
            {onPrepareReadingCopy && selectedBook.contentVersion !== 2 && <Pressable accessibilityRole="button" accessibilityLabel="Prepare updated reading copy" disabled={!selectedBook.fileLocation} accessibilityState={{ disabled: !selectedBook.fileLocation }} onPress={() => void onPrepareReadingCopy(selectedBook)} style={styles.smallAction}><Text style={{ ...type.labelSm, color: colors.primary }}>Prepare updated reading copy</Text></Pressable>}
          </View>
        </View>

        <View>
          <Text accessibilityRole="header" style={styles.detailsSectionTitle}>About this book</Text>
          <View style={styles.detailsInfoList}>
            <View style={styles.detailsInfoRow}>
              <Text style={styles.detailsLabel}>Author</Text>
              <Text style={styles.detailsValue}>{selectedBook.author}</Text>
            </View>
            <View style={styles.detailsInfoRow}>
              <Text style={styles.detailsLabel}>Length</Text>
              <Text style={styles.detailsValue}>{selectedBook.totalPages.toLocaleString()} {selectedBook.totalPages === 1 ? 'passage' : 'passages'}</Text>
            </View>
            <View style={styles.detailsInfoRow}>
              <Text style={styles.detailsLabel}>Status</Text><Text style={styles.detailsValue}>{status}</Text>
            </View>
            <Pressable onPress={() => setShowDiagnostics(value => !value)} accessibilityRole="button" accessibilityLabel="Technical book details" accessibilityState={{ expanded: showDiagnostics }} style={styles.smallAction}>
              <Text style={styles.reset}>{showDiagnostics ? 'Hide technical details' : 'Technical details'}</Text>
            </Pressable>
            {showDiagnostics && <View>
              <View style={styles.detailsInfoRow}>
                <Text style={styles.detailsLabel}>Genres</Text>
                <Text style={styles.detailsValue}>{genres.length ? genres.join(', ') : 'Not provided'}</Text>
              </View>
              <View style={styles.detailsInfoRow}>
                <Text style={styles.detailsLabel}>Current chapter</Text>
                <Text style={styles.detailsValue} numberOfLines={2}>{selectedBook.currentChapter || 'Not started'}</Text>
              </View>
              <View style={styles.detailsInfoRow}>
                <Text style={styles.detailsLabel}>Time remaining</Text>
                <Text style={styles.detailsValue}>{selectedBook.minutesLeft} min</Text>
              </View>
              <View style={styles.detailsInfoRow}>
                <Text style={styles.detailsLabel}>Date added</Text>
                <Text style={styles.detailsValue}>{formatAddedDate(selectedBook.addedAt, selectedBook.id)}</Text>
              </View>
              <View style={styles.detailsInfoRow}>
                <Text style={styles.detailsLabel}>Last read</Text>
                <Text style={styles.detailsValue}>{formatLastRead(selectedBook.lastOpened)}</Text>
              </View>
              <View style={styles.detailsInfoRow}>
                <Text style={styles.detailsLabel}>Document language</Text>
                <Text style={styles.detailsValue}>{selectedBook.documentLanguage || 'Not provided'}</Text>
              </View>
              <View style={styles.detailsInfoRow}>
                <Text style={styles.detailsLabel}>File format</Text>
                <Text style={styles.detailsValue}>{selectedBook.fileFormat || 'Unknown'}</Text>
              </View>
              <View style={styles.detailsInfoRow}>
                <Text style={styles.detailsLabel}>File size</Text>
                <Text style={styles.detailsValue}>{formatFileSize(selectedBook.fileSizeBytes)}</Text>
              </View>

              <View style={styles.detailsInfoRow}>
                <Text style={styles.detailsLabel}>EPUB identifier</Text>
                <Text selectable style={styles.detailsValue}>{selectedBook.documentIdentifier || 'Not provided'}</Text>
              </View>
              <View style={styles.detailsInfoRow}>
                <Text style={styles.detailsLabel}>Folio file ID</Text>
                <Text selectable style={styles.detailsValue}>{selectedBook.id}</Text>
              </View>
              <View style={[styles.detailsInfoRow, styles.detailsInfoRowLast]}>
                <Text style={styles.detailsLabel}>Document file location</Text>
                <Text selectable numberOfLines={4} style={styles.detailsValue}>
                  {selectedBook.fileLocation || 'Unavailable'}
                </Text>
              </View>
            </View>}
          </View>
        </View>

        {!!selectedBook.annotation?.trim() && <View style={{ gap: 8 }}>
          <Text accessibilityRole="header" style={styles.detailsSectionTitle}>Description</Text>
          <BookDescription value={selectedBook.annotation} textStyle={styles.detailsAnnotation} />
        </View>}
      </ScrollView>
      <View style={[styles.detailsFooter, { paddingBottom: Math.max(10, bottomInset) }]}>
        <Pressable
          onPress={() => {
            if (!canRead || openingBookId === selectedBook.id) return;
            const bookId = selectedBook.id;
            onOpenBook(bookId);
          }}
          accessibilityRole="button"
          accessibilityLabel={canRead ? `Read ${selectedBook.title}` : 'Reading text unavailable'}
          disabled={!canRead || openingBookId === selectedBook.id}
          accessibilityState={{ disabled: !canRead || openingBookId === selectedBook.id, ...(openingBookId === selectedBook.id ? { busy: true } : {}) }}
          style={[styles.detailsReadButton, !canRead && { opacity: 0.55 }]}
        >
          <Icon name="menu_book" size={19} color={colors.onPrimaryContainer} />
          <Text style={styles.detailsReadButtonText}>
            {openingBookId === selectedBook.id ? 'Opening…' : !canRead ? (libraryStatus === 'loading' ? 'Checking saved text…' : 'Text unavailable on this device')
              : isBookFinished(selectedBook) ? 'Open book'
              : hasReadingHistory(selectedBook)
              ? 'Continue reading'
              : 'Start reading'}
          </Text>
        </Pressable>
      </View>
      {showBookActions && <ModalShell align="bottom" onClose={() => closeBookActions?.()} cardStyle={{ padding: 16 }}>
        <Pressable
          onPress={() => {
            closeBookActions?.();
            onEdit();
          }}
          disabled={libraryStatus !== 'ready'}
          accessibilityRole="button"
          accessibilityLabel={`Edit book ${selectedBook.title}`}
          accessibilityState={{ disabled: libraryStatus !== 'ready' }}
          style={styles.detailsCustomizeButton}
        >
          <Icon name="edit" size={14} color={colors.primary} />
          <Text style={styles.detailsCustomizeText}>Edit book</Text>
        </Pressable>
        <Pressable onPress={() => { closeBookActions?.(); if (libraryStatus === 'ready') onRemove(); }} disabled={libraryStatus !== 'ready'} accessibilityRole="button" accessibilityLabel={`Manage removal of ${selectedBook.title}`} style={styles.removeBtn}>
          <Text style={styles.removeText}>Remove book from Library</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={closeBookActions} style={styles.smallAction}>
          <Text style={styles.detailsLabel}>Cancel</Text>
        </Pressable>
      </ModalShell>}
      {removalDialog}
    </View>
  );
}

export function LibraryBookDetails({ onBack, onUpdateBookCover, onRemoveBook, ...props }: Omit<LibraryDetailsProps,
  'showBookActions' | 'closeBookActions' | 'showDiagnostics' | 'setShowDiagnostics' | 'removalDialog' | 'onEdit' | 'onRemove'> &
  Pick<LibraryViewProps, 'onUpdateBookCover' | 'onRemoveBook'> & { onBack(): void }) {
  const colors = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width, fontScale } = useWindowDimensions();
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [showBookActions, setBookActions] = useState(false);
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const book = props.selectedBook;
  return <View style={styles.detailsPage}>
    <View style={styles.detailsNavigation}>
      <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Back" style={styles.smallAction}>
        <Icon name="arrow_back" size={24} color={colors.onSurface} />
      </Pressable>
      <Pressable onPress={() => setBookActions(true)} accessibilityRole="button" accessibilityLabel="Book actions" style={styles.smallAction}>
        <Icon name="more_horiz" size={24} color={colors.onSurface} />
      </Pressable>
    </View>
    {renderLibraryDetails({
      ...props, showDiagnostics, setShowDiagnostics, showBookActions, closeBookActions: () => setBookActions(false),
      onEdit: () => setEditing(true), onRemove: () => setRemoving(true),
      removalDialog: removing ? <BookRemovalDialog title={book.title} onClose={() => setRemoving(false)} onRemove={async () => {
        const result = await onRemoveBook(book.id);
        if (result.removed) onBack();
        return result;
      }} /> : null,
    }, styles, colors, width, width < 350 || fontScale > 1.25)}
    {editing && <CoverEditor book={book} globalStyle={props.globalCoverStyle}
      onClose={() => setEditing(false)} onSave={draft => onUpdateBookCover(book.id, draft)} />}
  </View>;
}

// ---------------------------------------------------------------------------
// Cover editor
// ---------------------------------------------------------------------------
export const CoverEditor: React.FC<{
  book: Book;
  globalStyle: 'image' | 'typographic';
  onClose: () => void;
  onSave: (draft: BookCoverDraft) => Promise<CoverSaveResult>;
}> = ({ book, globalStyle, onClose, onSave }) => {
  const colors = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [title, setTitle] = useState(book.title);
  const [author, setAuthor] = useState(book.author || '');
  const [followDefault, setFollowDefault] = useState(!book.coverStyle);
  const [style, setStyle] = useState<'image' | 'typographic'>(book.coverStyle || globalStyle);
  const [url, setUrl] = useState(book.coverUrl?.startsWith('http') ? book.coverUrl : '');
  const [embedded, setEmbedded] = useState<Awaited<ReturnType<typeof previewEpubCover>>>(null);
  const [readingCover, setReadingCover] = useState(false);
  const [pickedUri, setPickedUri] = useState<string | undefined>(undefined);
  const [tint, setTint] = useState<ClothTint>(() => normalizeCoverTint(book.coverTint));
  const savePending = useRef(false);
  const photoPending = useRef(false);
  const [saving, setSaving] = useState(false);
  const [choosingPhoto, setChoosingPhoto] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const busy = saving || choosingPhoto || readingCover;
  const working = () => savePending.current || photoPending.current;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const close = () => { if (!working()) onClose(); };
  // URL text is separate from the picked image draft; nothing is copied until Apply.
  const previewUri = embedded?.uri ?? pickedUri ?? (/^https?:\/\//i.test(url.trim()) ? url.trim() : book.coverUrl);
  const apply = async () => {
    if (!mounted.current || working()) return;
    setSaveError(null);
    let draft: BookCoverDraft;
    try {
      const image: BookCoverDraft['image'] = style !== 'image' ? { kind: 'keep' }
        : embedded ? { kind: 'embedded', art: { bytes: embedded.bytes, ext: embedded.ext } }
        : pickedUri ? { kind: 'photo', uri: pickedUri }
        : url.trim() ? { kind: 'url', url: coverImageUrl(url) } : { kind: 'keep' };
      draft = { style, tint, image, ...(followDefault ? { followDefault: true } : {}), metadata: bookMetadata(title, author) };
    } catch (error) { setSaveError(error instanceof Error ? error.message : 'Enter a valid image URL.'); return; }
    savePending.current = true; setSaving(true);
    try {
      const result = await onSave(draft);
      if (!mounted.current) return;
      if (result.saved) onClose();
      else setSaveError(result.message);
    } catch { if (mounted.current) setSaveError('The book changes could not be confirmed. Your draft is still here; check the book in Library before retrying.'); }
    finally { savePending.current = false; if (mounted.current) setSaving(false); }
  };

  const chooseEmbedded = async () => {
    if (!mounted.current || working() || !book.fileLocation) return;
    photoPending.current = true; setReadingCover(true); setSaveError(null);
    try {
      const art = await previewEpubCover(book.fileLocation);
      if (!mounted.current) return;
      if (!art) { setSaveError('No supported cover image was found in this EPUB. Your current cover is unchanged.'); return; }
      setEmbedded(art); setPickedUri(undefined); setUrl(''); setStyle('image'); setFollowDefault(false);
    } catch {
      if (mounted.current) setSaveError('Could not read the cover. Check that the original EPUB is saved on this device.');
    } finally {
      photoPending.current = false;
      if (mounted.current) setReadingCover(false);
    }
  };

  const choosePhoto = async () => {
    if (!mounted.current || working()) return;
    photoPending.current = true; setChoosingPhoto(true); setSaveError(null);
    try {
      // Android's system picker grants access to the selected photo without broad gallery access.
      if (Platform.OS === 'ios') {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!mounted.current) return;
        if (!perm.granted) { setSaveError('Photo access was not granted. You can paste an image URL instead.'); return; }
      }
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [2, 3], quality: 0.8 });
      if (!mounted.current || res.canceled) return;
      const uri = res.assets?.[0]?.uri;
      if (!uri || !/^(?:file|content):\/\//i.test(uri)) { setSaveError('This photo could not be opened. Choose another image.'); return; }
      setEmbedded(null); setPickedUri(uri); setUrl(''); setStyle('image'); setFollowDefault(false);
    } catch { if (mounted.current) setSaveError('The photo picker could not be opened. Your current draft has been kept. Try again.'); }
    finally { photoPending.current = false; if (mounted.current) setChoosingPhoto(false); }
  };

  return (
    <ModalShell onClose={close} maxWidth={440} cardStyle={{ maxHeight: '88%' }}>
      <View style={styles.editHead}>
        <Text accessibilityRole="header" style={styles.editTitle}>Edit book</Text>
        <Pressable onPress={close} disabled={busy} accessibilityRole="button" accessibilityLabel="Close book editor" accessibilityState={{ disabled: busy }} style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="close" size={20} color={colors.muted} />
        </Pressable>
      </View>

        <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ padding: 16, gap: 14 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <View style={styles.editPreview}>
            <BookCover
              book={{ ...book, title: title.trim() || 'Book title', author: author.trim(), coverAlt: `Cover of ${title.trim() || 'this book'}` }}
              style={style}
              uriOverride={previewUri}
              tint={tint}
              size="compact"
              containerStyle={{ width: 80, aspectRatio: 2 / 3 }}
            />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.editPreviewTitle} numberOfLines={3}>{title.trim() || 'Book title'}</Text>
              <Text style={{ ...type.bodySm, color: colors.muted }} numberOfLines={2}>{author.trim() || 'Author not provided'}</Text>
              <Text style={{ ...type.bodySm, color: colors.muted }}>Library details and cover</Text>
            </View>
          </View>
          <View style={{ gap: 6 }}>
            <Text style={styles.editLabel}>Title</Text>
            <TextInput value={title} editable={!busy} accessibilityLabel="Book title" placeholder="Book title" placeholderTextColor={colors.muted}
              onChangeText={value => { if (!working()) { setTitle(value); setSaveError(null); } }}
              autoCapitalize="none" autoCorrect={false} spellCheck={false} style={styles.metadataInput} />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={styles.editLabel}>Author</Text>
            <TextInput value={author} editable={!busy} accessibilityLabel="Book author" placeholder="Author (optional)" placeholderTextColor={colors.muted}
              onChangeText={value => { if (!working()) { setAuthor(value); setSaveError(null); } }}
              autoCapitalize="none" autoCorrect={false} spellCheck={false} style={styles.metadataInput} />
          </View>

          <Text style={styles.editLabel}>Cover</Text>
          <Pressable accessibilityRole="checkbox" accessibilityLabel="Follow library cover setting"
            accessibilityState={{ checked: followDefault, disabled: busy }} disabled={busy}
            onPress={() => { if (!working()) { setFollowDefault(!followDefault); if (!followDefault) setStyle(globalStyle); } }}
            style={[styles.photoBtn, { minHeight: 48 }]}>
            <Icon name={followDefault ? 'check_box' : 'check_box_outline_blank'} size={19} color={colors.primary} />
            <Text style={styles.photoText}>Follow library setting</Text>
          </Pressable>
          <View style={styles.coverToggle}>
            {(['image', 'typographic'] as const).map((s) => (
              <Pressable
                key={s}
                onPress={() => { if (!working()) { setFollowDefault(false); setStyle(s); setSaveError(null); } }}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={`${s === 'image' ? 'Illustrated' : 'Typographic'} cover`}
                accessibilityState={{ selected: style === s, disabled: busy }}
                style={[styles.toggleBtn, { flex: 1, minHeight: 48, flexDirection: 'row', gap: 6 }, style === s && { backgroundColor: colors.surface }]}
              >
                <Icon name={s === 'image' ? 'image' : 'title'} size={16} color={style === s ? colors.primary : colors.muted} />
                <Text style={[styles.sortText, { flexShrink: 1 }, style === s && styles.sortActive]}>
                  {s === 'image' ? 'Illustrated' : 'Typographic'}
                </Text>
              </Pressable>
            ))}
          </View>

          {book.fileLocation && (!book.fileFormat || book.fileFormat === 'EPUB') && (
            <Pressable onPress={chooseEmbedded} disabled={busy} accessibilityRole="button" accessibilityLabel="Use EPUB cover"
              accessibilityState={{ disabled: busy, busy: readingCover, selected: !!embedded && style === 'image' }} style={styles.photoBtn}>
              <Icon name="image" size={18} color={colors.primary} />
              <Text style={styles.photoText}>{readingCover ? 'Reading cover…' : 'Use EPUB cover'}</Text>
            </Pressable>
          )}
          {style === 'image' ? (
            <View style={{ gap: 8 }}>
              <TextInput
                value={url}
                editable={!busy}
                accessibilityLabel="Cover image URL"
                onChangeText={(t) => {
                  if (working()) return;
                  setSaveError(null);
                  setFollowDefault(false); setEmbedded(null); setUrl(t);
                  setPickedUri(undefined);
                }}
                placeholder="Paste an image URL (https://…)"
                placeholderTextColor={colors.muted}
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.urlInput}
              />
              <Text style={{ ...type.bodySm, color: colors.muted }}>{embedded ? 'EPUB cover selected. Save changes to use it offline.' : pickedUri ? 'The selected photo will be saved when you save changes.' : 'Leave blank to keep the current image. Remote image availability depends on its host.'}</Text>
              <Pressable onPress={choosePhoto} disabled={busy} accessibilityRole="button" accessibilityLabel="Choose cover from photos" accessibilityState={{ disabled: busy, busy: choosingPhoto }} style={styles.photoBtn}>
                <Icon name="upload" size={18} color={colors.primary} />
                <Text style={styles.photoText}>{choosingPhoto ? 'Choosing…' : 'Choose from photos'}</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.tintRow}>
              {(Object.keys(CLOTH) as ClothTint[]).map((t) => (
                <Pressable
                  key={t}
                  onPress={() => { if (!working()) { setTint(t); setSaveError(null); } }}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`${t} cover color`}
                  accessibilityState={{ selected: tint === t, disabled: busy }}
                  style={[
                    styles.tint,
                    { backgroundColor: CLOTH[t].bg },
                    tint === t && { borderColor: colors.primary, borderWidth: 2 },
                  ]}
                />
              ))}
            </View>
          )}

        </ScrollView>
        <View style={styles.editFooter}>
          {saveError && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ ...type.bodySm, color: colors.onSurface }}>{saveError}</Text>}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable onPress={close} disabled={busy} accessibilityRole="button" accessibilityLabel="Cancel book changes" accessibilityState={{ disabled: busy }} style={[styles.photoBtn, { flex: 1 }]}>
              <Text style={styles.photoText}>Cancel</Text>
            </Pressable>
            <Pressable onPress={apply} disabled={busy} accessibilityRole="button" accessibilityLabel="Save book changes" accessibilityState={{ disabled: busy, busy: saving }} style={[styles.saveBtn, { flex: 2 }]}>
              <Text style={styles.saveText}>{saving ? 'Saving…' : 'Save changes'}</Text>
            </Pressable>
          </View>
        </View>
    </ModalShell>
  );
};

const createStyles = (colors: AppPalette) => StyleSheet.create({
  collectionContent: { width: '100%', maxWidth: 768, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 8 },
  collectionHeader: { gap: 12, marginBottom: 14 },
  collectionRow: { flexDirection: 'row', gap: 16, marginBottom: 26 },
  collectionListRow: { marginBottom: 12 },
  scroll: { paddingTop: 4, gap: 12 },
  statusCard: { padding: 16, borderRadius: 12, backgroundColor: colors.surfaceContainer },
  statusText: { ...type.bodyMd, color: colors.onSurface },
  searchDock: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 8 },
  selectionDock: { paddingHorizontal: 12, paddingBottom: 8, backgroundColor: colors.surfaceLow },
  selectionBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  selectionCount: { ...type.labelMd, color: colors.onSurface, flexGrow: 1 },
  selectionAction: { minHeight: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  selectionActionText: { ...type.labelSm, color: colors.primary },
  selectionRemoveText: { ...type.labelSm, color: colors.danger },
  selectionHint: { ...type.bodySm, color: colors.muted, paddingHorizontal: 8, paddingBottom: 4 },
  selectionMark: { position: 'absolute', top: 8, left: 8, width: 28, height: 28, borderRadius: 7, borderWidth: 2, borderColor: colors.onSurfaceVariant, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  selectionMarkChecked: { borderColor: colors.primary, backgroundColor: colors.primaryContainer },
  librarySearch: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceContainer, borderRadius: 12, paddingLeft: 12 },
  librarySearchInput: { ...type.bodyMd, flex: 1, color: colors.onSurface, minHeight: 48, paddingVertical: 8 },
  smallAction: { minWidth: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  resultCount: { ...type.bodySm, color: colors.muted },
  editBookAction: { position: 'absolute', right: 6, top: 6, minWidth: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  readingToday: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  readingTodayStacked: { flexGrow: 0, flexShrink: 0, flexBasis: 'auto' },
  readingStats: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 10, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.borderSoft },
  readingStatsStacked: { alignSelf: 'stretch', justifyContent: 'space-around', paddingLeft: 0, paddingTop: 10, borderLeftWidth: 0, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderSoft },
  readingStat: { minWidth: 44, alignItems: 'center', gap: 2 },
  statTotal: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  statValue: { fontFamily: F.sansSemi, fontSize: 16, lineHeight: 21, color: colors.onSurface },
  statLabel: { ...type.bodySm, fontSize: 11, lineHeight: 16, color: colors.muted },
  bookmarkTarget: { minHeight: 48, justifyContent: 'center', marginRight: 4 },
  bookmarkFace: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  bookmarkText: { ...type.labelMd, fontSize: 12, lineHeight: 18, color: colors.primary },
  bookmarkCountText: { ...type.labelSm, color: colors.primary },
  filterTarget: { minHeight: 48, justifyContent: 'center' },
  filterFace: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 20 },
  filterText: { ...type.labelMd, fontSize: 12, lineHeight: 18 },
  goalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 16,
    backgroundColor: colors.surfaceLow,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSoft,
  },
  goalCardStacked: { flexDirection: 'column', alignItems: 'stretch' },
  readingTimeIcon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: colors.primaryFixed,
  },
  goalTitle: { ...type.headlineSm, fontSize: 17, lineHeight: 22, color: colors.onSurface },
  goalSub: { ...type.bodySm, fontSize: 12, lineHeight: 18, color: colors.muted, marginTop: 2 },
  sectionLabel: { ...type.labelSm, color: colors.muted, marginBottom: 8, letterSpacing: 1 },
  featured: {
    flexDirection: 'row',
    gap: 14,
    padding: 14,
    borderRadius: 16,
    backgroundColor: colors.surfaceLow,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSoft,
  },
  featTitle: { ...type.headlineSm, fontSize: 18, lineHeight: 22, color: colors.onSurface },
  featAuthor: { ...type.bodySm, color: colors.muted, marginTop: 2 },
  featMeta: { ...type.bodySm, color: colors.muted, marginTop: 6 },
  featFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  featPct: { ...type.labelSm, color: colors.primary },
  continueBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primaryContainer,
    paddingLeft: 12,
    paddingRight: 6,
    paddingVertical: 6,
    borderRadius: 8,
  },
  continueText: { ...type.labelMd, color: '#fff' },

  emptyCard: {
    alignItems: 'center',
    gap: 6,
    padding: 28,
    borderRadius: 16,
    backgroundColor: colors.surfaceLow,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSoft,
  },
  emptyTitle: { ...type.headlineSm, fontSize: 20, color: colors.onSurface },
  emptyBody: { ...type.bodyMd, color: colors.muted, textAlign: 'center' },

  browseBtn: {
    flex: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: colors.primaryContainer,
  },
  browseTitle: { ...type.labelMd, fontSize: 13, color: '#fff' },
  browseSub: { ...type.bodySm, color: 'rgba(255,255,255,0.8)', marginTop: 1, fontSize: 11 },
  bookSourceActions: { flexDirection: 'row', gap: 10, alignItems: 'stretch' },
  importBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(137,52,20,0.4)',
    backgroundColor: colors.primaryFixed,
  },
  importText: { ...type.labelMd, color: colors.primary, flexShrink: 1, textAlign: 'center' },
  recoveryRemoveTarget: { position: 'absolute', top: 0, right: 0, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  reimportBadge: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
  },
  reimportBadgeText: { ...type.labelSm },
  detailsNavigation: { minHeight: 64, paddingHorizontal: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft },
  detailsPage: { flex: 1, backgroundColor: colors.surface },
  detailsPageContent: { width: '100%', maxWidth: 768, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 8, paddingBottom: 20, gap: 20 },
  detailsHero: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingVertical: 8 },
  detailsTitle: { ...type.headlineSm, fontSize: 30, lineHeight: 36, color: colors.onSurface },
  detailsAuthor: { ...type.bodyMd, color: colors.muted },
  detailsFooter: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.borderSoft, paddingTop: 10, paddingHorizontal: 20, width: '100%', maxWidth: 768, alignSelf: 'center' },
  detailsPageSection: {
    gap: 14,
    padding: 16,
    borderRadius: 16,
    backgroundColor: colors.surfaceLow,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSoft,
  },
  detailsSectionHeader: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, alignItems: 'center', justifyContent: 'space-between' },
  detailsSectionTitle: { ...type.headlineSm, color: colors.onSurface },
  detailsProgressPercent: { ...type.headlineSm, fontSize: 32, lineHeight: 40, color: colors.onSurface },
  detailsProgressCaption: { ...type.bodySm, color: colors.muted },
  detailsInfoList: { gap: 0 },
  detailsInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 16,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSoft,
  },
  detailsInfoRowLast: { borderBottomWidth: 0 },
  detailsLabel: { ...type.bodySm, color: colors.muted },
  detailsValue: { ...type.labelMd, color: colors.onSurface, flexShrink: 1, textAlign: 'right' },
  detailsAnnotation: { ...type.bodyMd, color: colors.onSurfaceVariant, lineHeight: 23 },
  detailsCustomizeButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  detailsCustomizeText: { ...type.labelSm, color: colors.primary },
  detailsReadButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: colors.primaryContainer,
  },
  detailsReadButtonText: { ...type.labelLg, color: colors.onPrimaryContainer },

  chipRow: { gap: 6, paddingRight: 6 },
  toolRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  viewToggle: { flexDirection: 'row', alignItems: 'center', marginLeft: 4, marginRight: 3 },
  viewToggleTrack: { position: 'absolute', top: 6, bottom: 6, left: -3, right: -3, borderRadius: 8, backgroundColor: colors.surfaceContainer },
  viewToggleButton: { width: 36, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  viewToggleFace: { width: 32, height: 32, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  sortGroup: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 2, flexShrink: 1 },
  sortTarget: { minHeight: 48, minWidth: 48, paddingHorizontal: 4, justifyContent: 'center', alignItems: 'center' },
  sortText: { fontFamily: F.sans, fontSize: 13, lineHeight: 18, color: colors.muted },
  sortActive: { color: colors.primary, fontFamily: F.sansSemi },
  coverToggle: { flexDirection: 'row', backgroundColor: colors.surfaceContainer, padding: 3, borderRadius: 10, gap: 2 },
  toggleBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, rowGap: 26 },
  coverActions: { position: 'absolute', top: 0, left: 0, right: 0, aspectRatio: 2 / 3, zIndex: 1 },
  shelfEditTarget: { position: 'absolute', right: 4, bottom: 4, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  shelfEditFace: { width: 28, height: 28, borderRadius: 8, backgroundColor: colors.surfaceContainer, alignItems: 'center', justifyContent: 'center' },
  shelfTitle: { ...shelfStyles.title, color: colors.onSurface },
  shelfAuthor: { ...shelfStyles.author, color: colors.muted },
  list: { gap: 12 },
  libraryListCard: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 14,
    backgroundColor: colors.surfaceLow,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSoft,
  },
  libraryListCover: {
    width: 64,
    aspectRatio: 2 / 3,
    flexShrink: 0,
    overflow: 'hidden',
  },
  libraryListCoverInner: {
    width: '100%',
    height: '100%',
    flexShrink: 0,
  },
  libraryListCopy: { flex: 1, minWidth: 0 },
  listBookProgress: { ...type.bodySm, color: colors.muted, marginTop: 5 },
  listRecoveryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 999,
    marginTop: 7,
  },
  cardTitle: { ...type.headlineSm, fontSize: 16, lineHeight: 20, color: colors.onSurface, marginTop: 8 },
  cardAuthor: { ...type.bodySm, color: colors.muted, marginTop: 2 },
  noResults: { alignItems: 'center', gap: 8, paddingVertical: 32 },
  reset: { ...type.labelMd, color: colors.primary },

  editHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    backgroundColor: colors.surfaceLow,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderMid,
  },
  editTitle: { ...type.headlineSm, fontSize: 19, color: colors.onSurface, flex: 1, flexShrink: 1 },
  editPreview: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  editPreviewTitle: { ...type.headlineSm, color: colors.onSurface },
  editLabel: { ...type.labelMd, color: colors.onSurface },
  metadataInput: { ...type.bodyMd, color: colors.onSurface, backgroundColor: colors.surfaceContainer, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, minHeight: 48 },
  editFooter: { padding: 16, gap: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  urlInput: {
    backgroundColor: colors.surfaceContainer,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: F.sans,
    fontSize: 13,
    color: colors.onSurface,
  },
  photoBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: colors.surfaceContainer,
  },
  photoText: { ...type.labelMd, color: colors.primary },
  tintRow: { flexDirection: 'row', justifyContent: 'center', gap: 14 },
  tint: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: colors.border },
  saveBtn: { minHeight: 48, justifyContent: 'center', backgroundColor: colors.primaryContainer, paddingVertical: 12, borderRadius: 12, alignItems: 'center' },
  saveText: { ...type.labelLg, color: '#fff' },
  removeBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: colors.surfaceContainer,
  },
  removeText: { ...type.labelMd, color: colors.danger },
  removeConfirm: { padding: 20, gap: 14, alignItems: 'center' },
  removeConfirmText: { ...type.bodyMd, color: colors.onSurfaceVariant, textAlign: 'center' },
  removeConfirmActions: { flexDirection: 'row', alignSelf: 'stretch', gap: 10, marginTop: 4 },
  cancelRemoveBtn: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: colors.surfaceContainer,
  },
  cancelRemoveText: { ...type.labelLg, color: colors.onSurface },
  confirmRemoveBtn: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: colors.danger,
  },
  confirmRemoveText: { ...type.labelLg, color: '#fff' },
});
