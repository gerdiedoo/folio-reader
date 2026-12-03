import { isBookFinished } from '../lib/bookStatus';
import * as Clipboard from 'expo-clipboard';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  Linking,
  FlatList,
  GestureResponderEvent,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  LayoutChangeEvent,
  FlatListProps,
} from 'react-native';
import { sourceTextLines, sourceLineAt, sourceLineForWord, type SourceLine } from '../lib/textLines';
import { readingChapters, readingChapterIndex, chapterTitleForQuote, chapterBannerLabel } from '../lib/bookChapters';
import { StructuredBlock } from './StructuredBlock';
import { sliceRuns } from '../lib/richText';
import { paginateContent, displayPageForPosition } from '../lib/readerPagination';
import { savedReadingPosition, scrollPositionAtOffset } from '../lib/readingPosition';
import { sourceAnchorForQuote, resolveSourceAnchor } from '../lib/sourceAnchors';
import { readerTextMetrics, type ReaderSettingsChange } from '../lib/readerPreferences';
import { HIGHLIGHT_COLORS, highlightTextStyle } from '../lib/highlights';
import { findBookmarkPage } from '../lib/bookmarks';
import { BookmarkSheet } from './BookmarkSheet';
import { BookSearchSheet } from './BookSearchSheet';
import { useAppTheme, type AppPalette } from '../AppTheme';
import { BOOK_PAGES } from '../data/initialData';
import { colors as defaultColors, F, readerFontFamily, readerPaper, type } from '../theme';
import {
  Book,
  InlineRun,
  SourceAnchor,
  BookContentPage,
  Bookmark,
  HighlightEntry,
  PaperTheme,
  ReadingFlowMode,
  ReadingSettings,
  ReadingPosition,
} from '../types';
import { PassageSheet } from './PassageSheet';
import { ChapterSheet, ScrubBar } from './ReaderNavigator';
import { SingleLineReader } from './SingleLineReader';
import { Icon } from './ui/Icon';
import { ProgressBar } from './ui/ProgressBar';

export interface JumpTarget {
  bookId: string;
  page: number;
  nonce: number;
  wordOffset?: number;
}

interface ReaderViewProps {
  currentBook?: Book;
  customPages?: BookContentPage[];
  onSetBookFinished?: (id: string, finished: boolean) => Promise<boolean>;
  onUpdateReadingPosition: (bookId: string, page: BookContentPage, totalPages: number, position: ReadingPosition) => void;
  settings: ReadingSettings;
  onUpdateSettings: (change: ReaderSettingsChange) => Promise<boolean>;
  settingsStatus?: 'loading' | 'ready' | 'error';
  settingsNotice?: string | null;
  onOpenSettingsSheet: () => void;
  onOpenDictionary: (word: string, context?: string, source?: { page: number; chapter: string; anchor?: SourceAnchor }) => void;
  highlights: HighlightEntry[];
  onAddHighlight: (hl: Omit<HighlightEntry, 'id' | 'dateAdded'>) => Promise<boolean>;
  onDeleteHighlight: (id: string) => Promise<boolean>;
  onAddReflectionNote: (highlightId: string, note: string) => Promise<boolean>;
  bookmarks: Bookmark[];
  bookmarkStatus: 'loading' | 'ready' | 'error';
  bookmarkSaving: boolean;
  onRetryBookmarks: () => void;
  onRemoveBookmark: (id: string) => void;
  onToggleBookmark: (bookId: string, page: BookContentPage) => void;
  isNavVisible: boolean;
  isImmersiveMode: boolean;
  onToggleNavVisibility: () => void;
  setNavVisibility: (visible: boolean) => void;
  showToast: (msg: string) => void;
  jumpTarget?: JumpTarget | null;
  onJumpHandled?: (nonce: number) => void;
  /** Space to leave at the bottom (floating tab bar). */
  bottomSpace: number;
  playbackBlocked: boolean;
}

const MARGINS = { narrow: 14, regular: 20, wide: 30 } as const;
const NO_HIGHLIGHTS: HighlightEntry[] = [];

const fmt = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

// ---------------------------------------------------------------------------
// Paragraph rendering with inline highlights
// ---------------------------------------------------------------------------
interface Seg {
  start: number;
  end: number;
  hl?: HighlightEntry;
}



function buildSegments(full: string, hls: HighlightEntry[]): Seg[] {
  const ranges: Seg[] = [];
  const seen = new Set<string>();
  for (const h of hls) {
    if (!h.text || seen.has(h.id)) continue;
    seen.add(h.id);
    const idx = full.indexOf(h.text);
    if (idx >= 0) ranges.push({ start: idx, end: idx + h.text.length, hl: h });
  }
  ranges.sort((a, b) => a.start - b.start);

  const result: Seg[] = [];
  let cursor = 0;
  for (const r of ranges) {
    if (r.start < cursor) continue; // overlapping highlight
    result.push(r);
    cursor = r.end;
  }
  return result.sort((a, b) => a.start - b.start);
}

interface ParagraphProps {
  full: string;
  hls: HighlightEntry[];
  runs?: InlineRun[];
  onLink?: (href: string) => void;
  heading?: boolean;
  onLines?: (lines: SourceLine[]) => void;
  dropCap?: boolean;
  indent?: boolean;
  textStyle: object;
  dropStyle: object;
  onTap: (e: GestureResponderEvent) => void;
  onOpen: (full: string, existing?: HighlightEntry | null, initial?: string) => void;
}

const Paragraph = React.memo<ParagraphProps>(
  ({ full, hls, runs, onLink, heading, onLines, dropCap, indent, textStyle, dropStyle, onTap, onOpen }) => {
    const segs = useMemo(() => buildSegments(full, hls), [full, hls]);

    const links = [...new Map((runs ?? []).filter(run => run.href).map(run => [run.href!, run])).values()];
    const pieces: React.ReactNode[] = [];
    let cursor = 0;

    const pushPlain = (from: number, to: number, key: string) => {
      if (to <= from) return;
      pieces.push(...splitDrop(full.slice(from, to), from, key, undefined));
    };

    // Drop cap = first character rendered large; works across plain & highlighted text
    const splitDrop = (
      s: string,
      absStart: number,
      key: string,
      markStyle: object | undefined,
      onPress?: () => void
    ): React.ReactNode[] => {
      if (runs) return sliceRuns(runs, absStart, absStart + s.length).map((run, index) => <Text key={`${key}-${index}`}
        accessibilityRole={run.href ? 'link' : undefined}
        style={[{ fontWeight: run.strong ? '700' : undefined, fontStyle: run.emphasis ? 'italic' : undefined,
          fontFamily: run.code ? 'monospace' : undefined, textDecorationLine: run.strike ? 'line-through' : run.href || run.underline ? 'underline' : undefined,
          fontSize: run.superscript || run.subscript ? 13 : undefined }, markStyle]}
        onPress={onPress || run.href ? (event) => { event?.stopPropagation?.(); if (onPress) onPress(); else if (run.href) onLink?.(run.href); } : undefined}>{run.text}</Text>);
      if (dropCap && absStart === 0 && s.length > 0) {
        return [
          <Text key={key + 'd'} style={[dropStyle, markStyle]} onPress={onPress}>
            {s[0]}
          </Text>,
          s.length > 1 ? (
            <Text key={key + 'r'} style={markStyle} onPress={onPress}>
              {s.slice(1)}
            </Text>
          ) : null,
        ];
      }
      return [
        <Text key={key} style={markStyle} onPress={onPress}>
          {s}
        </Text>,
      ];
    };

    segs.forEach((seg, i) => {
      pushPlain(cursor, seg.start, `p${i}`);
      const mark = highlightTextStyle(seg.hl?.colorHex ?? HIGHLIGHT_COLORS[0].hex);
      const text = full.slice(seg.start, seg.end);
      const onPress = seg.hl
        ? () => onOpen(full, seg.hl, undefined)
        : () => onOpen(full, null, text);
      pieces.push(...splitDrop(text, seg.start, `m${i}`, mark, onPress));
      cursor = seg.end;
    });
    pushPlain(cursor, full.length, 'tail');

    return (
      <Text
        style={textStyle}
        onTextLayout={onLines ? event => onLines(sourceTextLines(full, event.nativeEvent.lines)) : undefined}
        accessibilityRole={heading ? 'header' : undefined}
        accessibilityActions={[{ name: 'longpress', label: 'Passage actions' }, ...links.map((run, index) => ({ name: `reference-${index}`, label: `Open reference: ${run.text}` }))]}
        onAccessibilityAction={event => {
          const action = event.nativeEvent.actionName;
          if (action === 'longpress') onOpen(full, null, undefined);
          else if (action.startsWith('reference-')) { const run = links[Number(action.slice(10))]; if (run?.href) onLink?.(run.href); }
        }}
        onPress={onTap}
        onLongPress={() => onOpen(full, null, undefined)}
        suppressHighlighting
      >
        {indent ? '\u2003' : ''}
        {pieces}
      </Text>
    );
  }
);

