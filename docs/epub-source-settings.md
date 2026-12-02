# EPUB source choices

In Settings, swipe the category row to **Book sources**. Each switch controls
whether Folio checks that provider in Browse book details. To check Standard
Ebooks alone, leave its switch on and turn the other providers off.

The same choices grey out and disable the provider's Browse filter. **All books**
continues to use Open Library for catalog metadata and cover images. Disabling
all EPUB providers keeps that catalog usable and shows a message in book details
instead of starting availability requests. Manual EPUB imports and existing
Library books remain available.

Choices save automatically, separately for each Guest/account reading space on
this device. They survive closing Settings and restarting the app. All existing
providers start enabled when no choices have been saved. Explicit choices form
an allowlist: a newly added provider will not silently join an existing selection.
These device preferences are not included in cloud sync or portable backups and
require no Supabase schema change.

Automatic checks wait until saved choices load. An uncertain save or failed load
pauses checks and exposes Retry; Folio does not substitute all providers after an
error. Turning a source off cancels its active availability checks and ignores
late results. Cached Checked EPUBs are filtered by enabled providers. Source-only
metadata is also gated, so a cached row cannot trigger a disabled provider's
request. Already queued downloads can finish; this setting controls new checks,
filters and download selections rather than deleting saved work.

The Edit book action now resolves to the bundled Material Icons pencil glyph.
Reader chapter decoration is documented in [chapter-navigation.md](chapter-navigation.md).
