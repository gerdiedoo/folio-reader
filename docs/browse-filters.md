# Browse books filters — current development

Published Folio 1.1.7 predates the public-API correction described here.

Browse opens with **English** selected. The filter button beside search opens
one themed bottom sheet for Sort by, Subject, Language and Layout. All existing
subjects remain available. Languages are English, Any language, Spanish, French,
German, Portuguese, Italian, Chinese, Japanese, Russian, Arabic, Hindi and Dutch.
Layouts are two columns, three columns or List.

Options scroll between a fixed heading and Show books action. Choices remain
as drafts until Show books. Closing, tapping outside or Android Back discards
them. Reset stages All subjects, default source sorting, English and two columns,
while preserving source and search. A newly opened Browse screen starts in
English again. Source selection and a quiet applied-filter summary remain above
the books. Chips share the Library's rounded-rectangle design and touch targets.

## Public Open Library catalog

All books uses public `/search.json` for startup, searches, subjects and later
pages. Startup uses the work-search `trending` sort; **Most popular** uses
`readinglog`, Open Library reading-list activity rather than sales. Newest uses
`new`. Title/author sort the loaded books, as the sheet explains.

Search text, subject and the three-letter language facet combine on the server.
Work metadata may represent multiple translations, and a cover can belong to a
different edition. Book details prefer the Browse language and label individual
EPUB editions so readers can confirm the language before downloading.

No live `/trending/now.json` or `/trending/daily.json` calls remain. Older saved
feed pages can appear during a public-API refresh or outage. They cannot paginate
into a different dataset. Saved pages are labelled, query/language caches remain
separate, and a refresh can be retried. See [the official-API audit](openlibrary-api-audit.md)
for exact sources, request parameters and verification limits.

## Independent EPUB sources

Provider filters retain their supported sorts. Gutenberg receives its language
filter, Google receives `langRestrict`, and Internet Archive receives a language
clause. Standard Ebooks and English Wikisource explain their English-only scope.
OAPEN, DOAB and Feedbooks filter known edition metadata while preserving provider
pagination. Checked EPUBs uses the saved editions' language metadata. Unknown
languages are included under Any language.

If Open Library cannot be reached, the error screen offers up to two enabled
EPUB sources directly, preserving search and language. Disabled/unreadable source
preferences do not produce shortcuts; English-only sources are not suggested
for another language, and Google Books requires a saved key. These are explicit
source changes, not replacement Open Library results.

Source catalogs, details and verified EPUB links can operate without Open
Library. A metadata outage pauses optional cover matching for one minute;
provider pages use typography covers immediately during that pause. Otherwise,
optional matching has one six-second attempt. Cancellation and a missing single
work do not mark the whole metadata service unavailable. Shared server backoff
also honors `Retry-After` on rate-limit and temporary-service responses.

## Modal movement and checks

Shared modal backdrops fade in place. Only the sheet card makes a short entrance
movement; reduced motion disables both effects. Native animation appearance
still needs phone verification.

Regression coverage exercises the real query URLs and event handlers, drafts,
Reset/cancel/apply, retained search text, language aliases, source changes,
pagination, cache migration, cancellation, outage recovery and server backoff.
Cloud network policy prevents direct live-service verification. Unit tests or a
bundle export do not establish production availability.
