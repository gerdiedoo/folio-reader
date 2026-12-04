import { catalogCommunityKey } from './communityBooks';
import type { Book, BookContentPage } from '../types';
import type { CatalogBook } from './catalog';
export interface DownloadJob { id: string; item: CatalogBook; state: 'queued' | 'downloading' | 'preparing' | 'error' | 'added'; progress: number; bookId?: string; error?: string }
interface Dependencies {
  load(): Promise<unknown>; save(jobs: DownloadJob[]): Promise<void>;
  assertReady?(): Promise<void>;
  download(item: CatalogBook, progress: (value: number) => void, signal: AbortSignal): Promise<string>;
  parse(uri: string, name: string): Promise<{ book: Book; pages: BookContentPage[] }>;
  commit(book: Book, pages: BookContentPage[]): Promise<void>;
  remember(item: CatalogBook, bookId: string): Promise<void>;
  hasBook(id: string): boolean | Promise<boolean>;
  clean(uri: string): void;
  discard(book: Book): void;
}
const states = ['queued','downloading','preparing','error','added'];
const sources = ['gutenberg','standard','archive','google','oapen','doab','wikisource','feedbooks','openlibrary'];
function safeItem(item: CatalogBook): CatalogBook {
  const allowed = new Set(['id','source','title','author','authors','coverUrl','epubUrl','detailUrl','downloads','subjects','description','languages','catalogKind','openLibraryWorkId','publicationYear','editionCount','discoveryWorkId','useDiscoveryCover','sourceRecordId','archiveIds','exportTitle']);
  const copy = Object.fromEntries(Object.entries(item).filter(([key]) => allowed.has(key))) as unknown as CatalogBook;
  copy.title = copy.title.slice(0, 2000); copy.author = copy.author.slice(0, 2000);
  if (copy.description) copy.description = copy.description.slice(0, 32000);
  copy.subjects = (copy.subjects ?? []).slice(0, 40);
  for (const key of ['epubUrl','detailUrl','coverUrl'] as const) {
    const value = copy[key];
    if (value) { try { const url = new URL(value); if (url.protocol !== 'https:' || [...url.searchParams.keys()].some(name => /key|token|secret|signature/i.test(name))) copy[key] = ''; } catch { copy[key] = ''; } }
  }
  delete copy.epubEditions;
  return copy;
}
export function readDownloadJobs(value: unknown): DownloadJob[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value) || value.length > 100) throw Error('Saved downloads could not be read. Existing jobs have been kept.');
  const seen = new Set<string>();
  return value.map(job => {
    if (!job || typeof job.id !== 'string' || seen.has(job.id) || !states.includes(job.state) || !job.item || typeof job.item.id !== 'string' || typeof job.item.title !== 'string' || typeof job.item.author !== 'string' || !sources.includes(job.item.source ?? 'gutenberg') || job.bookId !== undefined && typeof job.bookId !== 'string') throw Error('Saved downloads could not be read.');
    seen.add(job.id);
    return { ...job, item: safeItem(job.item), progress: 0, state: ['downloading','preparing'].includes(job.state) ? 'queued' : job.state };
  });
}
/** One account-scoped durable queue; transfer lifetime is independent of Browse. */
export function createBookDownloads(deps: Dependencies) {
  let jobs: DownloadJob[] = [], stopped = true, running = false, loaded = false, controller: AbortController | undefined;
  let generation = 0, idle = Promise.resolve(), resolveIdle = () => {};
  let writes = Promise.resolve(), observer = (_jobs: DownloadJob[]) => {};
  const emit = () => { if (!stopped) observer(jobs.map(job => ({ ...job }))); };
  const mutate = (change: (current: DownloadJob[]) => DownloadJob[]) => {
    const operation = writes.catch(() => {}).then(async () => {
      const next = change(jobs);
      await deps.save(next.map(job => ({ ...job, progress: 0 })));
      jobs = next; emit();
    });
    writes = operation; return operation;
  };
  const patch = (id: string, value: Partial<DownloadJob>) => mutate(current => current.map(job => job.id === id ? { ...job, ...value } : job));
  const pump = async () => {
    if (stopped || running || !loaded) return;
    const job = jobs.find(item => item.state === 'queued');
    if (!job) return;
    running = true; idle = new Promise<void>(resolve => { resolveIdle = resolve; }); const ctrl = new AbortController(); controller = ctrl;
    let uri: string | undefined, parsed: Book | undefined, committing = false, committed = false;
    try {
      if (job.bookId && await deps.hasBook(job.bookId)) {
        await deps.remember(job.item, job.bookId); await patch(job.id, { state: 'added', error: undefined }); return;
      }
      await deps.assertReady?.();
      await patch(job.id, { state: 'downloading', error: undefined });
      if (stopped) return;
      if (ctrl.signal.aborted) throw Error('Download cancelled.');
      uri = await deps.download(job.item, value => { if (!stopped && !ctrl.signal.aborted) { jobs = jobs.map(item => item.id === job.id ? { ...item, progress: value } : item); emit(); } }, ctrl.signal);
      if (stopped) return;
      if (ctrl.signal.aborted) throw Error('Download cancelled.');
      await patch(job.id, { state: 'preparing', progress: 100 });
      if (stopped) return;
      if (ctrl.signal.aborted) throw Error('Download cancelled.');
      const result = await deps.parse(uri, `${job.item.title}.epub`); parsed = result.book;
      if (stopped) { deps.discard(parsed); return; }
      if (ctrl.signal.aborted) throw Error('Download cancelled.');
      if (job.item.coverUrl && (job.item.useDiscoveryCover || !parsed.coverUrl)) parsed.coverUrl = job.item.coverUrl;
      if (!parsed.annotation && job.item.description) parsed.annotation = job.item.description;
      parsed.communityKey = catalogCommunityKey(job.item);
      parsed.coverStyle = job.item.useDiscoveryCover && !job.item.coverUrl ? 'typographic' : 'image';
      await patch(job.id, { bookId: parsed.id });
      if (stopped) { deps.discard(parsed); return; }
      if (ctrl.signal.aborted) throw Error('Download cancelled.');
      committing = true; await deps.commit(parsed, result.pages); committed = true;
      if (stopped) return;
      // The book is saved even when optional catalog bookkeeping fails.
      try { await deps.remember(job.item, parsed.id); } catch { /* Queue's bookId also identifies the saved copy. */ }
      if (stopped) return;
      await patch(job.id, { state: 'added', progress: 100, error: undefined });
    } catch (error) {
      if (parsed && !committing) deps.discard(parsed);
      if (!stopped) await patch(job.id, { state: 'error', error: committed ? 'Book saved in Library. Retry to refresh its download status.' : ctrl.signal.aborted ? 'Download cancelled. Retry when ready.' : error instanceof Error ? error.message : 'Could not download this book. Try again.' }).catch(() => { jobs = jobs.map(item => item.id === job.id ? { ...item, state: 'error', error: committed ? 'Book saved in Library. Download status could not be saved; reopen to check.' : 'Download status could not be saved. Reopen Library before retrying.' } : item); emit(); });
    } finally {
      if (uri) deps.clean(uri);
      running = false; controller = undefined; resolveIdle();
      if (!stopped) void pump();
    }
  };
  return {
    async start(onChange: (jobs: DownloadJob[]) => void) {
      if (!stopped && loaded) { observer = onChange; emit(); return; }
      const request = ++generation;
      await idle; await writes.catch(() => {});
      if (request !== generation) return;
      observer = onChange; stopped = false; loaded = false;
      const saved = readDownloadJobs(await deps.load());
      if (stopped || request !== generation) return;
      for (const job of saved) if (job.state !== 'added' && job.bookId && await deps.hasBook(job.bookId)) job.state = 'queued';
      if (stopped || request !== generation) return;
      jobs = saved; loaded = true;
      emit(); void pump();
    },
    stop() { stopped = true; generation++; controller?.abort(); },
    async enqueue(item: CatalogBook) {
      if (stopped || !loaded) throw Error('Downloads are still loading. Try again shortly.');
      if (jobs.some(job => job.item.id === item.id && ['queued','downloading','preparing'].includes(job.state))) return;
      const saved = safeItem(item);
      await mutate(current => {
        if (current.some(job => ['queued','downloading','preparing'].includes(job.state) && (job.item.id === item.id || item.discoveryWorkId && job.item.discoveryWorkId === item.discoveryWorkId))) return current;
        if (current.filter(job => job.state !== 'added').length >= 40) throw Error('Finish or remove existing downloads before adding more.');
        return [...current.filter(job => job.item.id !== item.id).slice(-59), { id: item.id, item: saved, state: 'queued', progress: 0 }];
      });
      void pump();
    },
    async retry(id: string) { if (stopped) return; if (!loaded) throw Error('Saved downloads could not be loaded. Reopen this reading space.'); await patch(id, { state: 'queued', error: undefined }); void pump(); },
    async remove(id: string) { if (stopped) return; if (!loaded) throw Error('Saved downloads could not be loaded. Reopen this reading space.'); if (jobs.some(job => job.id === id && job.state === 'preparing')) return; if (jobs.some(job => job.id === id && job.state === 'downloading')) { controller?.abort(); await writes; } await mutate(current => { if (current.some(job => job.id === id && job.state === 'preparing')) throw Error('This book is being saved. Wait for preparation to finish.'); return current.filter(job => job.id !== id); }); },
    cancel() { if (jobs.some(job => job.state === 'downloading')) controller?.abort(); },
  };
}
