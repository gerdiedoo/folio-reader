# Folio Reader review

This is the pre-release assessment. See [1.1.11 release notes](release-1.1.11.md) for the changes implemented in response, current limitations and remaining device checks.

## Verdict

Folio works best when a reader can open the last book, find a passage and save an idea without leaving the page. The biggest remaining risk is the difference between seeing a title in the Library and having enough data to read or recover it. Make that distinction obvious before a reader goes offline, changes accounts or replaces a phone.

This review covers the React Native screens, storage, session handling, importers, synchronization, backups, Android configuration, theme values and automated checks. It does not certify phone performance, native accessibility, live Supabase behavior or the appearance of a rendered screen. The priorities below reflect the likely consequence for a reader.

## Changes in this revision

- **Offline launch.** The previous account boundary could wait for a token refresh before mounting the device Library. Folio now reads the current Supabase project's persisted identity in parallel. An expired token can select its local reading space. Server requests still go through Supabase. Sign-out and account changes take precedence over late reads. A missing session opens Guest. Unreadable session data triggers recovery instead of guessing an account.
- **Reading and importing.** The local library and reading clock initialize independently of cloud synchronization. A nonessential lookup for a saved passage during import has a two-second deadline. When it expires, the new copy opens at the beginning. An explicit account restore remains available.
- **Artwork.** Book actions → Edit book → Use EPUB cover previews embedded artwork from the saved EPUB. Save book changes commits a device copy. The preview supports JPEG, PNG, GIF and WebP, including simple HTML or SVG wrappers. A missing original or unsupported cover leaves the existing choice intact.
- **Local files.** Library → Import file accepts EPUB plus five additional document families. Non-EPUB imports generate a text reading copy. Keep the source documents separately. The system share path on Android remains EPUB-only.

## Highest priorities before wider release

### 1. Make offline availability a visible promise

The Downloaded filter and Continue reading already check local page files. That is a strong foundation. The check in `localStore.listAvailableBookIds` looks for filenames. A damaged page cache can therefore appear available until the reader taps Read. The current error sends the reader back to import the file, even when Folio still owns a copy of the source.

**Recommendation** — Offer “Repair from saved file” on the affected book. Rebuild into temporary storage, verify the edition and saved passage, then replace only the damaged cache. If the original is missing, offer a file picker on that same screen. Preserve notes, bookmarks and the old cache on failure. Keep the initial shelf scan cheap.

**Acceptance check** — Damage one page cache on a test installation. In airplane mode, recover that book from its stored file and land at the same passage. Other books should remain readable throughout.

### 2. Give readers a dependable way to move a large library

Account sync carries metadata and saved work. Book list backup restores a list and eligible positions. A portable safety copy carries local reading data and optionally the stored EPUBs. These operations sound similar and have different outcomes. A reader can see “up to date” while the only copy of a book is on the phone. The EPUB importer permits 64 MiB, while a safety copy allows 48 MiB compressed, 96 MiB expanded and a 48 MiB single-asset read limit. One valid import can exceed the export limit.

**Recommendation** — Add a preflight summary showing how many books can be opened on another device and which files will be missing. Offer smaller batches or streaming export and let readers verify a completed copy. Explain that converted text does not preserve the source DOCX, images or layout.

**Acceptance check** — Export a library containing a 50 MiB EPUB and notes. Show the limiting file before export and provide a recovery route that can be verified on a clean installation.

### 3. Separate account identity, sync status and local access

Guest and signed-in storage are deliberately separate. That protects account boundaries but can make a shelf appear empty after sign-in. The account screen explains the distinction. The Library offers much less guidance. The green “Signed in” badge can coexist with an outstanding refresh. The current session is stored in AsyncStorage. Anyone using an unlocked device with a retained session can read that local space offline.

**Recommendation** — Identify the active space on empty and recovery screens. Show the last successful sync and pending changes independently of local reading availability. Consider an optional device lock for private libraries. Review credential storage and plan a tested migration before changing the session store. Verify that account A never appears after a switch to B, including queued imports.

## Reading experience and interface

