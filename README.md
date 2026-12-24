# Folio

[1.1.11 release notes](docs/release-1.1.11.md) cover offline reading, repair, backup groups, device lock, vocabulary and artwork.

## Run it

```bash
npm install
npx expo install --fix      # aligns native module versions with your installed Expo SDK
cp .env.example .env        # already included; edit if your Supabase project changes
npx expo start -c
```

Use a development build for the Android share inbox. Use a standalone build
for offline launch tests. A development client that needs Metro cannot load
the app bundle when disconnected from its development server.

## Offline reading and local files

Folio opens the saved Guest or signed-in library on this device while account
refresh runs separately. Choose **Library → Downloaded** to find books with
local reading files. Titles synced from another device may still need a file.
Sign-in, fetching new books and cloud backups require a connection.

Use **Library → Import file** to add a reflowable EPUB or make a local text
copy of a document. The original document stays with you. The app stores
the converted copy for reading and portable backups.

| File | What Folio reads | Import limit |
| --- | --- | --- |
| EPUB | Supported reflowable text, structure and artwork | 64 MiB |
| TXT | UTF-8 text, one passage block per nonempty line | 4 MiB |
| MD and Markdown | UTF-8 text with hash headings, other markup may remain | 4 MiB |
| HTML, HTM and XHTML | UTF-8 body text and headings without linked resources | 4 MiB |
| FB2 | Uncompressed UTF-8 FictionBook body text | 4 MiB |
| DOCX | Main document text in an unprotected Word file | 16 MiB archive, 4 MiB main XML |

Text copies omit images and original layout. Keep the original files separately.
The Android share inbox accepts EPUB only. PDF, MOBI, AZW and legacy DOC files
are unsupported.

To restore publisher artwork, open a saved EPUB and choose **Book actions →
Edit book → Use EPUB cover → Save book changes**. The preview uses the local
EPUB. Another device must have its own copy to retrieve the artwork.

See the [product review and offline release checklist](docs/folio-review.md).

## Supabase setup

1. For existing installations, read [account migration](docs/account-isolation.md)
   before updating. Run the complete [account-isolation migration](supabase/migrations/202611200001_account_isolation.sql)
   in the **Folio Dev test project first**. Fresh projects can use
   [`supabase/schema.sql`](./supabase/schema.sql), which contains the same canonical
   SQL. The migration creates private `folio_*` tables, enforces owner RLS, and
   quarantines the old shared tables without deleting or claiming their rows.

2. For EAS preview builds, add `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_KEY` to the
   EAS **preview** environment. These `EXPO_PUBLIC_` values are bundled into the app; use the
   project URL and publishable/anon key, never a `service_role` key. Then rebuild the APK.
3. Google sign-in: Supabase → Authentication → URL Configuration → **Redirect URLs**, add:
   - `folio://auth-callback` (dev/production builds)
   - the `exp://…/--/auth-callback` URL shown in the app's profile → setup guide (Expo Go)
4. Enable the Google provider as described in that same guide.

5. For Community, apply the [reader community migration](supabase/migrations/202612040001_community.sql) in the same project's SQL Editor. It adds profiles, reviews, lists, list comments and readlists. Publication requires a reader-chosen handle. Signed-in readers can view published content. Readlists start private and can be shared from **Library → Community → My profile**.

6. Apply the [guest reviews migration](supabase/migrations/202612040002_guest_reviews.sql) after the Community migration. Guests can read published ratings and reviews under **Library → Community** or by tapping the rating count on a book. Main and Dev each show content from their own project.

7. Apply the [list passages migration](supabase/migrations/202612040003_list_passages.sql) to enable sharing highlights and notes. In Notebook, choose **Add to list**, select the text to publish, and choose a list. Signed-in readers can see that copy. Its owner can remove it from the list.

8. Apply the [reader profiles migration](supabase/migrations/202612040004_reader_profiles.sql) after the Community and list passages migrations. **Profile** shows followers, following, lists, published notes, liked books and reviews. Readers can publish or clear a current-book status. **Profile → Settings → Library** controls the Today’s reading and Continue reading cards.
9. Apply the [threaded comments migration](supabase/migrations/202612050001_threaded_comments.sql) to enable replies on reader lists. Existing comments start as top-level comments. Removing a parent returns its direct replies to the top level of the same list.
10. Apply the [editable profiles and lists migration](supabase/migrations/202612050002_profile_editable_lists.sql) after the threaded comments migration. Existing lists keep their visibility. New lists default to private in the app. Anyone signed in can see public lists and profile pictures.
11. To add a demo reader, run the [sample reader SQL](supabase/fixtures/folio-sample-reader.sql) in the project's SQL Editor. Sign in and search for **folio_sample** in **Community → Readers**.

