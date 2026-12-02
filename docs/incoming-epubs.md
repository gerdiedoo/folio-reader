# Browser downloads and EPUB handoff

Browse book details include **Search Anna’s Archive**, which opens the system
browser with the selected title and author. It is an external search, not a
verified download source. Folio does not fetch files or check availability there.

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
generic-MIME Share, duplicate suppression, original-file preservation, and
unchanged progress in another book. The same Android journey samples rendered
reader control and label colors after switching to Charcoal and Sepia. Actual
browser/provider behavior and TalkBack still need phone testing.
