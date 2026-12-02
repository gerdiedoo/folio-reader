# Folio 1.0.1

The Edit book action in details is now a compact pencil-and-text link without a
filled full-width background. Thumbnail editing uses a 28-point rounded-square
face inside the existing 48-point target; list mode uses the active theme palette.
Title/author editing, image/cloth choices and transactional persistence are kept.

This release also makes installation identifiable after the report that the
installed main app still showed the previous cover-only interface. Settings shows
Folio 1.0.1 (or Folio Dev 1.0.1), and Android's version name is incremented to 1.0.1.
The main workflow compares the actual APK manifest version with app.json and
rejects a mismatch before uploading. Its download ZIP includes the verified
version in the artifact name. The source-revision summary now uses the actual
cache baseline when an APK is reused, instead of an outdated hardcoded revision.
The previous linked APK did pass the Edit book native journey; that alone did not
establish which binary was running on the user's phone. The new visible version
provides a concrete installation check without clearing the user's library.

Local checks: 684 regression tests and TypeScript pass, including a shell-level
APK version guard check that rejects an older manifest before signature checking.
The release changes application build inputs, so the older APK cannot be reused.
