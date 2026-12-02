import { EPUB_SOURCE_IDS, type EpubSourceId } from './epubSourcePreferences';
import type { CatalogBook } from './catalog';
import type { SourceAvailability } from './discoveryCatalog';
import { withArchiveLock } from './archiveQueue';
interface Storage { storageKey(key: string): string; loadJSONStrict<T>(key: string): Promise<T | null>; saveJSONStrict(key: string, value: unknown): Promise<void> }
interface CheckedBook { book: CatalogBook; source: string; checkedAt: number }
const KEY = 'checkedEditions', DAY = 24 * 60 * 60 * 1000;
function read(value: unknown, now: number): CheckedBook[] {
  if (!Array.isArray(value)) return [];
  return value.filter(entry => entry && Number.isFinite(entry.checkedAt) && entry.checkedAt <= now && now - entry.checkedAt < DAY && typeof entry.book?.id === 'string' && typeof entry.book.title === 'string' && typeof entry.book.author === 'string' && Array.isArray(entry.book.epubEditions) && entry.book.epubEditions.length).slice(-60);
}
export async function checkedBooks(storage: Storage, now = Date.now(), enabled: readonly EpubSourceId[] = EPUB_SOURCE_IDS): Promise<CatalogBook[]> {
  const books = new Map<string, CatalogBook>();
  for (const entry of read(await storage.loadJSONStrict(KEY), now)) {
    if (!enabled.includes(entry.source as EpubSourceId)) continue;
    const editions = entry.book.epubEditions!.filter(edition => edition.source !== 'openlibrary' && enabled.includes(edition.source ?? 'gutenberg'));
    if (!editions.length) continue;
    const old = books.get(entry.book.id); books.set(entry.book.id, { ...entry.book, epubEditions: [...(old?.epubEditions ?? []), ...editions] });
  }
  return [...books.values()];
}
export async function rememberCheckedEditions(storage: Storage, book: CatalogBook, result: SourceAvailability, now = Date.now()): Promise<void> {
  // Google availability depends on a personal key; recheck it live, never retain credential-linked URLs.
  if (result.source === 'google' || result.state === 'error' || result.state === 'key-required') return;
  await withArchiveLock(storage.storageKey(KEY), async () => {
    const previous = read(await storage.loadJSONStrict(KEY), now);
    const next = previous.filter(entry => entry.book.id !== book.id || entry.source !== result.source);
    if (result.editions.length) next.push({ checkedAt: now, source: result.source, book: { ...book, epubEditions: result.editions } });
    await storage.saveJSONStrict(KEY, next.slice(-60));
  });
}