// ---------------------------------------------------------------------------
// One reading page (two paragraphs)
// ---------------------------------------------------------------------------
interface PageBlockProps {
  page: BookContentPage;
  showChapterHeader: boolean;
  sourceFirstWords?: number;
  visibleWords?: { start: number; end: number };
  hls: HighlightEntry[];
  textStyle: object;
  dropStyle: object;
  fg: string;
  accent: string;
  onTap: (e: GestureResponderEvent) => void;
  onLink: (href: string) => void;
  onBlockLines?: (page: number, block: number, lines: SourceLine[]) => void;
  onOpen: (page: BookContentPage, full: string, existing?: HighlightEntry | null, initial?: string) => void;
}

function MeasuredSourceBlock({ page, block, start, onLines, children, margin = 0 }: {
  page: number; block: number; start: number; margin?: number;
  onLines?: PageBlockProps['onBlockLines']; children: (lines?: (lines: SourceLine[]) => void) => React.ReactNode;
}) {
  const measurement = useRef<{ y?: number; lines?: SourceLine[] }>({});
  const publish = () => { const m = measurement.current; if (m.y !== undefined && m.lines) onLines?.(page, block, m.lines.map(line => ({ ...line, y: line.y + m.y!, word: line.word + start }))); };
  return <View style={{ marginTop: margin }} onLayout={onLines ? event => { measurement.current.y = event.nativeEvent.layout.y; publish(); } : undefined}>
    {children(onLines ? lines => { measurement.current.lines = lines; publish(); } : undefined)}
  </View>;
}

const PageBlock = React.memo<PageBlockProps>(
  ({ page, showChapterHeader, sourceFirstWords, visibleWords, hls, textStyle, dropStyle, fg, accent, onTap, onLink, onBlockLines, onOpen }) => {
    const p1 = page.dropCap + page.paragraph1;
    const p2 = page.paragraph2Lead + page.highlightedText + page.paragraph2Rest;

    const open = useCallback(
      (full: string, existing?: HighlightEntry | null, initial?: string) =>
        onOpen(page, full, existing, initial),
      [onOpen, page]
    );

    return (
      <View style={{ marginBottom: 20 }}>
        {showChapterHeader && !page.rich && (
          <View style={styles.chapterHead}>
            <Text style={[styles.chapterNo, { color: accent }]}>{page.chapterNumber}</Text>
            <Text accessibilityRole="header" style={[styles.chapterTitle, { color: fg }]}>{page.chapterTitle}</Text>
            <View style={[styles.rule, { backgroundColor: accent }]} />
          </View>
        )}

        {page.rich ? page.rich.map((block, index) => {
          if (!block) return null;
          const sourceWord = index ? sourceFirstWords ?? (p1.match(/\S+/gu) || []).length : 0;
          const section = page.sectionStarts?.filter(start => start.block === index && !start.section.id.startsWith('document:')).at(-1)?.section;
          const banner = section && (!visibleWords || sourceWord >= visibleWords.start && (sourceWord < visibleWords.end || visibleWords.start === visibleWords.end));
          // Fragments keep source blocks as native siblings: their measured Y includes the banner.
          return <React.Fragment key={index}>
            {banner && <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.chapterHead, { marginTop: index ? 18 : 0 }]} onLayout={onBlockLines ? event => {
              const { y, height } = event.nativeEvent.layout;
              onBlockLines(page.pageNumber, index + 2, [{ word: sourceWord, y, height }]);
            } : undefined}>
              <Text style={[styles.chapterNo, { color: accent, textTransform: 'uppercase' }]}>{chapterBannerLabel(section.title)}</Text>
              <View style={[styles.rule, { backgroundColor: accent }]} />
            </View>}
            <MeasuredSourceBlock page={page.pageNumber} block={index} start={index ? (p1.match(/\S+/gu) || []).length : 0} margin={index && !banner ? 14 : 0} onLines={block.kind === 'image' || block.kind === 'table' ? undefined : onBlockLines}>
              {onLines => <StructuredBlock block={block} ink={fg} accent={accent} renderText={(text, runs, extra, heading) => <Paragraph full={text} runs={runs} hls={hls} textStyle={[textStyle, extra]} dropStyle={dropStyle} onTap={onTap} onOpen={open} onLink={onLink} heading={heading} onLines={onLines} />} />}
            </MeasuredSourceBlock>
          </React.Fragment>;
        }) : <>
          <MeasuredSourceBlock page={page.pageNumber} block={0} start={0} onLines={onBlockLines}>{onLines => <Paragraph full={p1} hls={hls} dropCap textStyle={textStyle} dropStyle={dropStyle} onTap={onTap} onOpen={open} onLines={onLines} />}</MeasuredSourceBlock>
          {p2.length > 0 && <MeasuredSourceBlock page={page.pageNumber} block={1} start={(p1.match(/\S+/gu) || []).length} margin={14} onLines={onBlockLines}>{onLines => <Paragraph full={p2} hls={hls} indent textStyle={textStyle} dropStyle={dropStyle} onTap={onTap} onOpen={open} onLines={onLines} />}</MeasuredSourceBlock>}
        </>}

      </View>
    );
  }
);

// ---------------------------------------------------------------------------
// Reader
// ---------------------------------------------------------------------------
interface ScrollSession {
  epoch: number;
  completionRequested?: boolean;
  rows: Map<number, { pageNumber: number; y: number; height: number }>;
  tracking: boolean;
  y: number;
  height: number;
  contentHeight: number;
  restore?: { pageNumber: number; offset: number; layout: string };
  restoredOffset?: number;
  wordRestore?: { pageNumber: number; word: number };
}

