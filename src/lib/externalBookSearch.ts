export function annaArchiveSearchUrl(book: { title: string; author: string }): string {
  const title = book.title.replace(/\s+/g, ' ').trim();
  if (!title) throw Error('This book needs a title before searching.');
  const value = book.author.replace(/\s+/g, ' ').trim();
  const author = /^unknown(?: author)?$/i.test(value) ? '' : value;
  const query = [...[title, author].filter(Boolean).join(' ')].slice(0, 400).join('');
  return `https://annas-archive.org/search?q=${encodeURIComponent(query)}`;
}
