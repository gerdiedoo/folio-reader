# Completion and remaining-critique implementation

This batch is confined to development until an explicit main promotion. No new
SQL migration is introduced. Existing account-isolation and revision-sync
migrations remain required on any backend used for account synchronization.

## Completion and library behavior

Completion is now a persisted action shared by Library details and the reader.
Scroll completes only after a user gesture reaches the measured final content
boundary. The final Pages control offers Finish, and Line playback completes the
book after the final chapter's playback reaches its last word. A reader can also
mark a book finished or return it to Reading from details. Completion saves before
publishing UI state; delayed location writes cannot clear it or lower its saved
100% progress. Reopening a finished book keeps its status until Mark as reading.

Older records at exactly 100% on their final source passage normalize to Finished,
including old cloud rows whose finished flag was false. A valid old last-read
date supplies their missing completion date; unknown dates are not invented.
New completion dates are explicit. Finished filtering, Continue Reading exclusion,
progress badges and annual totals use the same rules. Updated reading copies and
identical EPUB fingerprints do not double-count the annual total.

New imports retain addedAt; Recent orders by latest import/read/completion activity
across restarts. Continue Reading still chooses last-read, locally available,
unfinished text. Dates and content-version metadata survive revision sync and
portable copies. Upgrade all clients together: older clients do not know newer
optional timestamps and review fields.

## Downloads and discovery

An account-scoped queue is saved before transfer begins. It remains alive when
Browse closes or another tab opens, while the hidden Library avoids rendering
its shelf and cannot intercept reader Back actions. Transfers run one at a time;
repeated work/edition taps do not start duplicate jobs. The queue exposes retry
and removal and retains interrupted work. Reopening reconciles a journal-recovered
book before fetching another copy. Preparation cannot be cancelled midway through
its durable import. Account departure stops the transfer controller.

This is foreground delivery, not a native OS background service. After process
termination an incomplete transfer restarts its network download; byte-range resume
is not claimed. Temporary files are cleaned when a worker settles. Original EPUBs
and pending import journals retain their existing recovery rules. Google Books keys
remain in SecureStore and are loaded for a transfer, never written to queue data.
The currently read book is pinned in the bounded two-book cache, so queued imports
cannot evict it and unmount the reader.

Source details put available editions first, remember preferred language with ISO
alias normalization, and offer a bounded three-page search after an initial no
match. Checked EPUBs is a local collection of recently verified source matches,
with per-source 24-hour expiry. It is not an exhaustive free-book index. Google
availability is checked live and excluded from this cache. Search/subject/sort
controls apply to the loaded collection. Editions still revalidate before transfer.

## Saved passages and vocabulary

Passage selection offers whole-passage and sentence actions, named word-boundary
extension controls and selection counts. These reduce taps and expose alternatives
to tapping individual words; they do not introduce native selection handles.
Vocabulary ratings now persist next-review dates, intervals and review counts in
the same archive mutation as mastery. Review returns in ten minutes; successful
recall lengthens bounded daily intervals. Notebook shows due cards and opens the
next due card. English dictionary scope remains explicit; this does not add a
multilingual dictionary or claim a clinically validated learning algorithm.

## Existing books and compatibility

Older imports with a saved original can prepare a separate current-format copy.
Preview shows counts before commit. Unique exact passage matches can copy notes,
vocabulary and bookmarks with new edition-specific anchors. Repeated, missing, colliding-per-passage or
cross-block excerpts stay only in the original, with skipped counts reported.
Original files, book identities and saved work are not replaced. Interrupted
annotation copying can be retried idempotently; the original remains available.
A possibly committed import owns its files from the first commit attempt, so
closing a failed preview cannot delete recovery-journal assets.

The test corpus includes an unchanged public-domain illustrated 1916 Alice EPUB
from epub.js (ten source chapters, 189 prepared passages), generated multilingual
text/poetry/code/table cases, and a 2,400-paragraph parser workload. See
[corpus provenance](../tests/fixtures/README.md). Node parser timing/heap diagnostics
use mocked native storage. The Android journey captures actual Guest-process
memory snapshots, but these establish neither long-session energy use nor
performance across all publishers. Full publisher CSS, fixed layout and complex
interactive EPUB content remain unsupported explicitly.

## Account verification and remaining device checks

Account adds a manual synchronization check and the last successful account-check
time. A successful read can no longer hide an upload failure in the same cycle.
The verification script below checks the deployed revision endpoint with two test
accounts, cross-account/anonymous access denial, forged ownership, retry identity,
revision conflict and stale resurrection. It creates only a uniquely named
synthetic book, then leaves its deletion tombstone. It never alters existing books.

On a trusted machine, configure these environment variables privately, then run
`node scripts/verify-account-isolation.cjs`:

- FOLIO_VERIFY_URL: the target Supabase project URL.
- FOLIO_VERIFY_KEY: its public publishable/anon client key, never a secret/service key.
- FOLIO_VERIFY_ACCESS_A and FOLIO_VERIFY_ACCESS_B: short-lived access tokens for two
  distinct test accounts. Do not paste these into chat, source, logs or a public CI job.

The workspace has not executed this against the production project. Disposable
PostgreSQL checks are separate evidence. Browser Google consent/return, two-device
offline edits, TalkBack completion, phone sharing, sustained reading comfort,
large-real-book memory/energy, and iOS/iPad journeys remain manual verification.
No deployment or account-isolation claim should be inferred from a Guest emulator.

The updated Android smoke journey checks completion, Finished membership, absence
from Continue Reading, annual count, restart persistence and return to Reading
before its text-entry/search journey. A compile success alone does not establish
these native results. Both workflows allow twelve minutes for the expanded journey.

Main migration status was reported as unknown. Run [the read-only setup check](main-backend-check.sql)
in the main project's SQL Editor first. Share only its check/result rows. A CHECK
SETUP result calls for reviewing the existing migrations; it does not authorize
blindly reapplying them. All PASS results still need the signed-in two-account
behavior checks and Google consent/return test.

## Verified development build

Application commit `2bb7b9d` passed [the development APK and full Android Guest
journey](https://github.com/gerdiedoo/folio-reader/actions/runs/46179850724).
The journey confirmed Finished membership, Continue Reading exclusion, annual
count, restart persistence and returning to Reading, followed by search/layout,
bookmark, reading-position recovery, reflection and archive-search checks.
The installable [Folio Dev APK artifact](https://github.com/gerdiedoo/folio-reader/actions/runs/46179850724/artifacts/15277946300)
contains `folio-dev.apk`. Local validation passed 678 Node regressions, thirteen
disposable PostgreSQL checks, thirteen Android helper checks, TypeScript and
Android/iOS Hermes exports. This evidence does not replace the live-account and
real-phone checks listed above. Main was not promoted.
