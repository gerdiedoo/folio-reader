import type { BackupSnapshot } from './portableBackup';

export interface BackupItem { id: string; title: string; pages: number; original: number; artwork: number }
export function planBackup(items: BackupItem[], originals: boolean, excluded: Set<string>) {
  const selected = items.filter(item => !excluded.has(item.id));
  const unavailable = selected.filter(item => !item.pages);
  const missing = selected.filter(item => !item.original);
  const bytes = selected.reduce((n, item) => n + item.pages + item.artwork + (originals ? item.original : 0), 0);
  const large = originals ? selected.filter(item => item.original > 48 * 1024 * 1024) : [];
  const blocked = selected.length > 350 || bytes >= 96 * 1024 * 1024 || !!large.length || (!!items.length && !selected.length);
  return { selected, unavailable, missing, bytes, large, blocked };
}

export function selectBackupBooks(snapshot: BackupSnapshot, ids?: string[]): BackupSnapshot {
  if (!ids) return snapshot;
  const chosen = new Set(ids);
  const books = snapshot.books.filter(item => chosen.has(item.id));
  if (!books.length || books.length !== ids.length) throw Error('The selection changed. Review the books and try again.');
  const keep = (item: { bookId: string }) => chosen.has(item.bookId);
  return { ...snapshot, books, highlights: snapshot.highlights.filter(keep),
    bookmarks: snapshot.bookmarks.filter(keep), lexicon: snapshot.lexicon.filter(keep) };
}
