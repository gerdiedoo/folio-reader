# Folio 1.1.11

## Read offline

The standalone app can open the current local reading space while the account service is unreachable. A previously signed-in account needs its saved session. Signing out returns to Guest. Each space has its own library. A title in a synced list still needs text on this device.

Continue reading appears before statistics. The Library header shows the active space and file count. Downloaded filters by saved page files. Account shows synchronization status and the last successful check. A minute of foreground reading counts toward a local calendar day. Reading on consecutive days extends the streak. Yesterday's streak remains visible until the end of today.

In Account and backup, enable Device lock to require device authentication on startup and after backgrounding the app. This is optional, applies to all reading spaces on this installation, and requires a working device authentication method. It does not encrypt backups or replace the account login.

## Recover a book

If reading text is missing or fails to open, go to book details. Choose **Repair from saved file** or **Choose matching file**. Folio verifies the edition fingerprint, number of passages and the saved anchor before replacing the cache. A failed write rolls back. Older copies without an edition identifier require separate import. Keep the same filename when re-importing converted documents whose title came from the filename.

## Back up a large collection

Account and backup shows which books have reading files, missing originals, and an estimate before compression. The estimate excludes the manifest and notes. Choose a group of books, export the ZIP, then repeat for the next group. A partial export includes the selected books and their associated notes, vocabulary and bookmarks. Keep all ZIPs. Review each with **Choose a copy** before changing phones.

For an EPUB over 48 MiB, choose **Save original separately** and save it in a trusted location. Turn off **Include original EPUB files** and export the text and notes. Keep the original alongside the ZIP. This avoids loading a large original into a second archive in memory. The archive limits remain 48 MiB compressed, 96 MiB expanded and 350 books per ZIP.

## Personalize reading

- Open Book actions → Edit book to use embedded artwork, a personal photo or a linked image. Choose **Follow library setting** to inherit later global cover changes. Existing intentional overrides are kept.
- Library → Import file supports reflowable EPUBs and text copies of TXT, Markdown, HTML, FB2 and DOCX. Review the text preview before adding a converted book. Android sharing into Folio still accepts EPUBs only.
- Dictionary searches use saved vocabulary on this device before network lookup. You can enter a personal definition when offline. Saving a card or note may sync it privately to your signed-in account. Adding text to a community list requires a separate audience confirmation.
- The Android build blocks microphone permission. Voice output and image selection remain available.

## Remaining checks

Verify device authentication and account switching on a physical phone. Test an expired session in airplane mode, reconnect with unsynced edits, and compare a restored collection on another phone. Run TalkBack and VoiceOver with large text. Measure large illustrated books on lower-memory devices. Full fixed-layout PDF, OCR, third-party definition caching and credential-storage migration remain separate work.
