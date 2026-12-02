# Folio 1.0.2

Includes the compact Edit book link, smaller thumbnail edit face and visible
Settings version introduced in 1.0.1. Title and author fields now disable automatic
capitalization, correction and spellchecking, preserving deliberate name/title
casing rather than accepting keyboard replacements. Saved metadata still only
normalizes whitespace. The original EPUB and book identity remain unchanged.

The 1.0.1 Android journey saved edited metadata and cover, restarted, and confirmed
identity and progress. When restoring the original fixture author, the keyboard
changed "Folio test fixture" to "Folio Test fixture" and the exact-text assertion
failed. This release fixes the input configuration rather than weakening that
assertion. The existing native check verifies the same exact original spelling.

The release version advances to 1.0.2 because the previous APK was already shared.
The main workflow validates the actual manifest version before uploading the
versioned download; Settings displays the same version for installation checking.

## Verification

Local validation passed all 684 Node regressions, TypeScript, and Android Hermes
export. [Main build](https://github.com/gerdiedoo/folio-reader/actions/runs/46865669192)
passed package, signing and actual manifest-version checks for 1.0.2. The
[installable main APK](https://github.com/gerdiedoo/folio-reader/actions/runs/46865669192/artifacts/15596676572)
ZIP is named folio-main-apk-1.0.2 and contains folio.apk.

The Android job's recorded editor check passed title/author editing, combined
cover save, process restart, identity/source fingerprint and reading-position
preservation. The original fixture author was restored with its exact case,
confirming the capitalization correction without weakening the assertion.
Completion, Finished membership and annual count checks also passed.

The complete Android smoke job is NOT green: the later Library search test sent
its first F once, but the focused editor remained empty. This repeated input
failure is recorded separately; neither an emulator-only cause nor normal-phone
search reliability has been established by this run. Book editor success must
not be presented as success for the entire Android journey. Real-phone install
confirmation uses Folio 1.0.2 at the bottom of Settings; do not clear app data.
