# Open Library API audit — 4 December 2026

This describes the current development branch, after published Folio 1.1.7.

## Sources checked

The Cloud network policy blocks direct access to docs.openlibrary.org and
openlibrary.org. The documentation was therefore read from its official GitHub
source. The Open Library deployment workflow checks out
`internetarchive/openlibrary.wiki` and builds it with VitePress for
`https://docs.openlibrary.org/`.

- Documentation snapshot: `5e2afdc0f669ab3c727a70468dc0ecc4d6e2c8f6`.
- [Endpoint guide](https://docs.openlibrary.org/developers/backend/endpoints.html):
  the old endpoint page is retired; use the current route handlers during the
  FastAPI migration. It links the [public API reference](https://openlibrary.org/developers/api).
- [Deployment workflow](https://github.com/internetarchive/openlibrary/blob/70b49c74c1055147f131c0df68504ee404629f0b/.github/workflows/docs_gh_pages.yml).
- API implementation snapshot: `70b49c74c1055147f131c0df68504ee404629f0b`.
- [Public Search schema and route](https://github.com/internetarchive/openlibrary/blob/70b49c74c1055147f131c0df68504ee404629f0b/openlibrary/fastapi/search.py).
- [Supported work-search sort mappings](https://github.com/internetarchive/openlibrary/blob/70b49c74c1055147f131c0df68504ee404629f0b/openlibrary/plugins/worksearch/schemes/works.py).
- [Pagination schema](https://github.com/internetarchive/openlibrary/blob/70b49c74c1055147f131c0df68504ee404629f0b/openlibrary/fastapi/models.py).
- [Internal-feed tests](https://github.com/internetarchive/openlibrary/blob/70b49c74c1055147f131c0df68504ee404629f0b/openlibrary/tests/fastapi/test_trending.py):
  the module explicitly identifies `/trending/{period}.json` as an internal API.
- [Temporary-service response headers](https://github.com/internetarchive/openlibrary/blob/70b49c74c1055147f131c0df68504ee404629f0b/openlibrary/fastapi/shared/site_page.py):
  Solr-unavailable responses include `Retry-After: 30`.

## Audit findings and corrections

| Area | Current integration |
| --- | --- |
| Host | `docs.openlibrary.org` hosts documentation. Requests use `https://openlibrary.org`. |
| Startup | Public `/search.json`, with `q=*:*`, `sort=trending`, selected language, narrow fields, `limit=18`, `page=1`. No live internal-feed requests. |
| Search and subjects | Both are included in `q`; normalized user text cannot inject Solr field operators. |
| Languages | `language=eng`, `fre`, etc. is supported by the current Search schema. It filters work languages; it is not a promise about a downloadable edition. |
| Sorts | `trending`, `readinglog`, `new`, and `editions` match the current work-search mappings. Title/author sort the loaded books, as the filter sheet explains. |
| Pagination | One-based `page` with an 18-record limit. API `numFound` drives pagination and result counts. |
| Fields | `key,title,author_name,cover_i,first_publish_year,edition_count,ia,language`. No wildcard fields or bulk catalog fetches. |
| Work details | `/works/{OLID}.json`, validating the returned work key against the selected record. |
| Covers | Numeric cover ID at `https://covers.openlibrary.org/b/id/{id}-L.jpg?default=false`; missing images use typography covers. |
| Client identity | `FolioReader (+https://github.com/gerdiedoo/folio-reader)`, without a misleading fixed application version or invented contact email. |
| Pacing | All Open Library JSON paths, including the older EPUB lookup, share serialized requests at least 1.1 seconds apart. No higher identified-client quota is assumed. |
| Server backoff | HTTP 429 and 503 `Retry-After` values are retained. Seconds and HTTP dates are supported. Queued/new network calls fail promptly during the cooldown; cached metadata remains usable. A 429 without a header gets a conservative one-minute cooldown. |
| Caching | Public pages remain cached by query, page, sort and language. Legacy feed cache files can be read, but only as a saved first page with pagination disabled until a public Search refresh succeeds. |

The earlier recent/daily feed fallback was a compatibility mistake: an internal
API should not be Folio's required startup dependency. It has been removed,
including its distinct response parser and live daily-period pagination.

## Verification limits

Regression tests exercise actual URL generation, API-shaped responses,
query/language/sort combinations, pagination, legacy-cache recovery, deadlines,
cancellation, request pacing, and `Retry-After` handling. TypeScript and Android
bundle export are also checked.

These checks establish the client contract against official documentation and
current source. They do not prove that the production service runs this exact
revision, that it is reachable from the user's phone, or that a live request
succeeds. The user's failed browser checks remain evidence of a separate
reachability/service problem; this audit does not establish its cause.
