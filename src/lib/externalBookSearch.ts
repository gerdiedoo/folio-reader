export const DEFAULT_ARCHIVE_ADDRESS = 'https://annasarchive.io';
export const ARCHIVE_ADDRESSES = [DEFAULT_ARCHIVE_ADDRESS, 'https://annas-archive.org'] as const;
export function archiveAddress(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 2000) throw Error('Enter the site’s HTTPS address.');
  let url: URL;
  try { url = new URL(/^[a-z][a-z\d+.-]*:/i.test(value.trim()) ? value.trim() : `https://${value.trim()}`); }
  catch { throw Error('Enter a valid HTTPS site address.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || !url.hostname.includes('.'))
    throw Error('Use the site’s base HTTPS address, without a search path, query, or sign-in details.');
  return url.origin;
}
export interface ArchiveAddressStorage { loadJSONStrict<T>(key: string): Promise<T | null>; saveJSONStrict(key: string, value: unknown): Promise<void> }
export function createArchiveAddressStore(storage: ArchiveAddressStorage) {
  const key = 'externalBookSearchAddress';
  return {
    async load() { const saved = await storage.loadJSONStrict<unknown>(key); return saved === null ? DEFAULT_ARCHIVE_ADDRESS : archiveAddress(saved); },
    async save(value: string) { const address = archiveAddress(value); await storage.saveJSONStrict(key, address);
      if (await storage.loadJSONStrict(key) !== address) throw Error('The saved address could not be confirmed. Retry.'); return address; },
  };
}
export function annaArchiveSearchUrl(book: { title: string; author: string }, address = DEFAULT_ARCHIVE_ADDRESS): string {
  const title = book.title.replace(/\s+/g, ' ').trim();
  if (!title) throw Error('This book needs a title before searching.');
  const value = book.author.replace(/\s+/g, ' ').trim();
  const author = /^unknown(?: author)?$/i.test(value) ? '' : value;
  const query = [...[title, author].filter(Boolean).join(' ')].slice(0, 400).join('');
  return `${archiveAddress(address)}/search?q=${encodeURIComponent(query)}`;
}
