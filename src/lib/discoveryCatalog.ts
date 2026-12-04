import { browseLanguage, languageMatches } from './browseFilters';
import type { DiscoverySort } from './openLibraryMetadata';
import type { CatalogBook, CatalogPage, CatalogSource, CatalogSort } from './catalog';
import type { CatalogAccess } from './extraCatalog';
import { catalogCancelled, CatalogError } from './catalogRequest';
import { discoveryLandingUrl, discoveryMatchUrl, discoverySearchUrl, discoveryWorkDetails, isDiscoveryLanding, matchingDiscoveryWork, mergeDiscoveryBooks, parseDiscoveryLanding, parseDiscoveryPage } from './openLibraryMetadata';
import { requestOpenLibrary, type OpenLibraryRequestOptions } from './openLibraryRequest';
import type { DiscoveryPageCache } from './discoveryPageCache';

export type DiscoveryFilter = 'all' | Exclude<CatalogSource, 'openlibrary'>;
export interface SourceAvailability {
  source: Exclude<CatalogSource, 'openlibrary'>;
  state: 'available' | 'not-found' | 'error' | 'key-required';
  editions: CatalogBook[];
  message?: string;
}
interface Dependencies {
  search(opts: { source?: CatalogSource; query?: string; topic?: string; page?: number; sort?: CatalogSort; language?: string; googleBooksKey?: string | null }, signal?: AbortSignal): Promise<CatalogPage>;
  details(book: CatalogBook, signal?: AbortSignal, access?: CatalogAccess): Promise<CatalogBook>;
  links(book: CatalogBook, signal?: AbortSignal, access?: CatalogAccess): Promise<string[]>;
  metadata?: (url: string, signal?: AbortSignal, options?: OpenLibraryRequestOptions) => Promise<unknown>;
}

const metadataOutage = (error: unknown) => !(error instanceof Error && error.name === 'AbortError') &&
  (!(error instanceof CatalogError) || ['timeout', 'network', 'rate', 'invalid'].includes(error.kind) ||
    error.kind === 'service' && (error.status ?? 0) >= 500);