## What changed from the web version

| Web | Native |
| --- | --- |
| Tailwind classes / `index.css` tokens | `src/theme.ts` (colors, type tokens) + `StyleSheet` |
| Material Symbols webfont | `@expo/vector-icons` via `src/components/ui/Icon.tsx` (same icon names) |
| `DOMParser` / `querySelector` EPUB parsing | `fast-xml-parser` + `node-html-parser` |
| Blob URL covers, in-memory pages | covers + parsed pages saved to the app document directory |
| Browser text selection + floating tooltip | long-press a paragraph → **PassageSheet** (tap a word, tap another to extend) |
| `<input type=file>` | `expo-document-picker` / `expo-image-picker` |
| `Blob` download of Markdown | `expo-file-system` + `expo-sharing` share sheet |
| `speechSynthesis` / `navigator.clipboard` | `expo-speech` / `expo-clipboard` |
| Supabase browser OAuth redirect | PKCE flow through `expo-web-browser` |
| supabase session in localStorage | AsyncStorage |

## Behaviour fixes made along the way

- Highlights, lexicon, books, settings and goal are cached locally (AsyncStorage) and merged with Supabase on launch.
- Imported EPUBs and their parsed pages survive app restarts; importing adds them to the Library without automatically opening the Reader.
- Selecting a library book opens its details page, with its reading position, EPUB metadata and local file location; **Start reading** opens the Reader.
- Library and free-book browsing each support grid and list layouts.
- Books can be removed via **Customize cover → Remove Book**. Removal spans local records, files and cloud requests and can partially fail; see the highlight storage guide for the note safeguards.
- Odd paragraph counts no longer duplicate the last paragraph on a page.
- Toasts show on every tab (they were only visible in the reader).
- Dictionary uses dictionaryapi.dev for words outside the 4 built-in entries instead of showing a fake definition; saved cards are filed under the current book (was hard-coded to `remains-of-the-day`).
- Notebook defaults to "All Books" (it defaulted to a mock book id, so real highlights were hidden).
- "Upload to Supabase" pushes current books/highlights/vocabulary; it does not resolve multi-device conflicts.
- “Today’s reading” tracks foreground time while the reader is visible and resets at local midnight.
- Signed-in profiles can back up book metadata to a private Supabase row and restore matching
  Project Gutenberg EPUBs on another device. EPUB files remain local; non-Gutenberg books are skipped.
- Continuous mode tracks the visible page (Loc / minutes left update), saves per-book reading position locally and to Supabase, and "Jump to Reader" lands on the right page.
- The straight-line (RSVP/tape) reader, unused in the web app, is reachable from the reader's "Line" mode.

## Things to know

- Imported book text is displayed without mock/suggested highlights; only highlights you save are marked in the reader.
- Signed-out profile and account surfaces show a Guest identity until the user signs in.
- The selected reading theme (Parchment, White, Sepia, or Charcoal) is applied across app screens, navigation, and dialogs.
- Signed-in cloud records use account-owned `folio_*` tables with RLS and composite `(user_id, id)` keys. Guest is local only. Accounts and Guest have separate metadata, files and bookmarks; legacy shared data is preserved without automatic adoption. See the migration guide before installing this update.
- `assets/folio-logo.svg` is the source logo; Expo uses its 1024×1024 PNG export as the app icon.

## Development checks

```bash
npm ci
npm test
npm run typecheck
npx expo export --platform android --platform ios --max-workers 2 --output-dir dist
```

The parser regression tests generate EPUB ZIP fixtures and use the actual XML/HTML
parsing dependencies. Native filesystem access is mocked; file-picker, storage,
and rendered reading behavior still require device testing.

### EPUB import limitations

Imports preserve short paragraphs, including single-character passages. Files with
no supported readable text, missing chapter references, or missing chapter files
are rejected with an error instead of producing placeholder reading content.
Validation runs before imported cover/book files are written. Existing imports
are not rewritten; re-import the original EPUB to recover previously omitted text.

The reader imports plain text in document order, including headings, nested
lists, table cells, captions, definition lists, and text outside paragraph tags.
Line breaks become separate reading blocks. Nested wrappers do not duplicate
passages. Visible chapter headings take precedence over the XHTML page title.

