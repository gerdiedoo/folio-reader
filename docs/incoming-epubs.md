# Browser downloads and EPUB handoff

Browse book details include **Search Anna’s Archive**, which opens the system
browser with the selected title and author. It is an external search, not a
verified download source. Folio does not fetch files or check availability there.

In 1.1.1, the address beside the search action opens an address selector. The
default is the user-supplied `https://annasarchive.io/`; the previous
`https://annas-archive.org/` remains selectable. Users can save another base HTTPS
address. The choice is stored locally for the reading space and confirmed before
the selector closes. **Open site** opens the draft address in the browser without
saving it, so users can check it on their own network. These choices are addresses,
not an independently verified mirror list. The cloud development environment
cannot check their live availability.

On Android, download an EPUB, then choose **Open with Folio** or **Share → Folio**
(**Folio Dev** when testing the development app). Android grants access to that
chosen file. Folio copies it to private storage, imports it, and updates Library.
It cannot monitor or silently import arbitrary browser downloads. On iOS, use
**Import EPUB** in Library after downloading.

The Android receiver requires a new native APK. Existing APKs and Expo Go keep
the manual Library importer. No storage permission is added. Only content URIs
handed to the app are accepted; the browser's original download is retained.
Pending files are limited to 64 MB each and 128 MB total, with eight queued items.

Imports use the current reading space, the existing durable import journal, and
the EPUB's original-byte fingerprint. Sharing an identical file again opens the
existing book without resetting progress. Once claimed, pending files remain
bound to that reading space. Failures appear in Library with retry or dismissal;
an interrupted copy must be shared again. Reader and notebook drafts are not
replaced by incoming book details.

Verification includes source regression tests, Expo autolinking and generated
manifest inspection, and Android smoke checks for warm Open, cold Share,
duplicate suppression, original-file preservation, and
unchanged progress in another book. The same Android journey samples rendered
reader control and label colors after switching to Charcoal and Sepia. Actual
browser/provider behavior and TalkBack still need phone testing.

## Verified on 2 December 2026

The Folio Dev 1.1.0 APK was compiled from
`d7ded141ca8fbf6ae481d46dab696befd14ff451` and reused only after checking all
application and compiler inputs. Later commits update device checks and this
record. [Download the verified APK ZIP](https://github.com/gerdiedoo/folio-reader/actions/runs/46936862341/artifacts/15638580456).

- All 697 application regression tests and TypeScript checking passed. Android
  and iOS Hermes exports passed; all 13 emulator-helper unit tests passed.
- [Native theme checks](https://github.com/gerdiedoo/folio-reader/actions/runs/46933014811/job/143649132798)
  verified actual Charcoal and Sepia control backgrounds and title/footer ink.
  Completion and combined book editing also survived process restarts.
- [Native incoming-file checks](https://github.com/gerdiedoo/folio-reader/actions/runs/46936862341/job/143662023196)
  passed warm Files Open, cold Files Share, duplicate suppression, original
  download preservation, and retention of another book's stored position.
  Android supplied real document permissions through the Files UI.

The full emulator journey has not passed in this batch. The latest run stopped
after the incoming-file checks when its Library helper searched for a virtualized
book below the visible rows. That helper now scrolls while finding the book; its
combined emulator rerun remains pending. Earlier direct ADB intents could not
grant document access from root; the test uses Android Files instead.

The external search URL and browser-launch failure handling have regression
coverage. Live Anna's Archive availability, browser download behavior, phone
TalkBack, and iOS file handoff were not verified. Android requires the explicit
Open/Share action; it does not silently watch the Downloads folder.
