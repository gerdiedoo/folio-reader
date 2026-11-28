import { createLibraryStore } from './libraryStore';
import { hasPendingOriginalImport, IMPORT_JOURNAL } from './importRecovery';
import { waitForImportCommits } from './bookImport';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Book, BookContentPage } from '../types';
import type { LocalStore } from './localStore';
import { createBookDownloads, type DownloadJob } from './bookDownloads';
import { downloadEpub, deleteDownloaded, loadAdded, rememberAdded } from './catalog';
import { parseEpubFile } from './epubParser';
import { googleBooksKeyStore } from './googleBooksKeyNative';
import type { DownloadControls } from '../components/DownloadQueue';
export function useBookDownloads(storage: LocalStore, books: Book[], commit: (book: Book, pages: BookContentPage[]) => Promise<void>, enabled: boolean): DownloadControls {
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const latest = useRef({ books, commit }); latest.current = { books, commit };
  const [jobs, setJobs] = useState<DownloadJob[]>([]), [error, setError] = useState<string>();
  const manager = useMemo(() => createBookDownloads({
    load: async () => { const entry = await storage.loadJSONEntryStrict('downloadQueue'); return entry.present ? entry.value : null; },
    save: value => storage.saveJSONStrict('downloadQueue', value),
    assertReady: async () => { await waitForImportCommits(storage.storageKey(IMPORT_JOURNAL)); if (await hasPendingOriginalImport(storage)) throw Error('An earlier import needs recovery. Reopen this reading space before downloading another copy.'); },
    download: async (item, progress, signal) => downloadEpub(item, progress, signal, { googleBooksKey: item.source === 'google' ? await googleBooksKeyStore(storage.storageKey('googleBooksKey')).load() : null }),
    parse: (uri, name) => parseEpubFile(uri, name, storage),
    commit: (book, pages) => latest.current.commit(book, pages),
    remember: async (item, id) => { const saved = await loadAdded(storage); await rememberAdded({ ...saved, ...(item.discoveryWorkId ? { [item.discoveryWorkId]: id } : {}) }, item.id, id, storage); },
    hasBook: async id => (await createLibraryStore(storage).load()).books.some(book => book.id === id), clean: deleteDownloaded,
    discard: book => { storage.removeBookFiles(book.id, book.coverUrl); },
  }), [storage]);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void manager.start(value => { if (active) setJobs(value); }).then(() => { if (active) setError(undefined); }).catch(cause => { if (active) setError(cause instanceof Error ? cause.message : 'Downloads could not be loaded.'); });
    return () => { active = false; manager.stop(); };
  }, [manager, enabled]);
  const action = async (operation: () => Promise<void>) => { try { await operation(); if (mounted.current) setError(undefined); } catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : 'Download changes could not be saved.'); throw cause; } };
  return { jobs, error, enqueue: item => action(() => manager.enqueue(item)), cancel: manager.cancel,
    retry: id => action(() => manager.retry(id)), remove: id => action(() => manager.remove(id)) };
}
