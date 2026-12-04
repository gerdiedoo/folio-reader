# Browse popularity and language (1.1.6)

Browse books opens with **English** selected. The compact language menu also
offers Any language, Spanish, French, German, Portuguese, Italian, Chinese,
Japanese, Russian, Arabic, Hindi and Dutch. The choice stays active while
searching, changing subjects or sources, opening details, and loading more pages.
A newly opened Browse screen starts in English again.

In All books, open **Sort books → Most popular** for Open Library's
`readinglog` order: reading-list activity, including want-to-read, reading and
finished records. This is distinct from the existing Trending now feed and is
not a worldwide sales chart. The metric comes from Open Library's official
[work-search scheme](https://github.com/internetarchive/openlibrary/blob/master/openlibrary/plugins/worksearch/schemes/works.py).
Search and subject filters combine with that ranking. EPUB sources retain their
own supported ordering; the global Most popular option is offered for All books.

The initial screen retains the small trending feed that fixed slow startup.
Its requested work fields now include languages. Language filtering uses those
work languages while keeping the real page cursor; a page can contain fewer
matches, and Load more continues the feed. Explicit searches and Most popular
use Open Library's server language facet. Caches are separated by both request
and selected language, including saved trending pages and offline results.

Gutenberg receives its `languages` filter, Google Books receives `langRestrict`,
and Internet Archive receives a language clause with ISO/name variants.
Standard Ebooks and the current English Wikisource integration explain that
they offer English editions when a different language is chosen. OAPEN, DOAB and
Feedbooks filter known edition metadata while retaining provider pagination.
Unknown languages are included only under Any language in these filtered lists.
The Checked EPUBs collection uses the saved editions' language metadata.

A work may have several translations, and the catalog cover may represent a
different edition. A matching book is not a promise of an English EPUB download.
Book details initially prefer the selected Browse language and label individual
EPUB editions, so readers can confirm the language before downloading.

Regression coverage verifies the real query URLs, ISO and regional aliases,
English startup, filtered trending cursors, language-isolated cache entries,
source changes, cancellation, pagination resets and retained search text.
The Android journey exercises the English default, French selection, and Most
popular selection through native controls. Live catalog availability and device
execution are recorded by the build workflow rather than inferred from bundle
exports.
