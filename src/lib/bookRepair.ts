import type { Book, BookContentPage } from '../types';
import { resolveSourceAnchor } from './sourceAnchors';

/** Never remap notes or positions using a same-title guess. */
export function verifyRepair(original: Book, candidate: Book, pages: BookContentPage[]) {
  if (!original.documentFingerprint || candidate.documentFingerprint !== original.documentFingerprint) {
    throw Error('This file is a different edition. Choose the exact original file or import it separately.');
  }
  if (!pages.length || pages.length !== original.totalPages || pages.some((page, i) =>
    page.pageNumber !== i + 1 || page.source?.edition !== original.documentFingerprint)) {
    throw Error('Passage numbering changed. Restore a matching safety copy to keep your saved work.');
  }
  const anchor = original.readingPosition?.anchor;
  if (anchor && !resolveSourceAnchor(anchor, pages)) throw Error('The saved passage could not be matched. No reading files were replaced.');
}
