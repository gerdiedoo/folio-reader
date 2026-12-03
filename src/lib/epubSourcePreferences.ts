import type { CatalogSource } from './catalog';

export type EpubSourceId = Exclude<CatalogSource, 'openlibrary'>;
export const EPUB_SOURCE_IDS: readonly EpubSourceId[] = ['gutenberg','standard','archive','google','oapen','doab','wikisource','feedbooks'];
export interface EpubSourcePreferences { version: 1; enabled: EpubSourceId[] }
export interface EpubSourceSelection { enabled: readonly EpubSourceId[]; status: 'loading' | 'ready' | 'error' }
export interface EpubSourceControls extends EpubSourceSelection {
  saving: boolean;
  error: string | null;
  toggle(source: EpubSourceId, enabled: boolean): Promise<boolean>;
  retry(): void;
}
export const ALL_EPUB_SOURCES: EpubSourceSelection = { enabled: EPUB_SOURCE_IDS, status: 'ready' };
export const sourceEnabled = (selection: EpubSourceSelection, source: EpubSourceId) => selection.status === 'ready' && selection.enabled.includes(source);

interface Storage { loadJSONStrict<T>(key: string): Promise<T | null>; saveJSONStrict(key: string, value: unknown): Promise<void> }
export function epubSourcePreferences(value: unknown): EpubSourcePreferences {
  if (value === null) return { version: 1, enabled: [...EPUB_SOURCE_IDS] };
  const p = value as EpubSourcePreferences;
  if (!p || p.version !== 1 || !Array.isArray(p.enabled) || !p.enabled.every(id => typeof id === 'string')) throw Error('Saved book-source choices could not be read. Retry loading them.');
  return { version: 1, enabled: EPUB_SOURCE_IDS.filter(id => p.enabled.includes(id)) };
}
export function createEpubSourcePreferencesStore(storage: Storage) {
  const key = 'epubSourcePreferences';
  return {
    async load() { return epubSourcePreferences(await storage.loadJSONStrict(key)); },
    async save(value: EpubSourcePreferences) {
      const next = epubSourcePreferences(value); await storage.saveJSONStrict(key, next);
      const saved = epubSourcePreferences(await storage.loadJSONStrict(key));
      if (JSON.stringify(saved) !== JSON.stringify(next)) throw Error('Your book-source choices could not be confirmed. Retry saving.');
      return saved;
    },
  };
}
