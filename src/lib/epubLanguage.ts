import type { CatalogBook } from './catalog';
const aliases: Record<string,string> = { eng:'en',fra:'fr',fre:'fr',deu:'de',ger:'de',spa:'es',ita:'it',por:'pt',zho:'zh',chi:'zh',jpn:'ja',ara:'ar',hin:'hi',rus:'ru',nld:'nl',dut:'nl' };
const labels: Record<string,string> = { en:'English',fr:'French',de:'German',es:'Spanish',it:'Italian',pt:'Portuguese',zh:'Chinese',ja:'Japanese',ar:'Arabic',hi:'Hindi',ru:'Russian',nl:'Dutch' };
export const epubLanguage = (value: string) => { const base = value.toLowerCase().split(/[-_]/)[0]; return aliases[base] || base; };
export const epubLanguageLabel = (value: string) => labels[epubLanguage(value)] || value.toUpperCase();
export function preferredEditions(editions: CatalogBook[], language: string): CatalogBook[] {
  const matches = (book: CatalogBook) => book.languages?.some(code => epubLanguage(code) === epubLanguage(language)) ?? false;
  return [...editions].sort((a,b) => Number(matches(b)) - Number(matches(a)));
}
