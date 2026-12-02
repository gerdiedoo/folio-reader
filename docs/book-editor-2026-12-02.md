# Book details and cover editor

Customize cover is now Edit book, available from book details and the thumbnail
edit button. Title and author fields sit above the existing image/typographic
controls. The preview reflects unsaved metadata, including the typographic cover.
Save and Cancel stay in a fixed footer; the form scrolls with the keyboard open.
An empty title is rejected; an unknown author can remain blank. Whitespace is
normalized on save. Cancelling does not write edits or picked photos.

Title, author, accessible cover description and cover fields save in one library
patch before UI publication. The same book ID, original EPUB, source fingerprint,
progress, completion and annotations remain associated with the book. This edits
Folio metadata; it does not rewrite the embedded metadata in the original EPUB.
Existing account synchronization and backup paths already carry title and author;
no schema migration is introduced. Failed writes retain the draft and previous
confirmed metadata. Duplicate saves and dismissal are blocked during a save.

Local validation: 683 Node regressions, TypeScript, thirteen Python Android-helper
checks and the Android Hermes bundle export. The expanded Android Guest journey
edits title/author/cover, restarts, checks durability and identity/progress, then
restores fixture metadata before the existing reader/recovery checks.

The user reported every row passed the main project's read-only backend setup
check. Live Google consent/return and two-device conflict tests remain separate.

## Verified main APK

[Main build and complete Android journey](https://github.com/gerdiedoo/folio-reader/actions/runs/46842669207)
passed. The Guest journey edited title, author and cloth cover, restarted Folio,
checked native saved metadata, identity, source fingerprint and reading position,
then restored fixture metadata and completed the search, bookmark, reading-recovery,
reflection and archive checks. [Download the main APK](https://github.com/gerdiedoo/folio-reader/actions/runs/46842669207/artifacts/15584418666);
the ZIP contains `folio.apk`.

The native script targets EditText controls explicitly so preview text cannot
satisfy input assertions. It waits for cleared fields and types each character
once at a normal keyboard pace, checking the first character and complete value.
This verifies paced hardware-key input; it is not a rapid-input stress test or a
substitute for real-phone soft-keyboard and TalkBack testing. Both workflows allow
fifteen minutes for the expanded journey. Known compiled APKs are reused only when
all application inputs and selected compiler settings match; changes to those
inputs or unavailable artifacts still require compilation. No application code
changed during the verification-helper corrections.