| Area | What works | What to improve next |
| --- | --- | --- |
| Library | The virtualized shelf, list and grid choices, accent-insensitive search and local resume reduce friction. | Place Continue reading ahead of statistics by default. With large type, the summary, catalog actions, format explanation and two rows of controls can push books well below the initial viewport. Put format guidance in an expandable import sheet. |
| Reader | Scroll, Pages and Line modes serve distinct reading styles. Edition-specific anchors protect passage recovery. | Use a consistent term for passage, page and location in the progress controls. Show a short sample when changing modes so readers can see what stays fixed. |
| Reading statistics | Foreground minutes pause for several overlays. | The timer updates minutes, but no active code increments streakDays. New readers can keep seeing zero. Define a qualifying day, persist dated reading events, and test midnight, missed days and changes of time zone. Until then, hide the streak. |
| Covers | Original art can now replace a remote or custom thumbnail without a network request. | The global cover setting can appear ineffective because the EPUB parser assigns an explicit image style and the shelf prefers each book's style. Add “Follow library setting” and separate the image source from the presentation style. |
| Notes and vocabulary | Passage links, reflections and review cards make this more useful than a passive reader. | Make it clear when a definition is bundled or requires the network. Cache successful lookups where licensing allows. Keep writing a personal definition available when a lookup fails. |
| Discovery | The catalog distinguishes a work from an available edition and supports multiple providers. | Lead with readable editions, language and source. Hide provider-specific controls until requested. Treat checked availability as a previous result, separate from a downloaded copy. |
| Community and privacy | Explicit publishing and separate profile controls are valuable. | Show who can see a quote and any attached personal note immediately before publication. Keep community failures isolated from local book details. Explain when imported document titles or annotations can sync to an account. |

## Accessibility and visual design

The reading palette is a strength. Calculated contrast for the foreground and background pairs in `src/theme.ts` is 14.36∶1 for Parchment, 17.43∶1 for White, 11.63∶1 for Sepia and 12.09∶1 for Charcoal. These values concern unhighlighted body text only. The 11-point “Signed in” badge uses #059669 on #F1EDE6 in Parchment, about 3.23∶1, below the 4.5∶1 normal-text target. Use a darker green for the label or use the main text color and retain the green dot.

The reader exposes passage actions, headings and links to assistive technology. The shelf accounts for font scaling. Check TalkBack and VoiceOver focus through book actions, the cover editor, a failed import and the return to the same shelf row. At 200% text size, verify that the keyboard leaves Save and Cancel reachable and that a long book title can be read in full in details. Test highlighted text and selection handles on every paper color.

## Engineering and reliability

- **Format fidelity.** The new converters prioritize reading text. Markdown headings work, but inline punctuation can remain. DOCX extracts main-body text, FB2 extracts body text, and HTML ignores active content and remote artwork. Overall layout, diagrams, footnotes outside the main document and table relationships can be lost. Add a preview and import summary before supporting complex academic documents. PDF needs a dedicated fixed-layout viewer, selection model and separate OCR plan for scans.
- **Storage and performance.** The two-book memory cache and lazy opening are good decisions. Full-document ZIP expansion, parsing, serialization and cover previews can still consume substantial memory. Profile peak memory and time to first page on a low-memory Android phone. Test long unbroken paragraphs and illustrated books. Clean up old imported cover files when the user removes a book after changing its artwork.
- **Privacy and permissions.** Android configuration explicitly requests RECORD_AUDIO. I found text-to-speech and image picking but no recording workflow in the app source. Verify the merged release manifest and remove the permission if unused, including any permission added by a plugin.
- **Maintenance.** App.tsx coordinates reading space recovery, account changes, navigation, import, backup and timers. LibraryView and ReaderView each exceed 1,400 lines. Extract the import controller and reading clock first. Keep storage acknowledgements, cancellation and late account-event tests as the contract. The README's Expo Go guidance also conflicts with the native Android inbox requirement.
- **Testing.** File fixtures and component handler tests catch regressions well. Add a standalone device test that turns networking off before process launch. A successful Metro export cannot verify installed-app startup, native filesystem behavior, screen-reader focus or real reconnect conflicts.

## Release checklist

1. Install a standalone build with the JavaScript bundle included. In Guest, import a book, bookmark a passage, force-stop, enable airplane mode and relaunch. Verify the same passage and a new bookmark after another restart.
2. Repeat in a signed-in space whose access token has expired. Leave the phone offline beyond the refresh retry window. Verify the shelf stays open, the clock advances and a highlight survives restart. Reconnect and check that it syncs once.
3. Sign out, then open Guest offline. Verify private titles remain absent. Switch accounts while an old lookup is pending and check the selected space again.
4. Replace a cover with a URL, turn networking off, preview the EPUB artwork, cancel, then repeat and save. Verify the thumbnail survives restart and a book without artwork reports a helpful message.
5. Import each additional format from device storage. Compare opening and closing lines, non-Latin text, heading order and bookmarks. Reject empty, oversized and protected files without leaving a phantom shelf entry.
6. Restore a safety copy on a second device with no internet. Count readable books and check a note, a bookmark, a custom cover and a converted document against the source phone.
