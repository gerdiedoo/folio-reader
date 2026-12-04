import type { CatalogBook } from './catalog';
import { epubLanguage } from './epubLanguage';

export const BROWSE_LANGUAGES = [
  { id: 'en', iso: 'eng', label: 'English' },
  { id: 'any', iso: '', label: 'Any language' },
  { id: 'es', iso: 'spa', label: 'Spanish' },
  { id: 'fr', iso: 'fre', label: 'French' },
  { id: 'de', iso: 'ger', label: 'German' },
  { id: 'pt', iso: 'por', label: 'Portuguese' },
  { id: 'it', iso: 'ita', label: 'Italian' },
  { id: 'zh', iso: 'chi', label: 'Chinese' },
  { id: 'ja', iso: 'jpn', label: 'Japanese' },
  { id: 'ru', iso: 'rus', label: 'Russian' },
  { id: 'ar', iso: 'ara', label: 'Arabic' },
  { id: 'hi', iso: 'hin', label: 'Hindi' },
  { id: 'nl', iso: 'dut', label: 'Dutch' },
] as const;
export function browseLanguage(value: string): string {
  const code = epubLanguage(value.trim());
  return BROWSE_LANGUAGES.find(item => item.id === code || item.label.toLowerCase() === code)?.id ?? 'any';
}
export const languageMatches = (book: Pick<CatalogBook, 'languages'>, language: string) => language === 'any' || Boolean(book.languages?.some(value => browseLanguage(value) === language));
export const languageLabel = (language: string) => BROWSE_LANGUAGES.find(item => item.id === language)?.label ?? 'Any language';
export const languageIso = (language: string) => BROWSE_LANGUAGES.find(item => item.id === language)?.iso ?? '';
