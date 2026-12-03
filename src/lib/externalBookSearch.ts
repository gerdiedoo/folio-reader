import { parse } from 'node-html-parser';
import { catalogRequest } from './catalogRequest';

export const ARCHIVE_DIRECTORY_URL = 'https://open-slum.org/';
const LEGACY_PRESETS = ['https://annasarchive.io', 'https://annas-archive.org'];
export function archiveAddress(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 2000) throw Error('Enter the site’s HTTPS address.');
  let url: URL;
  try { url = new URL(/^[a-z][a-z\d+.-]*:/i.test(value.trim()) ? value.trim() : `https://${value.trim()}`); }
  catch { throw Error('Enter a valid HTTPS site address.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || !url.hostname.includes('.'))
    throw Error('Use the site’s base HTTPS address, without a search path, query, or sign-in details.');
  return url.origin;
}
export interface ArchiveAddresses { version: 1; addresses: string[]; selected: string | null }
export const emptyArchiveAddresses = (): ArchiveAddresses => ({ version: 1, addresses: [], selected: null });
export function archiveAddresses(value: unknown): ArchiveAddresses {
  const saved = value as ArchiveAddresses;
  if (!saved || saved.version !== 1 || !Array.isArray(saved.addresses) || !(saved.selected === null || typeof saved.selected === 'string')) throw Error('Saved search addresses could not be read. Retry loading them.');
  const addresses = [...new Set(saved.addresses.map(archiveAddress))];
  const selected = saved.selected === null ? null : archiveAddress(saved.selected);
  if (selected !== null && !addresses.includes(selected)) throw Error('The selected address is missing from your saved addresses. Retry loading them.');
  return { version: 1, addresses, selected };
}
export interface ArchiveAddressStorage { loadJSONStrict<T>(key: string): Promise<T | null>; saveJSONStrict(key: string, value: unknown): Promise<void> }
const writes = new WeakMap<ArchiveAddressStorage, Promise<unknown>>();
export function createArchiveAddressStore(storage: ArchiveAddressStorage) {
  const key = 'externalBookSearchAddresses';
  const load = async (): Promise<ArchiveAddresses> => {
    const saved = await storage.loadJSONStrict(key);
    if (saved !== null) return archiveAddresses(saved);
    const legacy = await storage.loadJSONStrict('externalBookSearchAddress');
    if (legacy === null) return emptyArchiveAddresses();
    const address = archiveAddress(legacy);
    // Retain a previously entered custom address, removing the two old presets.
    return LEGACY_PRESETS.includes(address) ? emptyArchiveAddresses() : { version: 1, addresses: [address], selected: address };
  };
  const change = (update: (current: ArchiveAddresses) => ArchiveAddresses) => {
    const work = (writes.get(storage) ?? Promise.resolve()).catch(() => undefined).then(async () => {
      const next = archiveAddresses(update(await load()));
      await storage.saveJSONStrict(key, next);
      const raw = await storage.loadJSONStrict(key);
      if (raw === null) throw Error('The address change could not be confirmed. Retry loading your addresses.');
      const saved = archiveAddresses(raw);
      if (JSON.stringify(saved) !== JSON.stringify(next)) throw Error('The address change could not be confirmed. Retry loading your addresses.');
      return saved;
    });
    writes.set(storage, work);
    void work.finally(() => { if (writes.get(storage) === work) writes.delete(storage); }).catch(() => {});
    return work;
  };
  return {
    load,
    save(value: string) { const address = archiveAddress(value); return change(current => ({ ...current, addresses: [...new Set([...current.addresses, address])], selected: address })); },
    select(value: string) { const address = archiveAddress(value); return change(current => { if (!current.addresses.includes(address)) throw Error('This address is no longer saved. Reload your addresses.'); return { ...current, selected: address }; }); },
    remove(value: string) { const address = archiveAddress(value); return change(current => ({ ...current, addresses: current.addresses.filter(site => site !== address), selected: current.selected === address ? null : current.selected })); },
  };
}

/** Read links, never execute the directory's HTML or guess alternative domains. */
export function parseArchiveDirectory(html: string): string[] {
  if (typeof html !== 'string' || html.length > 2 * 1024 * 1024) throw Error('The address directory could not be read. Open it in your browser.');
  const document = parse(html);
  const links = document.querySelectorAll('a[href]').map(node => node.getAttribute('href') ?? '');
  // Also support sites that embed their link data in server-rendered JSON.
  links.push(...(html.replace(/\\\//g, '/').match(/https:\/\/[^\s"'<>\\]+/gi) ?? []));
  document.querySelectorAll('script, style').forEach(node => node.remove());
  const visibleDomains = document.structuredText.match(/(?:www\.)?annas-?archive\.[a-z]{2,24}(?![a-z\d.-])/gi) ?? [];
  links.push(...visibleDomains.map(host => `https://${host}`));
  const addresses = new Set<string>();
  for (const href of links) {
    try {
      const url = new URL(href, ARCHIVE_DIRECTORY_URL);
      if (url.protocol !== 'https:' || url.username || url.password || !/^(?:www\.)?annas-?archive\.[a-z]{2,24}$/i.test(url.hostname)) continue;
      addresses.add(archiveAddress(url.origin));
    } catch { /* Ignore unrelated or malformed directory links. */ }
  }
  if (!addresses.size) throw Error('No Anna’s Archive HTTPS links could be read from open-slum.org. Open the directory in your browser and paste an address below.');
  return [...addresses].slice(0, 20);
}
export async function findArchiveAddresses(signal?: AbortSignal): Promise<string[]> {
  const html = await catalogRequest(ARCHIVE_DIRECTORY_URL, 'text', signal, 1, 12000);
  if (signal?.aborted) throw Error('Address lookup cancelled.');
  return parseArchiveDirectory(html as string);
}
export function annaArchiveSearchUrl(book: { title: string; author: string }, address: string): string {
  const title = book.title.replace(/\s+/g, ' ').trim();
  if (!title) throw Error('This book needs a title before searching.');
  const value = book.author.replace(/\s+/g, ' ').trim();
  const author = /^unknown(?: author)?$/i.test(value) ? '' : value;
  const query = [...[title, author].filter(Boolean).join(' ')].slice(0, 400).join('');
  return `${archiveAddress(address)}/search?q=${encodeURIComponent(query)}`;
}
