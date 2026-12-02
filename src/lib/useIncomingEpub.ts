import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { incomingInbox } from './incomingEpubNative';
import { importIncomingEpub, type IncomingEpub } from './incomingEpub';
import { createLibraryStore } from './libraryStore';
import { waitForImportCommits } from './bookImport';
import { hasPendingOriginalImport, IMPORT_JOURNAL } from './importRecovery';
import { parseEpubFile } from './epubParser';
import type { LocalStore } from './localStore';
import type { Book, BookContentPage } from '../types';

export interface IncomingState { name: string; busy: boolean; error?: string; retry?: () => void; dismiss?: () => void }
interface Options {
  storage: LocalStore;
  enabled: boolean;
  commit(book: Book, pages: BookContentPage[]): Promise<void>;
  restore(book: Book, pages: BookContentPage[]): Promise<Book>;
  onStart(): void;
  onSaved(bookId: string): void;
  showToast(message: string): void;
}
export function useIncomingEpub(options: Options): IncomingState | null {
  const [state, setState] = useState<IncomingState | null>(null);
  const latest = useRef(options); latest.current = options;
  const retry = useRef<() => void>(() => {}), dismiss = useRef<() => void>(() => {});
  useEffect(() => {
    const native = incomingInbox;
    if (!native || !options.enabled) return;
    const storage = options.storage, owner = storage.storageKey('libraryArchive');
    let alive = true, busy = false, blocked = false, wake = false, current: IncomingEpub | null = null;
    const active = () => alive && latest.current.enabled && latest.current.storage === storage;
    const error = (cause: unknown) => {
      blocked = true;
      latest.current.showToast('The shared EPUB needs attention in Library. Its file has been kept.');
      if (alive) setState({ name: current?.name || 'Shared EPUB', busy: false,
        error: cause instanceof Error ? cause.message : 'The shared EPUB could not be added. Its file has been kept.',
        retry: current?.error ? undefined : () => retry.current(), dismiss: () => dismiss.current() });
    };
    const pump = async () => {
      if (!active() || busy || blocked || AppState.currentState === 'background' || AppState.currentState === 'inactive') return;
      wake = false; busy = true;
      try {
        const notice = await native.notice(); if (notice && active()) latest.current.showToast(notice);
        current = await native.next(owner);
        if (!active() || !current) return;
        latest.current.onStart(); setState({ name: current.name, busy: true });
        const result = await importIncomingEpub(current, {
          active,
          wait: () => waitForImportCommits(storage.storageKey(IMPORT_JOURNAL)),
          library: () => createLibraryStore(storage).load(),
          pending: () => hasPendingOriginalImport(storage),
          verify: storage.verifyImportedBook,
          parse: (uri, name) => parseEpubFile(uri, name, storage),
          restore: (book, pages) => latest.current.restore(book, pages),
          discard: book => storage.removeBookFiles(book.id, book.coverUrl),
          prepared: (job, book) => native.prepared(job.id, owner, book.id, book.coverUrl),
          commit: (book, pages) => latest.current.commit(book, pages),
          acknowledge: job => native.acknowledge(job.id, owner),
        });
        if (active()) {
          current = null; setState(null);
          if (result) {
            if (result.alreadyPresent) latest.current.showToast('This EPUB is already in your Library.');
            latest.current.onSaved(result.bookId);
          }
        }
      } catch (cause) { if (alive) error(cause); }
      finally { busy = false; if (wake && active() && !blocked) void Promise.resolve().then(pump); }
      if (active() && !blocked && current === null) void pump();
    };
    retry.current = () => { if (!busy) { blocked = false; void pump(); } };
    dismiss.current = () => {
      if (busy) return;
      busy = true;
      void (async () => {
        try { if (current) await native.acknowledge(current.id, owner); current = null; blocked = false; if (alive) setState(null); }
        catch (cause) { if (alive) error(cause); }
        finally { busy = false; }
        if (alive && !blocked) void pump();
      })();
    };
    const request = () => { wake = true; void pump(); };
    const changes = native.addListener('onIncoming', request);
    const foreground = AppState.addEventListener('change', value => { if (value === 'active') request(); });
    void pump();
    return () => { alive = false; changes.remove(); foreground.remove(); retry.current = () => {}; dismiss.current = () => {}; };
  }, [options.storage, options.enabled]);
  return state;
}