export const ReaderView: React.FC<ReaderViewProps> = ({
  currentBook,
  customPages,
  onUpdateReadingPosition, onSetBookFinished,
  settings,
  onUpdateSettings,
  settingsStatus = 'ready',
  settingsNotice = null,
  onOpenSettingsSheet,
  onOpenDictionary,
  highlights,
  onAddHighlight,
  onDeleteHighlight,
  onAddReflectionNote,
  bookmarks,
  bookmarkStatus,
  bookmarkSaving,
  onRetryBookmarks,
  onRemoveBookmark,
  onToggleBookmark,
  isNavVisible,
  isImmersiveMode,
  onToggleNavVisibility,
  setNavVisibility,
  showToast,
  jumpTarget,
  onJumpHandled,
  bottomSpace,
  playbackBlocked,
}) => {
  const colors = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const pages = useMemo<BookContentPage[]>(
    () => customPages ?? (currentBook ? BOOK_PAGES[currentBook.id] : undefined) ?? [],
    [customPages, currentBook?.id]
  );
  const savedLocation = useMemo(() => savedReadingPosition(currentBook, pages), [currentBook, pages]);
  const getSavedPageIndex = () => savedLocation.index;
  const resumePosition = useRef(savedLocation.position);

  const flowMode: ReadingFlowMode = settings.readingFlowMode || 'continuous';
  const paper = readerPaper[settings.theme];
  const isDark = settings.theme === 'charcoal';
  const accent = colors.primary;

  const [pageIndex, setPageIndex] = useState(getSavedPageIndex);
  const pageIndexRef = useRef(pageIndex);
  pageIndexRef.current = pageIndex;
  const { width: winWidth, fontScale } = useWindowDimensions();
  const winWidthRef = useRef(winWidth);
  winWidthRef.current = winWidth;
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  // Scroll mode renders a window of pages that starts at `listBase`. A jump just moves the
  // window (and remounts the list), so the destination shows instantly instead of the list
  // scrolling through pages whose heights it has not measured. Earlier passages
  // are reached explicitly, so opening at the top never prepends and rewinds the list.
  const [listBase, setListBase] = useState(pageIndex);
  const [listKey, setListKey] = useState(0);
  const listData = useMemo(() => pages.slice(listBase), [pages, listBase]);
  const measuredLines = useRef(new Map<string, SourceLine[]>());
  const scrollSession = useRef<ScrollSession>({ epoch: 0, rows: new Map(), tracking: false, y: 0, height: 0, contentHeight: 0 });
  const jumpList = useCallback((idx: number) => {
    const anchor = resumePosition.current;
    measuredLines.current.clear();
    scrollSession.current = { epoch: scrollSession.current.epoch + 1, rows: new Map(), tracking: false,
      y: 0, height: 0, contentHeight: 0,
      restore: anchor.scroll ? { ...anchor.scroll, pageNumber: anchor.pageNumber } : undefined,
      wordRestore: anchor.wordOffset !== undefined ? { pageNumber: anchor.pageNumber, word: anchor.wordOffset } : undefined };
    setListBase(idx);
    setListKey((k) => k + 1);
  }, []);
  const [paginatedIndex, setPaginatedIndex] = useState(0);
  const [lineSeekVersion, setLineSeekVersion] = useState(0);
  const [pageArea, setPageArea] = useState({ width: 0, height: 0 });
  const [menuOpen, setMenuOpen] = useState(false);
  const [typesetOpen, setTypesetOpen] = useState(false);
  const [sheet, setSheet] = useState<{
    page: BookContentPage;
    full: string;
    existing?: HighlightEntry | null;
    initial?: string;
  } | null>(null);

  const listRef = useRef<FlatList<BookContentPage>>(null);
  const scrollRef = useRef<ScrollView>(null);
  const navVisibleRef = useRef(isNavVisible);
  navVisibleRef.current = isNavVisible;
  const immersiveModeRef = useRef(isImmersiveMode);
  immersiveModeRef.current = isImmersiveMode;
  const toggleNavVisibilityRef = useRef(onToggleNavVisibility);
  toggleNavVisibilityRef.current = onToggleNavVisibility;
  const setNavVisibilityRef = useRef(setNavVisibility);
  setNavVisibilityRef.current = setNavVisibility;

  // reset when a different book is opened
  const bookId = currentBook?.id;
  const bookBookmarks = useMemo(() => bookmarks.filter(item => item.bookId === bookId)
    .sort((a, b) => a.pageNumber - b.pageNumber), [bookmarks, bookId]);
  const page = pages[Math.min(pageIndex, Math.max(0, pages.length - 1))];
  // Saving the reading position re-renders the whole app and writes to storage, so while the
  // reader is scrolling or scrubbing we only report it once it has settled for a moment.
  const onUpdatePositionRef = useRef(onUpdateReadingPosition);
  onUpdatePositionRef.current = onUpdateReadingPosition;
  const positionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const positionMaxTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPosition = useRef<{ bookId: string; page: BookContentPage; total: number; position: ReadingPosition } | null>(null);
  const flushPosition = useCallback(() => {
    if (positionTimer.current) clearTimeout(positionTimer.current);
    positionTimer.current = null;
    if (positionMaxTimer.current) clearTimeout(positionMaxTimer.current);
    positionMaxTimer.current = null;
    const pending = pendingPosition.current;
    pendingPosition.current = null;
    if (pending) onUpdatePositionRef.current(pending.bookId, pending.page, pending.total, pending.position);
  }, []);
  useEffect(() => flushPosition, [flushPosition]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') flushPosition();
    });
    return () => subscription.remove();
  }, [flushPosition]);
  const updatePageIndex = useCallback(
    (index: number, position?: ReadingPosition) => {
      const nextIndex = Math.max(0, Math.min(pages.length - 1, index));
      pageIndexRef.current = nextIndex;
      setPageIndex(nextIndex);
      const nextPage = pages[nextIndex];
      if (bookId && nextPage) {
        const nextPosition = position ?? { pageNumber: nextPage.pageNumber };
        resumePosition.current = nextPosition;
        pendingPosition.current = { bookId, page: nextPage, total: pages.length, position: nextPosition };
        if (positionTimer.current) clearTimeout(positionTimer.current);
        positionTimer.current = setTimeout(flushPosition, 400);
        if (!positionMaxTimer.current) positionMaxTimer.current = setTimeout(flushPosition, 2000);
      }
    },
    [bookId, flushPosition, pages]
  );
  const paginatedIndexRef = useRef(paginatedIndex);
  paginatedIndexRef.current = paginatedIndex;
  const turnPageRef = useRef<(index: number) => void>(() => {});
  const flowModeRef = useRef(flowMode);
  flowModeRef.current = flowMode;
  const pageSwipeResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          flowModeRef.current === 'paginated' &&
          Math.abs(gesture.dx) > 12 &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2,
        onPanResponderRelease: (_, gesture) => {
          if (Math.abs(gesture.dx) < 50) return;
          turnPageRef.current(paginatedIndexRef.current + (gesture.dx < 0 ? 1 : -1));
        },
      }),
    []
  );
  const bookHighlights = useMemo(
    () => highlights.filter((h) => h.bookId === bookId),
    [highlights, bookId]
  );
  const previousPageHighlights = useRef<Map<number, HighlightEntry[]>>(new Map());
  const pageHighlightsRef = useRef<Map<number, HighlightEntry[]>>(new Map());
  const pageHighlights = useMemo(() => {
    const pageIndexByLocation = new Map<string, number>();
    pages.forEach((item, index) => {
      pageIndexByLocation.set(`${item.chapterTitle}\0${item.pageNumber}`, index);
    });

    const grouped = new Map<number, HighlightEntry[]>();
    bookHighlights.forEach((highlight) => {
      const index = highlight.anchor ? resolveSourceAnchor(highlight.anchor, pages)?.index : pageIndexByLocation.get(`${highlight.chapter}\0${highlight.page}`);
      if (index === undefined) return;
      const group = grouped.get(index);
      if (group) group.push(highlight);
      else grouped.set(index, [highlight]);
    });

    const next = new Map<number, HighlightEntry[]>();
    pages.forEach((_, index) => {
      const updated = grouped.get(index) ?? NO_HIGHLIGHTS;
      const previous = previousPageHighlights.current.get(index);
      const unchanged =
        previous?.length === updated.length &&
        updated.every((highlight, i) => highlight === previous[i]);
      next.set(index, unchanged ? previous : updated);
    });
    previousPageHighlights.current = next;
    pageHighlightsRef.current = next;
    return next;
  }, [bookHighlights, pages]);
  const getPageHighlights = useCallback(
    (index: number) => pageHighlightsRef.current.get(index) ?? NO_HIGHLIGHTS,
    []
  );

  // ---- typography ----
  const { fontSize: baseSize, lineHeight } = readerTextMetrics(settings);
  const fontFamily = readerFontFamily(settings.font);
  const hPad = MARGINS[settings.margins];

  const scrollLayout = JSON.stringify(['section-banners-v2', winWidth, fontScale, settings.font, baseSize, lineHeight, hPad]);
  const scrollEpoch = scrollSession.current.epoch;
  const restoreScrollRef = useRef<() => void>(() => {});
  const recordScrollRef = useRef<(offset: number) => void>(() => {});
  restoreScrollRef.current = () => {
    const session = scrollSession.current;
    if (session.tracking || !session.height || !session.contentHeight) return;
    const exact = session.restore?.layout === scrollLayout ? session.restore : undefined;
    const target = exact ?? session.wordRestore;
    if (!target) return;
    const row = session.rows.get(target.pageNumber);
    if (!row) return;
    const lines = [...measuredLines.current.entries()].filter(([key]) => key.startsWith(`${target.pageNumber}:`)).flatMap(([,value]) => value);
    const bannerLine = !exact && session.wordRestore ? [2, 3].flatMap(block => measuredLines.current.get(`${target.pageNumber}:${block}`) ?? []).find(line => line.word === session.wordRestore!.word) : undefined;
    const line = bannerLine ?? (!exact && session.wordRestore ? sourceLineForWord(lines, session.wordRestore.word) : undefined);
    if (!exact && !line) return;
    const inRow = exact?.offset ?? line!.y;
    const offset = Math.min(row.y + Math.min(inRow, Math.max(0, row.height - 1)), Math.max(0, session.contentHeight - session.height));
    if (session.restoredOffset !== offset && listRef.current) {
      session.restoredOffset = offset;
      listRef.current.scrollToOffset({ offset, animated: false });
    }
  };
  const ScrollCell = useMemo(() => {
    const epoch = scrollSession.current.epoch;
    return ({ item, onLayout, children, style, onFocusCapture }: React.ComponentProps<NonNullable<FlatListProps<BookContentPage>['CellRendererComponent']>>) => (
      <View style={style} {...{ onFocusCapture }} onLayout={(event: LayoutChangeEvent) => {
        onLayout?.(event);
        if (scrollSession.current.epoch !== epoch) return;
        const { y, height } = event.nativeEvent.layout;
        const rows = scrollSession.current.rows;
        rows.delete(item.pageNumber);
        rows.set(item.pageNumber, { pageNumber: item.pageNumber, y, height });
        if (rows.size > 128) {
          const removed = rows.keys().next().value!; rows.delete(removed);
          for (const key of measuredLines.current.keys()) if (key.startsWith(`${removed}:`)) measuredLines.current.delete(key);
        }
        restoreScrollRef.current();
        if (scrollSession.current.tracking) recordScrollRef.current(scrollSession.current.y);
      }}>{children}</View>
    );
  }, [listKey, bookId, pages]);
  const recordScroll = (offset: number) => {
    const session = scrollSession.current;
    if (session.epoch !== scrollEpoch) return;
    session.y = offset;
    if (!session.tracking) return;
    const position = scrollPositionAtOffset(session.rows.values(), offset, scrollLayout);
    if (!position) return;
    const index = pages.findIndex(source => source.pageNumber === position.pageNumber);
    if (index >= 0) {
      const row = session.rows.get(position.pageNumber);
      const lines = [...measuredLines.current.entries()].filter(([key]) => key.startsWith(`${position.pageNumber}:`)).flatMap(([,value]) => value);
      const line = row ? sourceLineAt(lines, offset - row.y) : undefined;
      updatePageIndex(index, { ...position, ...(line ? { wordOffset: line.word } : {}) });
    }
  };

  const settleScroll: NonNullable<FlatListProps<BookContentPage>['onScrollEndDrag']> = event => {
    const e = event.nativeEvent; recordScroll(e.contentOffset.y); flushPosition();
    const last = scrollSession.current.rows.get(pages[pages.length - 1]?.pageNumber);
    if (scrollSession.current.tracking && !scrollSession.current.completionRequested && last && last.height > 0 && e.layoutMeasurement?.height > 0 && e.contentSize?.height > 0 &&
      e.contentOffset.y + e.layoutMeasurement.height >= Math.max(e.contentSize.height, last.y + last.height) - 2 && currentBook && !isBookFinished(currentBook)) { scrollSession.current.completionRequested = true; void onSetBookFinished?.(currentBook.id, true); }
  };
  recordScrollRef.current = recordScroll;

  const textStyle = useMemo(
    () => ({
      fontFamily,
      fontSize: baseSize,
      lineHeight,
      color: paper.fg,
      textAlign: 'justify' as const,
    }),
    [fontFamily, baseSize, lineHeight, paper.fg]
  );
  const dropStyle = useMemo(
    () => ({
      fontFamily: F.serifSemi,
      fontSize: Math.round(baseSize * 2.3),
      lineHeight: Math.round(lineHeight * 1.2),
      color: accent,
    }),
    [baseSize, lineHeight, accent]
  );

  const paginatedPages = useMemo(() => {
    if (pageArea.width <= 0 || pageArea.height <= 0) {
      return pages.map((source, sourceIndex) => ({
        sourceIndex,
        page: source,
        showChapterHeader: true,
        startWord: 0,
        endWord: (source.dropCap + source.paragraph1 + ' ' + source.paragraph2Lead + source.highlightedText + source.paragraph2Rest).trim().split(/\s+/).filter(Boolean).length,
      }));
    }
    const availableWidth = Math.max(80, pageArea.width - hPad * 2);
    const scale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
    const charsPerLine = Math.max(12, Math.floor(availableWidth / (baseSize * scale * 0.58)));
    const maxLines = Math.max(4, Math.floor((pageArea.height - 112) / (lineHeight * scale)));
    return paginateContent(pages, maxLines, charsPerLine);
  }, [baseSize, fontScale, hPad, lineHeight, pageArea.height, pageArea.width, pages]);
  const turnPaginatedPage = useCallback(
    (index: number) => {
      const nextIndex = Math.max(0, Math.min(paginatedPages.length - 1, index));
      const nextPage = paginatedPages[nextIndex];
      if (!nextPage) return;
      setPaginatedIndex(nextIndex);
      updatePageIndex(nextPage.sourceIndex, { pageNumber: nextPage.page.pageNumber, wordOffset: nextPage.startWord });
    },
    [paginatedPages, updatePageIndex]
  );
  turnPageRef.current = turnPaginatedPage;

  // Preserve the source word through measured layout, orientation and text reflow.
  useEffect(() => {
    if (flowMode !== 'paginated') return;
    const target = displayPageForPosition(paginatedPages, resumePosition.current);
    if (target >= 0) setPaginatedIndex(target);
  }, [flowMode, pages, paginatedPages]);

  const [referenceReturn, setReferenceReturn] = useState<{ index: number; word: number } | null>(null);
  // ---- fast navigation: chapters and scrubber ----
  const chapters = useMemo(() => readingChapters(pages), [pages]);
  const currentChapterIdx = readingChapterIndex(chapters, pageIndex, resumePosition.current.pageNumber === page?.pageNumber ? resumePosition.current.wordOffset ?? 0 : 0);
  const currentChapter = chapters[currentChapterIdx];
  const chapterTitle = currentChapter?.title ?? page?.chapterTitle ?? '';
  const restartChapter = Boolean(currentChapter && (pageIndex > currentChapter.startIndex || pageIndex === currentChapter.startIndex && (resumePosition.current.wordOffset ?? 0) > currentChapter.wordOffset));
  const previousChapterEnabled = restartChapter || Boolean(currentChapter && chapters.slice(0, currentChapterIdx).some(item => item.startIndex < currentChapter.startIndex || item.startIndex === currentChapter.startIndex && item.wordOffset < currentChapter.wordOffset));

  /** Jump to a source page in whichever reading mode is active. */
  const goToSource = useCallback(
    (target: number, wordOffset = 0) => {
      const idx = Math.max(0, Math.min(pages.length - 1, target));
      const position = { pageNumber: pages[idx].pageNumber, ...(flowMode !== 'continuous' || wordOffset > 0 ? { wordOffset } : {}) };
      updatePageIndex(idx, position);
      if (flowMode === 'paginated') {
        const seg = displayPageForPosition(paginatedPages, position);
        setPaginatedIndex(Math.max(0, seg));
      } else if (flowMode === 'continuous') {
        jumpList(idx);
      } else {
        setLineSeekVersion(version => version + 1);
      }
    },
    [flowMode, jumpList, paginatedPages, pages.length, updatePageIndex]
  );

  const followReference = useCallback((href: string) => {
    if (/^https?:\/\//i.test(href)) { void Linking.openURL(href).catch(() => showToast('This link could not be opened.')); return; }
    const [path, fragment] = href.split('#');
    const target = pages.findIndex(p => p.source?.href === path && (!fragment || p.rich?.some(block => block?.targets.includes(fragment))));
    if (target < 0) { showToast('This reference is unavailable in this copy.'); return; }
    setReferenceReturn({ index: pageIndexRef.current, word: resumePosition.current.wordOffset ?? 0 });
    const block = fragment ? pages[target].rich?.findIndex(block => block?.targets.includes(fragment)) : 0;
    const word = block === 1 ? ((pages[target].dropCap + pages[target].paragraph1).match(/\S+/gu) || []).length : 0;
    goToSource(target, word);
  }, [pages, goToSource, showToast]);
  useEffect(() => setReferenceReturn(null), [bookId]);

  const goPrevChapter = useCallback(() => {
    const ch = chapters[currentChapterIdx];
    if (!ch) return;
    // like a media player: first press restarts the chapter, second goes back one
    if (pageIndexRef.current > ch.startIndex || (resumePosition.current.wordOffset ?? 0) > ch.wordOffset) goToSource(ch.startIndex, ch.wordOffset);
    else {
      const previous = chapters.slice(0, currentChapterIdx).reverse().find(item => item.startIndex < ch.startIndex || item.startIndex === ch.startIndex && item.wordOffset < ch.wordOffset);
      if (previous) goToSource(previous.startIndex, previous.wordOffset);
    }
  }, [chapters, currentChapterIdx, goToSource]);

  const goNextChapter = useCallback(() => {
    const current = chapters[currentChapterIdx];
    if (!current) return;
    const next = chapters.slice(currentChapterIdx + 1).find(item => item.startIndex > current.startIndex || item.startIndex === current.startIndex && item.wordOffset > current.wordOffset);
    if (next) goToSource(next.startIndex, next.wordOffset);
  }, [chapters, currentChapterIdx, goToSource]);

  const scrubPaginated = flowMode === 'paginated';
  const scrubCount = scrubPaginated ? paginatedPages.length : pages.length;
  const scrubIndex = scrubPaginated ? paginatedIndex : pageIndex;
  const scrubMarks = useMemo(() => {
    if (scrubCount < 2) return [];
    return chapters.slice(1).map((c) => {
      const at = scrubPaginated
        ? Math.max(0, paginatedPages.findIndex((item) => item.sourceIndex === c.startIndex))
        : c.startIndex;
      return at / (scrubCount - 1);
    });
  }, [chapters, paginatedPages, scrubCount, scrubPaginated]);

  const scrubLabel = useCallback(
    (i: number) => {
      const src = scrubPaginated ? paginatedPages[i]?.page : pages[i];
      if (!src) return '';
      return `${src.chapterTitle}\nPage ${i + 1} of ${scrubCount}`;
    },
    [pages, paginatedPages, scrubCount, scrubPaginated]
  );

  const commitScrub = useCallback(
    (i: number) => {
      if (!scrubPaginated) {
        goToSource(i);
        return;
      }
      const seg = paginatedPages[i];
      if (!seg) return;
      turnPaginatedPage(i);
    },
    [goToSource, paginatedPages, scrubPaginated, turnPaginatedPage]
  );

  useEffect(() => {
    setChaptersOpen(false);
    setBookmarksOpen(false);
    setFindOpen(false);
  }, [bookId]);

  // reset when a different book is opened
  useEffect(() => {
    const saved = savedReadingPosition(currentBook, pages);
    const savedIndex = saved.index;
    resumePosition.current = saved.position;
    setPageIndex(savedIndex);
    const savedSegmentIndex = displayPageForPosition(paginatedPages, saved.position);
    setPaginatedIndex(Math.max(0, savedSegmentIndex));
    if (flowMode === 'continuous') jumpList(savedIndex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId, pages]);

  // coming back to Scroll mode: start the list at the page being read
  useEffect(() => {
    if (flowMode === 'continuous') jumpList(pageIndexRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flowMode, scrollLayout]);

  // ---- jump from Notebook / Search ----
  useEffect(() => {
    if (!jumpTarget || jumpTarget.bookId !== bookId || pages.length === 0) return;
    const idx = Math.max(0, pages.findIndex((p) => p.pageNumber === jumpTarget.page));
    goToSource(idx, jumpTarget.wordOffset ?? 0);
    onJumpHandled?.(jumpTarget.nonce);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpTarget?.nonce, bookId, pages]);

  // paginated: back to top on page change
  useEffect(() => {
    if (flowMode === 'paginated') scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [paginatedIndex, flowMode]);

  // ---- passage sheet ----
  const openSheet = useCallback(
    (p: BookContentPage, full: string, existing?: HighlightEntry | null, initial?: string) =>
      setSheet({ page: p, full, existing, initial }),
    []
  );

  const closeSheet = () => setSheet(null);

  const baseHl = (p: BookContentPage, quote: string) => ({
    anchor: sourceAnchorForQuote(pages.find(source => source.pageNumber === p.pageNumber) ?? p, quote),
    bookId: currentBook!.id,
    bookTitle: currentBook!.title,
    chapter: chapterTitleForQuote(pages.find(source => source.pageNumber === p.pageNumber) ?? p, quote),
    page: p.pageNumber,
    loc: p.locNumber,
  });

  const handleHighlight = async (selected: string, color: (typeof HIGHLIGHT_COLORS)[number]) => {
    if (!sheet || !currentBook) return false;
    const saved = await onAddHighlight({ ...baseHl(sheet.page, selected), colorName: color.name, colorHex: color.hex, text: selected });
    if (saved) { showToast('Highlight saved on this device'); closeSheet(); }
    return saved;
  };

  const handleSaveNote = async (selected: string, color: (typeof HIGHLIGHT_COLORS)[number], note: string) => {
    if (!sheet || !currentBook) return false;
    let saved: boolean;
    if (sheet.existing && sheet.existing.text === selected) {
      saved = await onAddReflectionNote(sheet.existing.id, note);
    } else {
      saved = await onAddHighlight({
        ...baseHl(sheet.page, selected),
        colorName: color.name,
        colorHex: color.hex,
        text: selected,
        note,
      });
    }
    if (saved) { showToast('Reflection note saved on this device'); closeSheet(); }
    return saved;
  };

  const handleDefine = (word: string, context: string) => {
    const source = sheet ? { page: sheet.page.pageNumber, chapter: sheet.page.chapterTitle, anchor: baseHl(sheet.page, context).anchor } : undefined;
    closeSheet();
    // let the sheet finish dismissing before presenting another modal (iOS)
    setTimeout(() => onOpenDictionary(word, context, source), 320);
  };

  const handleCopy = async (text: string) => {
    await Clipboard.setStringAsync(text);
    showToast('Copied to clipboard');
    closeSheet();
  };

  const handleDelete = async () => {
    if (sheet?.existing) {
      const saved = await onDeleteHighlight(sheet.existing.id);
      if (saved) { showToast('Highlight removed on this device'); closeSheet(); }
      return saved;
    }
    return false;
  };

  // Pages mode: tap the left / right edge to turn the page, the middle to toggle the HUD.
  const handleTap = useCallback((e?: GestureResponderEvent) => {
    if (flowModeRef.current === 'paginated' && e) {
      const x = e.nativeEvent.pageX;
      const w = winWidthRef.current;
      if (x < w * 0.28) {
        turnPageRef.current(paginatedIndexRef.current - 1);
        return;
      }
      if (x > w * 0.72) {
        turnPageRef.current(paginatedIndexRef.current + 1);
        return;
      }
    }
    if (navVisibleRef.current || immersiveModeRef.current) toggleNavVisibilityRef.current();
    else setNavVisibilityRef.current(true);
  }, []);
  const recordBlockLines = useCallback((page: number, block: number, lines: SourceLine[]) => {
    if (scrollSession.current.epoch !== scrollEpoch) return;
    measuredLines.current.set(`${page}:${block}`, lines); restoreScrollRef.current();
  }, [listKey, scrollLayout, scrollEpoch]);
  const renderPage = useCallback(
    (p: BookContentPage, idx: number, showChapterHeader?: boolean, visibleWords?: { start: number; end: number }) => (
      <PageBlock
        page={p}
        sourceFirstWords={(pages[idx].dropCap + pages[idx].paragraph1).match(/\S+/gu)?.length ?? 0}
        visibleWords={visibleWords}
        showChapterHeader={
          showChapterHeader ??
          (flowMode === 'paginated' ||
            idx === 0 ||
            pages[idx - 1].chapterNumber !== p.chapterNumber)
        }
        hls={getPageHighlights(idx)}
        onLink={followReference}
        onBlockLines={flowMode === 'continuous' ? recordBlockLines : undefined}
        textStyle={textStyle}
        dropStyle={dropStyle}
        fg={paper.fg}
        accent={accent}
        onTap={handleTap}
        onOpen={openSheet}
      />
    ),
    [accent, dropStyle, flowMode, recordBlockLines, followReference, getPageHighlights, handleTap, openSheet, pages, paper.fg, textStyle]
  );
  const renderListItem = useCallback(
    ({ item, index }: { item: BookContentPage; index: number }) =>
      renderPage(item, listBase + index),
    [listBase, renderPage]
  );
  // keyed by page number (not list position) so prepending earlier pages keeps rows stable
  const keyExtractor = useCallback((item: BookContentPage) => String(item.pageNumber), []);
  const listContentStyle = useMemo(
    () => ({ paddingHorizontal: hPad, paddingTop: 24, paddingBottom: 32 }),
    [hPad]
  );
  const chapterPages = useMemo(
    () => currentChapter ? pages.slice(currentChapter.startIndex, currentChapter.startIndex + currentChapter.pageCount) : [],
    [currentChapter, pages]
  );

  // ---- empty states ----
  if (!currentBook) {
    return (
      <View style={styles.empty}>
        <Icon name="menu_book" size={40} color={colors.secondaryFixedDim} />
        <Text style={styles.emptyTitle}>Nothing to read yet</Text>
        <Text style={styles.emptyBody}>Import an EPUB from the Library to start reading.</Text>
      </View>
    );
  }
  if (pages.length === 0 || !page) {
    return (
      <View style={styles.empty}>
        <Icon name="cloud_upload" size={40} color={colors.secondaryFixedDim} />
        <Text style={styles.emptyTitle}>{currentBook.title}</Text>
        <Text style={styles.emptyBody}>
          The text of this book isn’t stored on this device. Import the EPUB again from the Library to
          read it here.
        </Text>
      </View>
    );
  }

  const isBookmarked = bookBookmarks.some(item => findBookmarkPage(item, pages) === pageIndex);

  const canFinishFromPager = !!onSetBookFinished && currentBook && !isBookFinished(currentBook) && paginatedIndex >= paginatedPages.length - 1;
  const paginatedPercent = Math.round(((pageIndex + 1) / pages.length) * 100);
  const percent = Math.max(
    0,
    Math.min(
      currentBook && isBookFinished(currentBook) ? 100 : 99,
      flowMode === 'paginated'
        ? Math.round(((paginatedIndex + 1) / Math.max(1, paginatedPages.length)) * 100)
        : paginatedPercent
    )
  );

  const flowOptions: { id: ReadingFlowMode; label: string; icon: React.ComponentProps<typeof Icon>['name'] }[] = [
    { id: 'continuous', label: 'Scroll', icon: 'unfold_more' },
    { id: 'paginated', label: 'Pages', icon: 'auto_stories' },
    { id: 'single-line', label: 'Line', icon: 'speed' },
  ];

  const themeSwatches: { id: PaperTheme; bg: string }[] = [
    { id: 'parchment', bg: '#FAF6EE' },
    { id: 'white', bg: '#ffffff' },
    { id: 'sepia', bg: '#f7ecd7' },
    { id: 'charcoal', bg: '#23221e' },
  ];

  return (
    <View style={styles.root}>
      {referenceReturn && <Pressable accessibilityRole="button" accessibilityLabel="Back to reference" onPress={() => { const target = referenceReturn; setReferenceReturn(null); goToSource(target.index, target.word); }} style={{ minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', backgroundColor: paper.bg }}><Text style={{ color: paper.fg }}>← Back to reference</Text></Pressable>}
      {/* HUD */}
      {isNavVisible ? (
        <View style={styles.hud}>
          <View style={styles.hudTop}>
            <View style={{ flex: 1 }}>
              <Text style={styles.hudBook} numberOfLines={1}>
                {currentBook.title}
              </Text>
              <Text style={styles.hudChapter} numberOfLines={1}>
                {chapterTitle}
              </Text>
            </View>

            <View style={styles.hudActions}>
              <HudButton
                icon="format_size"
                active={typesetOpen}
                onPress={() => {
                  setTypesetOpen((o) => !o);
                  setMenuOpen(false);
                }}
                label="Quick typography"
                expanded={typesetOpen}
              />
              <HudButton
                icon={isBookmarked ? 'bookmark' : 'bookmark_border'}
                active={isBookmarked}
                onPress={() => {
                  if (flowMode === 'single-line') {
                    showToast('Switch to Scroll or Pages to bookmark a passage');
                    return;
                  }
                  onToggleBookmark(currentBook.id, page);
                }}
                disabled={bookmarkStatus !== 'ready' || bookmarkSaving}
                selected={isBookmarked}
                label={isBookmarked ? 'Remove bookmark from this passage' : 'Save bookmark for this passage'}
              />
              <HudButton icon="fullscreen" onPress={onToggleNavVisibility} label="Immersive mode" />
              <HudButton
                icon="more_vert"
                active={menuOpen}
                onPress={() => {
                  setMenuOpen((o) => !o);
                  setTypesetOpen(false);
                }}
                label="More"
                expanded={menuOpen}
              />
            </View>
          </View>

          {(settingsStatus !== 'ready' || settingsNotice) && (
            <Pressable onPress={onOpenSettingsSheet} accessibilityRole="button" accessibilityLabel="Open reading preferences status" style={styles.drawer}>
              <Text accessibilityLiveRegion="polite" style={{ color: colors.onSurface }}>
                {settingsStatus === 'loading' ? 'Reading preferences are loading…' : settingsNotice || 'Open Settings to retry loading reading preferences.'}
              </Text>
              <Text style={{ color: colors.primary }}>Open Settings</Text>
            </Pressable>
          )}
          {savedLocation.anchorUnresolved && <View style={styles.drawer}>
            <Text accessibilityRole="alert" style={{ color: colors.onSurface }}>Your saved position could not be matched to this book file. Open Contents to choose a passage.</Text>
          </View>}
          <View style={styles.flowRow}>
            <View pointerEvents="none" style={styles.flowTrack} />
            {flowOptions.map((o) => {
              const active = flowMode === o.id;
              return (
                <Pressable
                  key={o.id}
                  onPress={() => onUpdateSettings({ readingFlowMode: o.id })}
                  accessibilityRole="button"
                  accessibilityLabel={`${o.label} reading mode`}
                  disabled={settingsStatus !== 'ready'}
                  accessibilityState={{ selected: active, ...(settingsStatus !== 'ready' ? { disabled: true } : {}) }}
                  style={styles.flowBtn}
                >
                  <View pointerEvents="none" style={[styles.flowFace, active && { backgroundColor: colors.primaryContainer }]}>
                    <Icon name={o.icon} size={14} color={active ? colors.onPrimaryContainer : colors.muted} />
                    <Text style={[styles.flowText, { color: active ? colors.onPrimaryContainer : colors.muted }]}>{o.label}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>

          {typesetOpen && (
            <View style={styles.drawer}>
              <View style={styles.drawerRow}>
                <Pressable
                  onPress={() => onUpdateSettings(current => ({ fontSizeStep: Math.max(1, current.fontSizeStep - 1) }))}
                  accessibilityRole="button"
                  accessibilityLabel="Decrease text size"
                  accessibilityValue={{ min: 1, max: 8, now: settings.fontSizeStep }}
                  disabled={settingsStatus !== 'ready' || settings.fontSizeStep <= 1}
                  accessibilityState={{ disabled: settingsStatus !== 'ready' || settings.fontSizeStep <= 1 }}
                  style={[styles.sizeBtn, settings.fontSizeStep <= 1 && { opacity: 0.35 }]}
                >
                  <Text style={styles.sizeSmall}>A</Text>
                </Pressable>
                <View style={{ flex: 1 }}>
                  <ProgressBar percent={(settings.fontSizeStep / 8) * 100} height={6} fill={colors.primary} />
                </View>
                <Pressable
                  onPress={() => onUpdateSettings(current => ({ fontSizeStep: Math.min(8, current.fontSizeStep + 1) }))}
                  accessibilityRole="button"
                  accessibilityLabel="Increase text size"
                  accessibilityValue={{ min: 1, max: 8, now: settings.fontSizeStep }}
                  disabled={settingsStatus !== 'ready' || settings.fontSizeStep >= 8}
                  accessibilityState={{ disabled: settingsStatus !== 'ready' || settings.fontSizeStep >= 8 }}
                  style={[styles.sizeBtn, settings.fontSizeStep >= 8 && { opacity: 0.35 }]}
                >
                  <Text style={styles.sizeLarge}>A</Text>
                </Pressable>
              </View>
              <View style={styles.swatchRow}>
                {themeSwatches.map((t) => (
                  <Pressable
                    key={t.id}
                    onPress={() => onUpdateSettings({ theme: t.id })}
                    accessibilityRole="button"
                    accessibilityLabel={`${t.id} page theme`}
                    disabled={settingsStatus !== 'ready'}
                    accessibilityState={{ selected: settings.theme === t.id, ...(settingsStatus !== 'ready' ? { disabled: true } : {}) }}
                    style={[
                      styles.swatch,
                      { backgroundColor: t.bg },
                      settings.theme === t.id && { borderColor: colors.primary, borderWidth: 2 },
                    ]}
                  />
                ))}
              </View>
            </View>
          )}

          {menuOpen && (
            <View style={styles.menu}>
              <Pressable
                style={styles.menuItem}
                accessibilityRole="button"
                accessibilityLabel="Typography and layout"
                onPress={() => {
                  setMenuOpen(false);
                  onOpenSettingsSheet();
                }}
              >
                <Icon name="tune" size={18} color={colors.onSurface} />
                <Text style={styles.menuText}>Typography &amp; Layout</Text>
              </Pressable>
              <Pressable
                style={styles.menuItem}
                accessibilityRole="button"
                accessibilityLabel="Contents"
                onPress={() => {
                  setMenuOpen(false);
                  setChaptersOpen(true);
                }}
              >
                <Icon name="toc" size={18} color={colors.onSurface} />
                <Text style={styles.menuText}>Contents</Text>
              </Pressable>
              <Pressable
                style={[styles.menuItem, { minHeight: 48 }]}
                accessibilityRole="button"
                onPress={() => {
                  setMenuOpen(false);
                  setBookmarksOpen(true);
                }}
              >
                <Icon name="bookmark" size={18} color={colors.onSurface} />
                <Text style={styles.menuText}>Bookmarks ({bookBookmarks.length})</Text>
              </Pressable>
              <Pressable
                style={styles.menuItem}
                accessibilityRole="button"
                accessibilityLabel="Find in book"
                onPress={() => {
                  setMenuOpen(false);
                  setFindOpen(true);
                }}
              >
                <Icon name="search" size={18} color={colors.onSurface} />
                <Text style={styles.menuText}>Find in book</Text>
              </Pressable>
              <Pressable
                style={styles.menuItem}
                accessibilityRole="button"
                accessibilityLabel="Look up a word"
                onPress={() => {
                  setMenuOpen(false);
                  onOpenDictionary('', '');
                }}
              >
                <Icon name="menu_book" size={18} color={colors.onSurface} />
                <Text style={styles.menuText}>Look up a word</Text>
              </Pressable>
            </View>
          )}
        </View>
      ) : (
        <View style={styles.hudSlim}>
          <Text style={styles.hudChapter} numberOfLines={1}>
            {chapterTitle}
          </Text>
          <HudButton icon="fullscreen_exit" onPress={onToggleNavVisibility} label="Exit immersive mode" />
        </View>
      )}

      {/* Page surface */}
      <View style={[styles.article, { backgroundColor: paper.bg }]}>
        {flowMode === 'single-line' ? (
          <SingleLineReader
            key={`${currentBook.id}:${currentChapter?.id ?? currentChapterIdx}:${lineSeekVersion}`}
            book={currentBook}
            chapterTitle={chapterTitle}
            chapterPages={chapterPages}
            chapterStart={currentChapter ? { pageNumber: pages[currentChapter.startIndex].pageNumber, wordOffset: currentChapter.wordOffset } : undefined}
            chapterEnd={chapters[currentChapterIdx + 1] ? { pageNumber: pages[chapters[currentChapterIdx + 1].startIndex].pageNumber, wordOffset: chapters[currentChapterIdx + 1].wordOffset } : undefined}
            initialPageNumber={page.pageNumber}
            initialWordOffset={resumePosition.current.pageNumber === page.pageNumber ? resumePosition.current.wordOffset : 0}
            onPositionChange={(source, wordOffset) => {
              const index = pages.indexOf(source);
              if (index >= 0) updatePageIndex(index, { pageNumber: source.pageNumber, wordOffset });
            }}
            onFinishedChapter={() => { if (currentChapterIdx === chapters.length - 1 && !isBookFinished(currentBook)) { flushPosition(); void onSetBookFinished?.(currentBook.id, true); } }}
            playbackBlocked={playbackBlocked || chaptersOpen || bookmarksOpen || findOpen || Boolean(sheet) || typesetOpen || menuOpen}
            settings={settings}
            onExit={() => onUpdateSettings({ readingFlowMode: 'paginated' })}
            onAddHighlight={onAddHighlight}
            showToast={showToast}
          />
        ) : flowMode === 'continuous' ? (
          <FlatList
            ref={listRef}
            key={listKey}
            data={listData}
            extraData={pageHighlights}
            keyExtractor={keyExtractor}
            renderItem={renderListItem}
            contentContainerStyle={listContentStyle}
            CellRendererComponent={ScrollCell}
            onLayout={event => {
              const session = scrollSession.current;
              if (session.epoch !== scrollEpoch) return;
              session.height = event.nativeEvent.layout.height;
              restoreScrollRef.current();
            }}
            onContentSizeChange={(_width, height) => {
              if (scrollSession.current.epoch !== scrollEpoch) return;
              scrollSession.current.contentHeight = height;
              restoreScrollRef.current();
            }}
            onScrollBeginDrag={event => {
              scrollSession.current.completionRequested = false;
              if (scrollSession.current.epoch !== scrollEpoch) return;
              scrollSession.current.restore = undefined;
              scrollSession.current.tracking = true;
              recordScroll(event.nativeEvent.contentOffset.y);
            }}
            onMomentumScrollBegin={event => {
              if (scrollSession.current.epoch !== scrollEpoch) return;
              scrollSession.current.restore = undefined;
              scrollSession.current.tracking = true;
              recordScroll(event.nativeEvent.contentOffset.y);
            }}
            onScroll={event => recordScroll(event.nativeEvent.contentOffset.y)}
            scrollEventThrottle={32}
            onScrollEndDrag={settleScroll}
            onMomentumScrollEnd={settleScroll}
            ListHeaderComponent={listBase > 0 ? (
              <Pressable onPress={() => goToSource(listBase - 1)} accessibilityRole="button" accessibilityLabel="Read previous passage" style={{ minHeight: 48, justifyContent: 'center', alignItems: 'center', marginBottom: 12 }}>
                <Text style={{ color: accent }}>Previous passage</Text>
              </Pressable>
            ) : null}
            initialNumToRender={2}
            maxToRenderPerBatch={2}
            updateCellsBatchingPeriod={60}
            windowSize={5}
            showsVerticalScrollIndicator={false}
          />
        ) : (
          <View
            style={{ flex: 1 }}
            onLayout={(event) => {
              const { width, height } = event.nativeEvent.layout;
              setPageArea((current) =>
                current.width === width && current.height === height ? current : { width, height }
              );
            }}
            {...pageSwipeResponder.panHandlers}
          >
            <ScrollView
              ref={scrollRef}
              style={{ flex: 1 }}
              scrollEnabled
              contentContainerStyle={{ flexGrow: 1 }}
              showsVerticalScrollIndicator={false}
            >
              {/* blank space also counts as a tap: edges turn the page, centre toggles the HUD */}
              <Pressable
                onPress={handleTap}
                style={{ flexGrow: 1, paddingHorizontal: hPad, paddingTop: 24, paddingBottom: 24 }}
              >
                {paginatedPages[paginatedIndex] &&
                  renderPage(
                    paginatedPages[paginatedIndex].page,
                    paginatedPages[paginatedIndex].sourceIndex,
                    paginatedPages[paginatedIndex].showChapterHeader,
                    { start: paginatedPages[paginatedIndex].startWord, end: paginatedPages[paginatedIndex].endWord }
                  )}
              </Pressable>
            </ScrollView>
            {isImmersiveMode ? (
              <View style={[styles.pager, styles.pagerMinimal]}>
                <Text style={styles.minimalPageCount}>
                  {paginatedIndex + 1} / {paginatedPages.length}
                </Text>
              </View>
            ) : (
              <View style={styles.pager}>
                <Pressable
                  onPress={() => turnPaginatedPage(paginatedIndex - 1)}
                  accessibilityRole="button"
                  accessibilityLabel="Previous page"
                  accessibilityState={{ disabled: paginatedIndex === 0 }}
                  disabled={paginatedIndex === 0}
                  style={[styles.pagerBtn, paginatedIndex === 0 && { opacity: 0.35 }]}
                >
                  <Icon name="chevron_left" size={22} color={colors.onSurface} />
                  <Text style={styles.pagerText}>Prev</Text>
                </Pressable>
                <Text style={styles.pagerCount}>
                  {paginatedIndex + 1} / {paginatedPages.length}
                </Text>
                <Pressable
                  onPress={() => { if (canFinishFromPager && currentBook) { flushPosition(); void onSetBookFinished?.(currentBook.id, true); } else turnPaginatedPage(paginatedIndex + 1); }}
                  accessibilityRole="button"
                  accessibilityLabel={canFinishFromPager ? 'Finish this book' : 'Next page'}
                  accessibilityState={{ disabled: paginatedIndex >= paginatedPages.length - 1 && !canFinishFromPager }}
                  disabled={paginatedIndex >= paginatedPages.length - 1 && !canFinishFromPager}
                  style={[
                    styles.pagerBtn,
                    paginatedIndex >= paginatedPages.length - 1 && !canFinishFromPager && { opacity: 0.35 },
                  ]}
                >
                  <Text style={styles.pagerText}>{canFinishFromPager ? 'Finish' : 'Next'}</Text>
                  <Icon name="chevron_right" size={22} color={colors.onSurface} />
                </Pressable>
              </View>
            )}
          </View>
        )}
      </View>

      {/* Footer: contents · chapter skip · draggable scrubber */}
      <View style={[styles.footer, { paddingBottom: bottomSpace }]}>
        {isImmersiveMode ? (
          <ProgressBar percent={percent} height={2} style={styles.minimalProgress} />
        ) : (
          <View style={styles.navRow}>
            <Pressable
              onPress={() => setChaptersOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Contents"
              hitSlop={6}
              style={styles.navBtn}
            >
              <Icon name="toc" size={22} color={colors.primary} />
            </Pressable>
            <Pressable
              onPress={goPrevChapter}
              accessibilityRole="button"
              accessibilityLabel={restartChapter ? 'Restart chapter' : 'Previous chapter'}
              disabled={!previousChapterEnabled}
              accessibilityState={{ disabled: !previousChapterEnabled }}
              hitSlop={6}
              style={[styles.navBtn, !previousChapterEnabled && { opacity: 0.35 }]}
            >
              <Icon name="skip_previous" size={22} color={colors.onSurface} />
            </Pressable>
            <View style={{ flex: 1 }}>
              <ScrubBar
                count={scrubCount}
                index={scrubIndex}
                labelFor={scrubLabel}
                onCommit={commitScrub}
                marks={scrubMarks}
              />
            </View>
            <Pressable
              onPress={goNextChapter}
              accessibilityLabel="Next chapter"
              accessibilityRole="button"
              accessibilityState={{ disabled: currentChapterIdx >= chapters.length - 1 }}
              disabled={currentChapterIdx >= chapters.length - 1}
              hitSlop={6}
              style={[styles.navBtn, currentChapterIdx >= chapters.length - 1 && { opacity: 0.35 }]}
            >
              <Icon name="skip_next" size={22} color={colors.onSurface} />
            </Pressable>
          </View>
        )}
        {currentBook && onSetBookFinished && (flowMode !== 'paginated' || isImmersiveMode || isBookFinished(currentBook)) && (pageIndex >= pages.length - 1 || isBookFinished(currentBook)) && <Pressable
          accessibilityRole="button" accessibilityLabel={isBookFinished(currentBook) ? 'Mark book as reading' : 'Finish this book'}
          onPress={() => { scrollSession.current.completionRequested = true; flushPosition(); void onSetBookFinished(currentBook.id, !isBookFinished(currentBook)); }}
          style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.bg }}>
          <Text style={{ color: accent }}>{isBookFinished(currentBook) ? 'Mark as reading' : 'Finish book'}</Text>
        </Pressable>}
        <View style={styles.footerRow}>
          <Text style={styles.footerText}>
            Loc {fmt(page.locNumber)} of {fmt(page.totalLoc)} · {percent}%
          </Text>
          {!isImmersiveMode && settings.displayReadingPace && (
            <View style={styles.paceRow}>
              <Icon name="schedule" size={13} color={colors.muted} />
              <Text style={styles.footerText}>{page.minutesLeftInChapter} min left in chapter</Text>
            </View>
          )}
        </View>
      </View>

      {findOpen && (
        <BookSearchSheet
          key={currentBook.id}
          title={currentBook.title}
          pages={pages}
          onClose={() => setFindOpen(false)}
          onSelect={match => {
            if (!pages[match.sourceIndex] || pages[match.sourceIndex].pageNumber !== match.pageNumber) {
              showToast('This passage is unavailable in this copy. Search again.');
              return;
            }
            setFindOpen(false);
            goToSource(match.sourceIndex, match.wordIndex);
          }}
        />
      )}

      {bookmarksOpen && (
        <BookmarkSheet
          bookmarks={bookBookmarks}
          currentPage={page.pageNumber}
          status={bookmarkStatus}
          saving={bookmarkSaving}
          onClose={() => setBookmarksOpen(false)}
          onRetry={onRetryBookmarks}
          onRemove={onRemoveBookmark}
          onSelect={async (bookmark) => {
            const target = findBookmarkPage(bookmark, pages);
            if (target < 0) {
              showToast('This saved passage is unavailable in this copy');
              return;
            }
            setBookmarksOpen(false);
            if (flowMode === 'single-line') {
              if (!await onUpdateSettings({ readingFlowMode: 'continuous' })) return;
              jumpList(target);
            }
            goToSource(target);
          }}
        />
      )}

      {chaptersOpen && (
        <ChapterSheet
          chapters={chapters}
          currentIndex={currentChapterIdx}
          onClose={() => setChaptersOpen(false)}
          onSelect={(startIndex, wordOffset) => {
            setChaptersOpen(false);
            goToSource(startIndex, wordOffset);
          }}
        />
      )}

      {sheet && (
        <PassageSheet
          text={sheet.full}
          initialSelection={sheet.initial}
          existing={sheet.existing}
          onClose={closeSheet}
          onHighlight={handleHighlight}
          onSaveNote={handleSaveNote}
          onDefine={handleDefine}
          onCopy={handleCopy}
          onDelete={sheet.existing ? handleDelete : undefined}
        />
      )}
    </View>
  );
};

const HudButton: React.FC<{
  icon: React.ComponentProps<typeof Icon>['name'];
  onPress: () => void;
  label: string;
  active?: boolean;
  selected?: boolean;
  expanded?: boolean;
  disabled?: boolean;
}> = ({ icon, onPress, label, active, selected, expanded, disabled }) => {
  const palette = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ selected, expanded, disabled }}
      disabled={disabled}
      hitSlop={4}
      style={[styles.hudBtn, active && { backgroundColor: palette.primaryFixed }, disabled && { opacity: 0.4 }]}
    >
      <Icon name={icon} size={21} color={active ? palette.primary : palette.muted} />
    </Pressable>
  );
};

const createStyles = (colors: Pick<AppPalette, 'onSurface' | 'muted' | 'surfaceContainer' | 'surfaceLow' | 'border' | 'surface' | 'borderMid'>) => StyleSheet.create({
  root: { flex: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 10 },
  emptyTitle: { ...type.headlineSm, color: colors.onSurface, textAlign: 'center' },
  emptyBody: { ...type.bodyMd, color: colors.muted, textAlign: 'center', maxWidth: 300 },

  hud: { zIndex: 20, paddingBottom: 4, gap: 4 },
  hudTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  hudBook: { ...type.labelMd, color: colors.onSurface },
  hudChapter: { ...type.bodySm, color: colors.muted },
  hudActions: { flexDirection: 'row', alignItems: 'center' },
  hudBtn: { width: 48, height: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  hudSlim: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 4,
  },
  flowRow: { flexDirection: 'row', gap: 2 },
  flowTrack: { position: 'absolute', top: 8, bottom: 8, left: 0, right: 0, backgroundColor: colors.surfaceContainer, borderRadius: 8 },
  flowBtn: { minHeight: 48, flex: 1, paddingVertical: 8, justifyContent: 'center' },
  flowFace: { minHeight: 30, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 3, paddingHorizontal: 6, borderRadius: 6 },
  flowText: { ...type.labelMd, fontSize: 12, lineHeight: 18 },
  drawer: {
    backgroundColor: colors.surfaceLow,
    borderRadius: 12,
    padding: 12,
    gap: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  drawerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sizeBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  sizeSmall: { fontFamily: F.serifSemi, fontSize: 15, color: colors.onSurface },
  sizeLarge: { fontFamily: F.serifSemi, fontSize: 24, color: colors.onSurface },
  swatchRow: { flexDirection: 'row', justifyContent: 'space-around' },
  swatch: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: colors.border },
  menu: {
    position: 'absolute',
    right: 0,
    top: 46,
    minWidth: 210,
    backgroundColor: colors.surface,
    borderRadius: 12,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    elevation: 12,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    zIndex: 30,
  },
  menuItem: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  menuText: { ...type.bodyMd, color: colors.onSurface },

  article: {
    flex: 1,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  chapterHead: { alignItems: 'center', marginBottom: 22, gap: 6 },
  chapterNo: { fontFamily: F.sansSemi, fontSize: 11, letterSpacing: 2 },
  chapterTitle: { fontFamily: F.serifMedium, fontSize: 26, lineHeight: 32, textAlign: 'center' },
  rule: { width: 36, height: 2, opacity: 0.4, marginTop: 4 },
  pager: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderMid,
  },
  pagerBtn: { minWidth: 48, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 2, paddingVertical: 6, paddingHorizontal: 8 },
  pagerText: { ...type.labelLg, color: colors.onSurface },
  pagerCount: { ...type.labelMd, color: colors.muted },
  pagerMinimal: { justifyContent: 'center', paddingVertical: 5 },
  minimalPageCount: { ...type.bodySm, color: colors.muted, opacity: 0.7 },

  footer: { paddingTop: 6, gap: 2, zIndex: 10 },
  navRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  navBtn: { width: 48, height: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  minimalProgress: { opacity: 0.55 },
  footerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  paceRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  footerText: { ...type.bodySm, color: colors.muted },
});

// Source blocks use layout-only styles; their ink/accent come from the reader.
const styles = createStyles(defaultColors);
