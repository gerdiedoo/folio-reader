import type { Book, BookContentPage } from '../types';

export interface IncomingEpub {
  id: string;
  name: string;
  uri: string;
  error?: string;
  prepared?: Pick<Book, 'id' | 'coverUrl'>;
}
export interface IncomingLibrary { books: Book[]; removedBookIds: string[] }
export interface IncomingDependencies {
  active(): boolean;
  wait(): Promise<void>;
  library(): Promise<IncomingLibrary>;
  pending(): Promise<boolean>;
  verify(book: Book): Promise<boolean>;
  parse(uri: string, name: string): Promise<{ book: Book; pages: BookContentPage[] }>;
  restore(book: Book, pages: BookContentPage[]): Promise<Book>;
  discard(book: Pick<Book, 'id' | 'coverUrl'>): boolean;
  prepared(job: IncomingEpub, book: Pick<Book, 'id' | 'coverUrl'>): Promise<void>;
  commit(book: Book, pages: BookContentPage[]): Promise<void>;
  acknowledge(job: IncomingEpub): Promise<void>;
}

/** Native ownership is bound before this runs. Acknowledge only a durable result. */
export async function importIncomingEpub(job: IncomingEpub, deps: IncomingDependencies): Promise<{ bookId: string; alreadyPresent: boolean } | null> {
  if (!/^[a-f0-9-]{36}$/i.test(job.id)) throw Error('This shared file could not be identified safely. Share the EPUB again.');
  if (job.error) throw Error(job.error);
  const active = () => { if (!deps.active()) throw Error('Import paused after the reading space changed. Return to the original reading space to continue.'); };
  active(); await deps.wait(); active();
  const saved = await deps.library(); active();
  if (job.prepared) {
    if (saved.removedBookIds.includes(job.prepared.id)) { await deps.acknowledge(job); return null; }
    const existing = saved.books.find(book => book.id === job.prepared!.id);
    if (existing) {
      if (!await deps.verify(existing)) throw Error('This saved book needs its reading copy restored in Library. The shared EPUB has been kept.');
      await deps.acknowledge(job); return { bookId: existing.id, alreadyPresent: true };
    }
  }
  if (await deps.pending()) throw Error('An earlier import needs recovery. Reopen this reading space, then retry the shared EPUB.');
  if (!job.uri.startsWith('file:///')) throw Error('The incoming EPUB is unavailable. Share or open the completed file again.');
  if (job.prepared && !deps.discard(job.prepared)) throw Error('An incomplete copy could not be cleared. Restart Folio before retrying.');
  let parsed: Awaited<ReturnType<IncomingDependencies['parse']>> | undefined;
  let commitAttempted = false;
  try {
    parsed = await deps.parse(job.uri, job.name); active();
    // Match original bytes, not a title shared by different editions.
    const current = await deps.library(); active();
    if (parsed.book.documentFingerprint) {
      for (const book of current.books.filter(book => book.documentFingerprint === parsed!.book.documentFingerprint)) {
        if (await deps.verify(book)) {
          if (!deps.discard(parsed.book)) throw Error('An unused reading copy could not be removed. Retry after restarting Folio.');
          parsed = undefined;
          await deps.prepared(job, book); await deps.acknowledge(job); return { bookId: book.id, alreadyPresent: true };
        }
      }
    }
    parsed.book = await deps.restore(parsed.book, parsed.pages); active();
    await deps.prepared(job, parsed.book); active();
    commitAttempted = true;
    await deps.commit(parsed.book, parsed.pages);
    await deps.acknowledge(job);
    return { bookId: parsed.book.id, alreadyPresent: false };
  } catch (cause) {
    // From the first commit attempt the import journal owns its files.
    if (parsed && !commitAttempted) deps.discard(parsed.book);
    throw cause;
  }
}
