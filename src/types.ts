export type TabType = 'library' | 'reading' | 'notebook' | 'profile' | 'settings';

export type PaperTheme = 'parchment' | 'white' | 'sepia' | 'charcoal';
export type Typeface = 'Literata' | 'EB Garamond' | 'Manrope' | 'System Serif' | 'System Sans';
export type LineSpacing = 'compact' | 'standard' | 'loose';
export type CoverTint = 'parchment' | 'terracotta' | 'slate' | 'sage';
export type Margins = 'narrow' | 'regular' | 'wide';

export type ReadingFlowMode = 'paginated' | 'continuous' | 'single-line';

export type HighlightColorName =
  | 'Amber Crayon'
  | 'Terracotta Ink'
  | 'Sage Pencil'
  | 'Lavender Quill';

export interface ReadingSettings {
  theme: PaperTheme;
  font: Typeface;
  fontSizeStep: number; // 1 to 8, default 4
  lineSpacing: LineSpacing;
  margins: Margins;
  /** Legacy storage field; publisher layout is not implemented and this stays false. */
  usePublisherDefaults: boolean;
  displayReadingPace: boolean;
  showTodayReading?: boolean;
  showContinueReading?: boolean;
  defaultCoverStyle?: 'image' | 'typographic';
  readingFlowMode?: ReadingFlowMode;
  wpm?: number;
}

/** Device-local resume information, anchored to imported source text. */
export interface SourceAnchor {
  version: 1;
  edition: string;
  href: string;
  /** Path to the first source text node in a reading block. No filesystem access. */
  path: string;
  wordOffset?: number;
}
export interface ReadingPosition {
  pageNumber: number;
  /** Zero-based word ordinal within this source passage, independent of display pages. */
  wordOffset?: number;
  scroll?: { offset: number; layout: string; sourcePaths?: string[] };
  anchor?: SourceAnchor;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  coverUrl: string;
  coverStyle?: 'image' | 'typographic';
  coverTint?: CoverTint;
  progressPercent: number;
  currentPage: number;
  readingPosition?: ReadingPosition;
  totalPages: number;
  minutesLeft: number;
  currentChapter: string;
  lastOpened: string;
  isFinished?: boolean;
  contentVersion?: number;
  readingCopyOf?: string;
  addedAt?: string;
  completedAt?: string;
  isDownloaded?: boolean;
  isWantToRead?: boolean;
  totalLoc?: number;
  currentLoc?: number;
  coverAlt: string;
  genres?: string[];
  annotation?: string;
  documentLanguage?: string;
  documentIdentifier?: string;
  documentFingerprint?: string;
  communityKey?: string;
  fileFormat?: string;
  fileSizeBytes?: number;
  fileLocation?: string;
}

export interface HighlightEntry {
  id: string;
  bookId: string;
  bookTitle: string;
  chapter: string;
  page: number;
  loc?: number;
  colorName: HighlightColorName;
  colorHex: string;
  text: string;
  note?: string;
  dateAdded: string;
  anchor?: SourceAnchor;
}

export interface LexiconEntry {
  id: string;
  bookId: string;
  word: string;
  phonetic: string;
  partOfSpeech: string;
  definition: string;
  contextPassage: string;
  chapter: string;
  masteryLevel: number; // 1 to 5
  reviewedAt?: string;
  nextReviewAt?: string;
  reviewIntervalDays?: number;
  reviewCount?: number;
  page?: number;
  anchor?: SourceAnchor;
}

export interface ReadingGoal {
  counterDay?: string;
  lastReadDay?: string;
  minutesReadToday: number;
  dailyTargetMinutes: number;
  streakDays: number;
  booksFinishedYear: number;
  yearTargetBooks: number;
}

export interface BookSection {
  version: 1;
  id: string;
  title: string;
  depth: number;
}

export interface BookContentPage {
  /** Original-book navigation, independent of Folio's two-block reading passages. */
  section?: BookSection;
  sectionStarts?: { block: 0 | 1; section: BookSection }[];
  rich?: (RichBlock | null)[];
  source?: { version: 1; edition: string; href: string; paths: string[] };
  chapterTitle: string;
  chapterNumber: string;
  folioNumber: string;
  dropCap: string;
  paragraph1: string;
  paragraph2Lead: string;
  highlightedText: string;
  paragraph2Rest: string;
  pageNumber: number;
  totalBookPages: number;
  locNumber: number;
  totalLoc: number;
  minutesLeftInChapter: number;
}

export interface InlineRun {
  text: string;
  strong?: boolean;
  emphasis?: boolean;
  code?: boolean;
  strike?: boolean;
  underline?: boolean;
  superscript?: boolean;
  subscript?: boolean;
  href?: string;
}
export interface RichBlock {
  version: 1;
  kind: 'paragraph' | 'heading' | 'list-item' | 'quote' | 'code' | 'caption' | 'image' | 'table';
  text: string;
  runs: InlineRun[];
  targets: string[];
  level?: number;
  marker?: string;
  quoteDepth?: number;
  image?: { uri?: string; svg?: string; alt: string; width?: number; height?: number };
  table?: { caption: string; rows: { text: string; runs: InlineRun[]; header: boolean }[][] };
}

export interface UserProfile {
  id: string;
  email?: string;
  fullName?: string;
  avatarUrl?: string;
}

/** A local bookmark anchored to an imported passage, independent of display pagination. */
export interface Bookmark {
  id: string;
  bookId: string;
  pageNumber: number;
  locNumber: number;
  chapterTitle: string;
  excerpt: string;
  createdAt: string;
  anchor?: SourceAnchor;
}