export function createDiscoveryCatalog(deps: Dependencies, clock = Date.now) {
  const requestMetadata = deps.metadata ?? requestOpenLibrary;
  let metadataUnavailableUntil = 0;
  const metadata = async (url: string, signal?: AbortSignal, options?: OpenLibraryRequestOptions) => {
    try {
      const value = await requestMetadata(url, signal, options);
      if (signal?.aborted) throw catalogCancelled();
      metadataUnavailableUntil = 0;
      return value;
    } catch (error) {
      if (!signal?.aborted && metadataOutage(error)) metadataUnavailableUntil = clock() + 60000;
      throw error;
    }
  };
  return {
    async search(opts: { source?: DiscoveryFilter; query?: string; topic?: string; page?: number; sort?: DiscoverySort; language?: string; trendingPeriod?: 'now' | 'daily'; googleBooksKey?: string | null; cache?: DiscoveryPageCache; onCached?: (page: CatalogPage) => void }, signal?: AbortSignal): Promise<CatalogPage> {
      if (signal?.aborted) throw catalogCancelled();
      const page = Number.isSafeInteger(opts.page) && opts.page! > 0 ? opts.page! : 1;
      const language = browseLanguage(opts.language ?? 'any');
      if (!opts.source || opts.source === 'all') {
        const landing = isDiscoveryLanding(opts.query ?? '', opts.topic ?? '', opts.sort);
        const requestedPeriod = opts.trendingPeriod === 'daily' ? 'daily' : 'now';
        const url = landing ? discoveryLandingUrl(page, requestedPeriod) : discoverySearchUrl(opts.query ?? '', opts.topic ?? '', page, opts.sort, language);
        const saved = await opts.cache?.read(url, language).catch(() => undefined);
        if (signal?.aborted) throw catalogCancelled();
        if (saved) opts.onCached?.({ ...saved.page, noticeKind: 'info', notice: 'Showing saved Open Library results while checking for updates…' });
        try {
          let parsed: CatalogPage;
          let period: 'now' | 'daily' = requestedPeriod;
          const readPage = async (address: string): Promise<CatalogPage> => {
            const value = await metadata(address, signal, landing ? { timeoutMs: 10000, attempts: 1 } : undefined);
            if (signal?.aborted) throw catalogCancelled();
            return landing ? parseDiscoveryLanding(value) : parseDiscoveryPage(value, page);
          };
          try { parsed = await readPage(url); }
          catch (error) {
            if (signal?.aborted) throw catalogCancelled();
            // One independent feed after a recent-feed outage; never retry rate
            // limits, mix periods on later pages, or run a match-all search.
            const recoverable = error instanceof CatalogError &&
              (['timeout', 'network', 'invalid', 'unavailable'].includes(error.kind) || error.kind === 'service' && (error.status === 422 || (error.status ?? 0) >= 500));
            if (!landing || requestedPeriod === 'daily' || saved || !recoverable) throw error;
            period = 'daily';
            parsed = await readPage(discoveryLandingUrl(page, period));
          }
          if (landing) parsed = { ...parsed, trendingPeriod: period,
            ...(period === 'daily' ? { noticeKind: 'recovery', notice: 'The recent feed is unavailable. Showing daily trending books; retry to check the recent feed again.' } : {}) };
          // Trending is a small feed, not a language-filtered search endpoint.
          // Filter its real page and retain its cursor so Load more can continue.
          const result = landing && language !== 'any' ? { ...parsed, books: parsed.books.filter(book => languageMatches(book, language)) } : parsed;
          void opts.cache?.write(url, result, language).catch(() => undefined);
          return result;
        } catch (error) {
          if (signal?.aborted) throw catalogCancelled();
          if (metadataOutage(error)) metadataUnavailableUntil = clock() + 60000;
          if (saved) return { ...saved.page, noticeKind: 'recovery', notice: `Open Library could not refresh these results. Showing saved books from ${new Date(saved.savedAt).toLocaleDateString()}. Retry to check for updates.` };
          throw error;
        }
      }
      const provider = await deps.search({ ...opts, sort: opts.sort === 'most-popular' ? 'popular' : opts.sort, language, source: opts.source, page }, signal);
      if (signal?.aborted) throw catalogCancelled();
      const matches: CatalogBook[] = [];
      const skipMetadata = clock() < metadataUnavailableUntil;
      let metadataFailed = skipMetadata;
      // Batch metadata matching instead of one Open Library request per thumbnail.
      for (let index = 0; !skipMetadata && index < provider.books.length; index += 8) {
        if (signal?.aborted) throw catalogCancelled();
        try { matches.push(...parseDiscoveryPage(await metadata(discoveryMatchUrl(provider.books.slice(index, index + 8)), signal, { timeoutMs: 6000, attempts: 1 })).books); }
        catch (error) { if (signal?.aborted) throw catalogCancelled(); if (metadataOutage(error)) metadataUnavailableUntil = clock() + 60000; metadataFailed = true; break; }
      }
      const books = provider.books.map(edition => {
        const work = matches.find(book => matchingDiscoveryWork(book, edition));
        return { ...(work ?? { ...edition, coverUrl: '', catalogKind: 'work' as const }), epubEditions: [edition] };
      });
      return { ...provider, books: mergeDiscoveryBooks([], books), total: null,
        noticeKind: metadataFailed || provider.notice && provider.noticeKind !== 'info' ? 'recovery' : 'info',
        notice: [provider.notice, metadataFailed ? 'Open Library is unavailable. Browsing this source directly with typography covers.' : '', 'Books listed by this EPUB source. Availability is checked in book details.'].filter(Boolean).join(' ') };
    },
    async details(book: CatalogBook, signal?: AbortSignal, access: CatalogAccess = {}): Promise<CatalogBook> {
      if (signal?.aborted) throw catalogCancelled();
      if (book.openLibraryWorkId && /^OL\d+W$/.test(book.openLibraryWorkId)) {
        const value = await metadata(`https://openlibrary.org/works/${book.openLibraryWorkId}.json`, signal);
        if (signal?.aborted) throw catalogCancelled();
        return discoveryWorkDetails(value, book);
      }
      // Source-only matches stay usable if Open Library has no corresponding work.
      if (book.epubEditions?.length) {
        const details = await deps.details(book.epubEditions[0], signal, access);
        if (signal?.aborted) throw catalogCancelled();
        return { ...book, description: details.description, subjects: details.subjects, languages: details.languages };
      }
      throw new CatalogError('invalid');
    },
    async checkSource(book: CatalogBook, source: SourceAvailability['source'], signal?: AbortSignal, access: CatalogAccess = {}, options: { pages?: number } = {}): Promise<SourceAvailability> {
      if (signal?.aborted) throw catalogCancelled();
      if (source === 'google' && !access.googleBooksKey) return { source, state: 'key-required', editions: [] };
      let candidates = (book.epubEditions ?? []).filter(edition => edition.source === source);
      if (source === 'archive' && book.archiveIds?.length) candidates = [...candidates, ...book.archiveIds.map(id => ({ ...book, id: `archive-${id}`, source: 'archive' as const, catalogKind: undefined, epubEditions: undefined, detailUrl: `https://archive.org/metadata/${encodeURIComponent(id)}` }))];
      try {
        if (!candidates.length) {
          for (let page = 1; page <= Math.max(1, Math.min(3, options.pages ?? 1)); page++) {
            const found = await deps.search({ source, query: book.title.slice(0, 160), page, googleBooksKey: access.googleBooksKey }, signal);
            if (signal?.aborted) throw catalogCancelled();
            candidates.push(...found.books.filter(edition => matchingDiscoveryWork(book, edition)));
            if (!candidates.length && found.notice && found.noticeKind !== 'info') return { source, state: 'error', editions: [], message: found.notice };
            if (!found.hasMore || candidates.length >= 3) break;
          }
        }
        const unique = [...new Map(candidates.map(edition => [edition.id, edition])).values()].slice(0, 3);
        const editions: CatalogBook[] = [];
        let lastError: unknown;
        for (const candidate of unique) {
          try {
            const details = await deps.details(candidate, signal, access);
            if (signal?.aborted) throw catalogCancelled();
            if (details.id !== candidate.id || !matchingDiscoveryWork(book, details)) continue;
            if ((await deps.links(details, signal, access)).length) editions.push(details);
          } catch (error) {
            if (signal?.aborted) throw catalogCancelled();
            if (!(error instanceof CatalogError) || error.kind !== 'unavailable') lastError = error;
          }
        }
        if (signal?.aborted) throw catalogCancelled();
        if (editions.length) return { source, state: 'available', editions, message: lastError ? 'Some other editions could not be checked.' : undefined };
        if (lastError) throw lastError;
        return { source, state: 'not-found', editions: [] };
      } catch (error) {
        if (signal?.aborted) throw catalogCancelled();
        return { source, state: 'error', editions: [], message: error instanceof Error ? error.message : 'This source could not be checked.' };
      }
    },
  };
}
