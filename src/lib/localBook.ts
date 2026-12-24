import { File, Paths } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { checkDocumentSize, documentFormat, readingCopy } from './documentImport';
import { parseEpubFile } from './epubParser';
import type { LocalStore } from './localStore';

export async function parseLocalBook(uri: string, name: string, storage: LocalStore) {
  const format = documentFormat(name);
  if (format === 'epub') return parseEpubFile(uri, name, storage);
  const source = new File(uri);
  checkDocumentSize(source.size, format);
  const bytes = await readingCopy(name, await source.bytes());
  const temp = new File(Paths.cache, `folio-${randomUUID()}.epub`);
  temp.create();
  try {
    temp.write(bytes);
    const parsed = await parseEpubFile(temp.uri, name, storage);
    parsed.book.fileFormat = format.toUpperCase() + ' (text copy)';
    return parsed;
  } finally {
    try { if (temp.exists) temp.delete(); } catch { console.warn('Could not clear temporary reading copy.'); }
  }
}
