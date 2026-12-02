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
