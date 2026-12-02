import type { BookContentPage, BookSection } from '../types';
import type { EpubNavigationEntry } from './epubNavigation';

/** Decorative labels come only from the book's navigation or source heading. */
export function chapterBannerLabel(title: string): string {
  const prefix = title.split(/\s*[:·]\s*|\s+[—–]\s+/u)[0].trim();
  return /^(?:(?:chapter|part|book)\s+.+|\d+|[ivxlcdm]+)$/iu.test(prefix) ? prefix : title;
}

export const wordsInFirstBlock = (page: BookContentPage) => (page.dropCap + page.paragraph1).match(/\S+/gu)?.length ?? 0;
export function chapterTitleAtWord(page: BookContentPage, word = 0): string {
  let title = page.section?.title ?? page.chapterNumber;
  for (const start of page.sectionStarts ?? []) if (start.block === 0 || word >= wordsInFirstBlock(page)) title = start.section.title;
  return title;
}
export function chapterTitleForQuote(page: BookContentPage, quote: string): string {
  if (!page.section) return page.chapterTitle;
  return chapterTitleAtWord(page, (page.dropCap + page.paragraph1).includes(quote) ? 0 : wordsInFirstBlock(page));
}
export function validBookSection(value: unknown): value is BookSection {
  const s = value as BookSection;
  return Boolean(s) && s.version === 1 && typeof s.id === 'string' && s.id.length > 0 && s.id.length <= 2500 &&
    typeof s.title === 'string' && s.title.trim().length > 0 && s.title.length <= 1000 && Number.isInteger(s.depth) && s.depth >= 0 && s.depth <= 12;
}

/** Change navigation metadata only: text, source paths, page numbers and anchors stay intact. */
export function withBookChapters(pages: BookContentPage[], navigation: EpubNavigationEntry[] = []): BookContentPage[] {
  if (!pages.length || !pages.every(page => page.source && page.rich)) return pages;
  const blocks = pages.flatMap((page, index) => page.rich!.flatMap((rich, block) => rich ? [{ rich, index, block: block as 0 | 1, href: page.source!.href }] : []));
  if (!blocks.length) return pages;
  const files = new Map<string, number>(), targets = new Map<string, number>();
  blocks.forEach((b, at) => {
    if (!files.has(b.href)) files.set(b.href, at);
    for (const id of b.rich.targets) if (!targets.has(`${b.href}#${id}`)) targets.set(`${b.href}#${id}`, at);
  });
  const starts = new Map<number, BookSection[]>(), covered = new Set<string>();
  const add = (at: number, section: BookSection) => {
    const list = starts.get(at) ?? [];
    if (list.length < 100 && !list.some(s => s.title === section.title && s.depth === section.depth)) list.push(section);
    starts.set(at, list);
  };
  navigation.forEach((entry, i) => {
    const hash = entry.href.indexOf('#'), file = hash < 0 ? entry.href : entry.href.slice(0, hash);
    const at = hash < 0 ? files.get(file) : targets.get(entry.href);
    if (at === undefined) return;
    add(at, { version: 1, id: `nav:${i}:${entry.href}`, title: entry.title, depth: entry.depth }); covered.add(file);
  });
  blocks.forEach((b, at) => {
    if (covered.has(b.href) || b.rich.kind !== 'heading') return;
    // A separate numeric heading followed by its title is one source heading.
    const previous = blocks[at - 1];
    if (previous?.href === b.href && previous.rich.kind === 'heading' && /^(?:\d+|[ivxlcdm]+|(?:chapter|part)\s+[\p{L}\p{N}]+)[.:]?$/iu.test(previous.rich.text.trim()) && (previous.rich.level ?? 1) < (b.rich.level ?? 1)) return;
    const next = blocks[at + 1];
    const join = next?.href === b.href && next.rich.kind === 'heading' && /^(?:\d+|[ivxlcdm]+|(?:chapter|part)\s+[\p{L}\p{N}]+)[.:]?$/iu.test(b.rich.text.trim()) && (next.rich.level ?? 1) > (b.rich.level ?? 1);
    const title = (b.rich.text + (join ? ` · ${next.rich.text}` : '')).slice(0, 1000);
    add(at, { version: 1, id: `heading:${b.index}:${b.block}:${b.href}`, title, depth: Math.min(12, Math.max(0, (b.rich.level ?? 1) - 1)) });
  });
  for (const [file, at] of files) if (!starts.has(at)) add(at, { version: 1, id: `document:${file}`, title: 'Book text', depth: 0 });
  const result: BookContentPage[] = pages.map(page => ({ ...page, section: undefined, sectionStarts: [] }));
  let current: BookSection | undefined;
  blocks.forEach((b, at) => {
    const list = starts.get(at)?.sort((a,b) => a.depth - b.depth);
    if (list) {
      result[b.index].sectionStarts!.push(...list.map(section => ({ block: b.block, section })));
      current = list[list.length - 1];
    }
    if (current && (b.block === 0 || !result[b.index].section)) {
      result[b.index].section = current; result[b.index].chapterTitle = current.title; result[b.index].chapterNumber = current.title;
    }
  });
  return result;
}

export interface ReadingChapter { id?: string; number: string; title: string; depth?: number; startIndex: number; wordOffset: number; pageCount: number }
export function readingChapters(pages: BookContentPage[]): ReadingChapter[] {
  const chapters: ReadingChapter[] = [];
  pages.forEach((page, index) => {
    if (page.sectionStarts) {
      if (index === 0 && !page.sectionStarts.length) chapters.push({ id: page.section?.id, number: page.section?.title ?? page.chapterNumber,
        title: page.section?.title ?? page.chapterTitle, depth: page.section?.depth ?? 0, startIndex: 0, wordOffset: 0, pageCount: 1 });
      for (const start of page.sectionStarts) chapters.push({ id: start.section.id, number: start.section.title, title: start.section.title,
        depth: start.section.depth, startIndex: index, wordOffset: start.block === 1 ? wordsInFirstBlock(page) : 0, pageCount: 1 });
    } else {
      const last = chapters[chapters.length - 1];
      if (!last || page.chapterNumber !== last.number || page.chapterTitle !== last.title)
        chapters.push({ number: page.chapterNumber, title: page.chapterTitle, startIndex: index, wordOffset: 0, pageCount: 1 });
    }
  });
  const parents: number[] = [];
  chapters.forEach((chapter, index) => {
    while (parents.length && (chapters[parents[parents.length - 1]].depth ?? 0) >= (chapter.depth ?? 0)) {
      const previous = chapters[parents.pop()!];
      previous.pageCount = Math.max(1, chapter.startIndex + (chapter.wordOffset > 0 ? 1 : 0) - previous.startIndex);
    }
    parents.push(index);
  });
  for (const index of parents) chapters[index].pageCount = Math.max(1, pages.length - chapters[index].startIndex);
  return chapters;
}
export function readingChapterIndex(chapters: ReadingChapter[], index: number, word: number): number {
  let result = 0;
  chapters.forEach((chapter, at) => { if (chapter.startIndex < index || chapter.startIndex === index && chapter.wordOffset <= word) result = at; });
  return result;
}
