# Browser downloads and EPUB handoff

Browse book details include **Search Anna’s Archive**, which opens the system
browser with the selected title and author. It is an external search, not a
verified download source. Folio does not fetch files or check availability there.

In 1.1.5, **Search addresses** holds a removable list rather than two fixed
presets. A previously entered custom address migrates into a selected row; the
two former default domains are removed. Save address adds/selects a row without
closing the chooser. Tap a saved row to select it, or its trash icon to remove it.
Deleting the selected address clears the selection; the next book search opens
the chooser. A saved empty list stays empty after restarting.

Addresses save locally per reading space, with read-back confirmation and queued
edits. Invalid input stays editable. An uncertain storage write pauses editing
until Reload confirms what was saved. No Supabase schema change is needed.

**Find addresses** requests `https://open-slum.org/` on the user's device, only
when explicitly pressed. It reads Anna-brand HTTPS links from HTML, embedded
link data, or visible hostnames, and offers them as suggestions to save. It does
not substitute guessed mirrors or claim that every listed address works on the
user's network. **open-slum.org ↗** opens the actual directory in the system
browser; users can paste a base HTTPS address if automatic reading fails.
**Open site** opens a draft or selected site without saving the draft.

The cloud environment returned HTTP 403 for open-slum.org, so its live contents
and current page structure could not be verified here. Regression fixtures cover
link parsing, cancellation, directory errors, saved rows, migration, selection,
removal, write failures, and empty-list persistence. Current directory availability
and browser/provider behavior need checking on the phone.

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

The full 1.1.0 emulator journey subsequently
[passed](https://github.com/gerdiedoo/folio-reader/actions/runs/46940152322)
after its Library helper was corrected to scroll to virtualized rows. Earlier
direct ADB intents could not grant document access from root; the test uses
Android Files instead.

The external search URL and browser-launch failure handling have regression
coverage. Live Anna's Archive availability, browser download behavior, phone
TalkBack, and iOS file handoff were not verified. Android requires the explicit
Open/Share action; it does not silently watch the Downloads folder.
