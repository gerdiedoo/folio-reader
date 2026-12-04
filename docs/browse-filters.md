# Browse popularity and language (1.1.6)

Browse books opens with **English** selected. Use the filter button beside
search to open one bottom sheet for Sort by, Subject, Language and Layout.
The language section also
offers Any language, Spanish, French, German, Portuguese, Italian, Chinese,
Japanese, Russian, Arabic, Hindi and Dutch. The choice stays active while
searching, changing subjects or sources, opening details, and loading more pages.
A newly opened Browse screen starts in English again.

In All books, open **Filters → Sort by → Most popular** for Open Library's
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

The filter sheet retains every existing subject and supported sort, all 13
language choices (including Any language), and the 2-column, 3-column and List
layouts. It uses the same themed, rounded-rectangle chips as the Library. The
long option list scrolls between a fixed heading and Show books action. Choices
are drafts until Show books; closing, tapping outside or Android Back discards
them. Reset stages All subjects, default source sorting, English and a 2-column
grid, while preserving the chosen source and search text. Subject filters now
combine with search text instead of clearing or overriding it.

Outside the sheet, Browse keeps the source chips and a quiet subject/language
summary beside the current layout. Filter chips and sorting explanations no
longer occupy a separate row above the books. The shared modal shell fades its
backdrop in place and moves only the sheet card a short distance; it no longer
slides the dark overlay up the screen. Reduced motion disables both entrance
effects. Native animation appearance still needs checking on a phone.


### Browse recovery (1.1.7)

Startup now uses the plain `/trending/now.json?limit=18` URL. A missing, malformed,
slow or temporarily unavailable recent feed can fall back once to the daily
feed; each feed attempt has a 10-second deadline and no transport retries. Rate
limits do not trigger fallback requests. A saved page appears immediately and is
kept on refresh failure, without waiting for a second feed attempt. Previous
custom-field cache URLs are normalized so installed readers keep those saved
pages after upgrading.

Daily results are labelled, their next pages use the daily feed, and cached
results cannot paginate while a first-page refresh could still switch datasets.
The active sort remains visible on loading/error screens. A failed unfiltered
Most popular/Newest request offers Browse trending instead, without silently
substituting another ranking. Search and selected subjects now combine in the
actual API query as well as the UI. Source downloads and private reading data
are unaffected.

Verification exercises simulated service timeouts, malformed bodies, rate
limits, cancellation, cache migration and feed pagination. Live Open Library
access is blocked by this Cloud environment's network policy; a successful
bundle or emulator control check does not establish live catalog availability.


### Independent source browsing (development)

If Open Library cannot be reached, the error screen offers up to two enabled
EPUB sources directly, preserving the current search and language. Disabled or
unreadable source preferences never produce a shortcut; English-only sources
are not suggested for another language, and Google Books needs a saved key.
These are explicit source changes, not replacement Open Library results.

Provider catalog data, details and verified EPUB links remain usable without
Open Library. An Open Library failure pauses optional cover/work matching for
one minute; subsequent provider pages use typography covers immediately. On
an unchecked connection, optional matching has one six-second attempt. After
the pause, matching can recover normally. Cancellations do not mark the service
unavailable. This does not restore access to Open Library itself or establish
that another provider is reachable on the reader's network.
