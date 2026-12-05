import type { Book } from '../types';
import type { CatalogBook } from './catalog';

export interface SharedBook { book_key: string; title: string; author: string }

export function catalogCommunityKey(book: CatalogBook): string {
  return book.discoveryWorkId || book.id;
}

// This projection is the only book data sent to the community tables.
export function sharedBook(book: Book | CatalogBook, added?: Record<string, string>): SharedBook {
  const legacyKeys = added ? Object.keys(added).filter(id => added[id] === book.id || ('readingCopyOf' in book && added[id] === book.readingCopyOf)) : [];
  const catalogKey = legacyKeys.find(id => /^openlibrary-OL\d+W$/.test(id)) ?? legacyKeys[0];
  const key = 'epubUrl' in book ? catalogCommunityKey(book)
    : book.communityKey || catalogKey || (book.documentFingerprint ? 'epub-' + book.documentFingerprint : book.readingCopyOf || book.id);
  return { book_key: key, title: Array.from(book.title.trim()).slice(0, 500).join(''),
    author: Array.from(book.author.trim()).slice(0, 500).join('') };
}