This does not reproduce publisher typography, list numbering/indentation, table
grids, illustrations, or linked footnote navigation. Inline emphasis is still
plain text. A successful import does not yet guarantee full EPUB fidelity.
Existing imports are not rewritten, so new extraction behavior requires re-import.

For a phone check, download [Folio Content Check](docs/fixtures/folio-content-check.epub)
and follow the [content-check instructions](docs/android-testing.md#content-preservation-check).

## Android test app

See [Android testing](docs/android-testing.md) for the standalone **Folio Dev** APK,
separate Supabase project configuration, and phone test checklist. Use the
`dev-preview` EAS profile to install beside the main Folio app.

## Bookmarks

In Scroll or Pages mode, tap the reader's bookmark icon to save/remove the current
passage. **More → Bookmarks** lists saved locations for the open book, with text
previews, jump actions, and individual removal. Bookmarks persist on this device
and are independent of font size and display pagination. They open the start of
the imported passage, not an exact word or subpage. In Line mode, switch to Scroll
or Pages to save; opening an existing bookmark switches Line mode to Scroll.

Bookmarks are local only and are not part of Supabase backup/restore. Removing a
book removes its bookmarks; re-importing creates a new book identity. The old
unsaved bookmark toggle cannot be migrated because it never stored a location.

## Reader typography and selection

The available typefaces are Literata, EB Garamond, Manrope, System Serif, and
System Sans. The first three are bundled fonts; the system choices use the
platform's own fonts. Older preferences are automatically relabeled to match
what was actually rendered: Bookerly/Georgia → System Serif, Inter → Manrope,
and OpenDyslexic → System Sans. No OpenDyslexic font is bundled or advertised.

The live preview shares the reader's font-size/line-height calculation and paper
colors. It demonstrates typography, not the exact page width or device text
scaling. Publisher-layout controls are hidden because EPUB text is still
reflowed without publisher layout. The legacy stored flag is normalized to false;
no database schema migration is required.

Passage selection, saved reader highlights, and notebook highlight labels use
opaque colors with contrasting text. Tests verify normal-text contrast of at
least 4.5:1 for the palette and representative saved colors. This is a targeted
contrast improvement, not certification of the whole app's accessibility.

## Import storage and recovery

A new book is added only after its original EPUB, parsed reading pages, and local
library entry have been saved. Local file imports, catalog downloads, and restore
imports share the same commit path. Reported copy/write failures reject the
import and attempt to remove its newly created files; the selected source EPUB
and other books are not removed. Cleanup failures are included in the error.

Import commits and per-key metadata writes are queued. Cloud synchronization
starts after local import success; an Added message confirms local storage, not
cloud backup. Optional cover extraction may fall back to a typographic cover.
The tests inject file-copy, page-write, metadata-write and deletion failures using
mocked storage adapters. This is not a filesystem-level atomic transaction or a
claim of recovery from power loss/process termination during a write.

## Account-isolation checks

`npm test` exercises the account-bound client, session races, namespaced caches,
and file-path restrictions with mocked adapters. `npm run test:account-db` starts
a disposable PostgreSQL 17 Docker container with no published port, tests real
RLS using two authenticated identities plus anon, then removes the container.
It needs a running Docker daemon and the official `postgres:17-alpine` image.
These checks also run in the Folio Dev build workflow. They do not contact the
live Supabase project or validate Google sign-in on a phone.

## Reading navigation accessibility

The book-position control exposes screen-reader increase/decrease actions to
move one reading page at a time and reports its chapter/page. Contents, reading
modes, typography and chapter/page buttons expose names and relevant states;
hidden bottom tabs are removed from accessibility focus. Navigation controls use
larger targets, and spacing/margin groups wrap on narrow screens. The Settings
text-size track is also adjustable without tapping individual dots.

`npm test` covers the native event handlers and accessibility properties using a
lightweight component harness. Actual TalkBack speech, focus and device layouts
still require the [Android phone checklist](docs/android-testing.md#reading-navigation-accessibility-step-7).
This is a focused navigation update; passage selection and the rest of the
interface have not received a complete accessibility audit. Single-line changes
are described below and still require native accessibility testing.

## Single-line playback

Line mode starts paused at the selected imported passage. It pauses when the app
becomes inactive, an overlay opens, the user seeks, or a passage is saved. Closing
an overlay/returning to the app does not resume it; the last chapter word stops
playback and offers Replay. The word-position bar supports screen-reader
increase/decrease actions, and the controls use the selected app palette.

Words retain their source paragraph and page. Saved quotes keep the exact source
text and anchor; reading progress follows the active imported passage through the
existing position-save path. Exact word progress and the temporary speed/display
selection are not persisted. See the [single-line phone checks](docs/android-testing.md#single-line-playback-and-source-locations-step-8)
for remaining native validation.

## System motion and brief status messages

Folio follows the system reduced-motion preference for its header/navigation,
dialogs, catalog entrance, status fades and rotating icons. It avoids these
animations until the initial preference is known and listens for changes. Explicit
single-line playback still uses Play/Pause; reducing decorative motion does not
disable that user-selected reading mode.

Brief messages remain visible for at least five seconds and honor Android's
recommended accessibility timeout when longer. They request a screen-reader
announcement without moving focus (queued on iOS). Expired messages and hidden
headers are excluded from accessibility focus. The generic information icon does
not imply success when a message reports an error, and text is no longer limited
to two lines. See the [motion and feedback phone checks](docs/android-testing.md#system-motion-and-accessible-feedback-step-9).

## Find in book

In Reading, open **More → Find in book** to search the current book's downloaded
text offline. Results show chapter/passage context and emphasize the matched
text. Search ignores letter case, decomposable accents and whitespace differences;
it treats punctuation literally and searches within each paragraph. It accepts
up to 200 characters and shows the first 100 matches when more are available.

Selecting a result preserves the reading mode. Scroll/Line opens the imported
passage (Line stays paused); Pages targets the reflowed page containing the first
matched word. A phrase split across display pages can continue on the next page.
Search formatting in the result list does not create saved highlights. Queries
are temporary, scoped to the current reader, and are not uploaded or indexed in
Supabase. The archive search remains for metadata, saved quotes/notes and vocabulary.

Search is debounced and cancellable, with yields between groups of passages and
within long paragraphs. Tests cover original-text offsets, result limits, source
navigation, cancellation and stale query/book results. Native keyboard/focus,
layout and large-book responsiveness still need the [phone checks](docs/android-testing.md#offline-find-in-book-step-10).

## Dictionary lookup reliability

Dictionary results are tied to the normalized English lookup word. Changing the
word hides the previous definition and disables Save until the new result is
ready. Requests can be cancelled, have an eight-second timeout covering response
and body reading, and offer Retry. Missing words, connectivity failures and
unreadable responses have separate states; remote fields are validated before
they can be displayed or saved.

Bundled entries work offline. Other lookups use Free Dictionary API and require
internet. The modal labels definition provenance, dictionary examples and the
selected book passage separately. Pronunciation confirms native start/error
callbacks and stops when the word changes, the modal closes or the app becomes
inactive. Saved cards retain the selected book context through the existing
Lexicon persistence/sync path. See the [dictionary phone checks](docs/android-testing.md#dictionary-lookup-and-pronunciation-step-11).

## Highlight and reflection storage

Highlights and their reflection notes use a versioned archive in the current
account/backend's local space. Save waits for storage acknowledgement; failures
keep drafts open. Startup keeps local-only notes and device edits when adding new
cloud records. Persistent local deletion markers prevent stale cloud notes from
reappearing in this device's archive. Unreadable saved data blocks changes and
offers Retry in Notebook instead of being replaced with an empty collection.

The earlier per-account array is retained as the migration source. No new SQL is
required, but export before upgrading/downgrading and keep app data installed.
Cloud retry/conflict resolution remains separate work. Vocabulary is covered by
the following update.
Read the [rollout, merge rules and limits](docs/highlight-storage.md) before testing.

## Vocabulary and mastery storage

Dictionary cards and mastery ratings now use a separate versioned archive in the
current account/backend's local space. Save/rating controls wait for storage
confirmation, block duplicate taps, and keep the definition or card open with an
inline error on failure. Startup preserves device cards/mastery while importing
valid cloud-only cards. Unreadable saved data offers Retry in Notebook and blocks
vocabulary changes and incomplete combined export/upload.

The earlier per-account vocabulary array is preserved as the migration source.
No new SQL migration is required. Export before upgrading/downgrading and keep
Folio Dev installed. See the [vocabulary rollout and limits](docs/vocabulary-storage.md)
and [phone checks](docs/android-testing.md#vocabulary-and-mastery-storage-step-13).
