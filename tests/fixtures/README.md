# EPUB corpus

`alice-epubjs.epub` is Alice's Adventures in Wonderland by Lewis Carroll, obtained
unchanged from https://github.com/futurepress/epub.js/blob/master/test/fixtures/alice.epub.
The embedded OPF states “Public domain in the USA” and identifies its source as
https://www.gutenberg.org/files/19033/19033-h/19033-h.htm. This specific illustrated 1916 source edition has ten chapter files; it is not
a claim of equivalence with every edition of the novel. The complete original
EPUB, including metadata, illustrations and source notices, is retained. The
536,540-byte fixture is test data and is not bundled as an application asset.

Parser checks use actual ZIP/XML/XHTML dependencies with native filesystem APIs
mocked. They assert opening and closing text, chapter coverage, structured content
version and reading-page preparation. Generated multilingual/poetry/code/table
cases supplement this real book. These checks do not establish publisher-CSS
fidelity, TalkBack usability, phone memory use or performance across all books.
