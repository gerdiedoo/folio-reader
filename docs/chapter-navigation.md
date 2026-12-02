# Original EPUB chapters

Folio 1.1.1 uses EPUB 3 navigation and EPUB 2 NCX labels for Contents and the
current section. Front matter and parts retain their original names; spine
positions are no longer displayed as invented chapter numbers. The structured
reader renders the book's own headings without adding duplicate chapter banners.
Contents preserves nested entries and does not number them again.

Each reading passage can contain two text blocks. Navigation records retain the
destination block, so a chapter beginning in the second block opens at its source
word in Scroll, Pages, and Line. Line playback stops at the next section and saves
the original word ordinal. Empty `id`, `xml:id`, and legacy anchor `name` targets
are retained even when the visible heading follows the anchor.

When an existing structured EPUB is reopened, Folio reads navigation from its
matching saved original. Missing empty-anchor targets can be recovered by source
path. This refresh changes navigation metadata in memory; it does not rewrite
text, repaginate source passages, replace book IDs, or copy/remove original files.
Saved page numbers, source paths, anchors, and annotations remain valid. The
renderer uses a new layout signature so old pixel offsets do not override saved
source words after the extra chapter banners disappear.

If the original or a usable TOC is unavailable, Contents falls back to the saved
source headings. Sections without a recoverable heading are called “Book text”
instead of receiving a guessed chapter number. Legacy text-only imports need a
structured reading copy to recover information their old parser discarded.

Regression fixtures reproduce the screenshot pattern: stale XHTML window titles,
acknowledgments, a part heading, numbered chapters, nested navigation, multiple
chapters in one file, second-block destinations, and empty anchors. They verify
EPUB 2/3 navigation, unchanged cached text/anchors, playback boundaries, and precise
Scroll jumps. The original EPUB shown in the screenshots was not attached, so its
exact publisher markup has not been tested. The Android journey also checks the
original heading in Contents and the absence of an invented chapter label.
