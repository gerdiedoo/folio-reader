import type { Book } from '../types';

export function isBookFinished(book: Book): boolean {
  if (book.isFinished === true) return true;
  // Older local and cloud clients displayed 100% with a missing or false flag.
  // Explicitly returning to Reading always lowers progress below 100%.
  return book.totalPages > 0 && book.currentPage >= book.totalPages && book.progressPercent === 100;
}
export function finishBook(book: Book, finished: boolean, at = new Date().toISOString()): Book {
  return { ...book, isFinished: finished, completedAt: finished ? book.completedAt || at : undefined,
    ...(finished ? { progressPercent: 100, minutesLeft: 0 } : { progressPercent: Math.min(99, book.progressPercent) }) };
}
export function bookActivityDate(book: Book): number {
  return Math.max(...[book.addedAt, book.lastOpened, book.completedAt].map(value => {
    const time = value ? Date.parse(value) : NaN; return Number.isFinite(time) ? time : 0;
  }));
}
export function finishedThisYear(books: Book[], at = new Date()): number {
  const byId = new Map(books.map(book => [book.id, book])), finished = new Set<string>();
  for (const book of books) {
    const date = book.completedAt || book.lastOpened;
    if (!isBookFinished(book) || !date || new Date(date).getFullYear() !== at.getFullYear()) continue;
    const original = book.readingCopyOf ? byId.get(book.readingCopyOf) : undefined;
    finished.add(original?.documentFingerprint || original?.id || book.readingCopyOf || book.documentFingerprint || book.id);
  }
  return finished.size;
}
