import { isBookFinished } from './bookStatus';
import type { Book, BookContentPage, Bookmark, HighlightEntry, LexiconEntry } from '../types';
import { sourceAnchorForQuote } from './sourceAnchors';
import { createBookmark } from './bookmarks';

export function readingUpgrade(original: Book, book: Book, pages: BookContentPage[], highlights: HighlightEntry[], vocabulary: LexiconEntry[], bookmarks: Bookmark[]) {
  if (original.documentFingerprint && original.documentFingerprint !== book.documentFingerprint) throw Error('The saved EPUB differs from this book’s edition. Import it separately.');
  book = { ...book, communityKey: original.communityKey, title: `${book.title} · Updated copy` };
  const locate = (quote: string) => {
    if (!quote.trim()) return null;
    const matches: { page: BookContentPage; anchor: NonNullable<ReturnType<typeof sourceAnchorForQuote>> }[] = [];
    for (const page of pages) {
      const first = page.dropCap + page.paragraph1, second = page.paragraph2Lead + page.highlightedText + page.paragraph2Rest;
      const occurrences = [first, second].reduce((count, text) => { let at = text.indexOf(quote); while (at >= 0) { count++; at = text.indexOf(quote, at + 1); } return count; }, 0);
      const anchor = sourceAnchorForQuote(page, quote);
      if (anchor) for (let i = 0; i < occurrences; i++) matches.push({ page, anchor });
      if (matches.length > 1) return null;
    }
    return matches.length === 1 ? matches[0] : null;
  };
  let skipped = 0;
  const mappedHighlights = highlights.filter(item => item.bookId === original.id).flatMap((item, index) => {
    const target = locate(item.text); if (!target) { skipped++; return []; }
    return [{ ...item, id: `${book.id}-h${index}`, bookId: book.id, bookTitle: book.title, page: target.page.pageNumber, loc: target.page.locNumber, chapter: target.page.chapterTitle, anchor: target.anchor }];
  });
  const mappedVocabulary = vocabulary.filter(item => item.bookId === original.id).flatMap((item, index) => {
    const target = locate(item.contextPassage); if (!target) { skipped++; return []; }
    return [{ ...item, id: `${book.id}-v${index}`, bookId: book.id, page: target.page.pageNumber, chapter: target.page.chapterTitle, anchor: target.anchor }];
  });
  const bookmarkPages = new Set<number>();
  const mappedBookmarks = bookmarks.filter(item => item.bookId === original.id).flatMap(item => {
    const target = locate(item.excerpt); if (!target) { skipped++; return []; }
    if (bookmarkPages.has(target.page.pageNumber)) { skipped++; return []; }
    bookmarkPages.add(target.page.pageNumber);
    return [{ ...createBookmark(book.id, target.page), anchor: target.anchor, excerpt: item.excerpt, createdAt: item.createdAt }];
  });
  return { book: { ...book, readingCopyOf: original.readingCopyOf || original.id, isFinished: isBookFinished(original), progressPercent: isBookFinished(original) ? 100 : 0, completedAt: original.completedAt }, pages, highlights: mappedHighlights, vocabulary: mappedVocabulary, bookmarks: mappedBookmarks, skipped };
}
export type ReadingUpgrade = ReturnType<typeof readingUpgrade>;
