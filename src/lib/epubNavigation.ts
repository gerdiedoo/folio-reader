import { parse } from 'node-html-parser';
import { XMLParser } from 'fast-xml-parser';
import { epubLink, epubPath } from './epubStructure';

export interface EpubNavigationEntry { href: string; title: string; depth: number }
interface Item { href: string; mediaType: string; properties: string }
const array = (v: any): any[] => v == null ? [] : Array.isArray(v) ? v : [v];
const text = (v: any): string => typeof v === 'object' && v ? text(v['#text']) : String(v ?? '').replace(/\s+/g, ' ').trim();

/** Read only the book's TOC, never landmarks, page-list, or external links. */
export async function readEpubNavigation(manifest: Record<string, Item>, base: string, spineToc: string | undefined,
  read: (path: string) => Promise<string | null | undefined>): Promise<EpubNavigationEntry[]> {
  const entries: EpubNavigationEntry[] = [];
  const add = (document: string, href: string, title: string, depth: number) => {
    const target = epubLink(document, href), label = title.replace(/\s+/g, ' ').trim();
    if (target && !/^https?:/i.test(target) && target.length <= 2000 && label && label.length <= 1000 && entries.length < 5000)
      entries.push({ href: target, title: label, depth: Math.min(12, depth) });
  };
  for (const item of Object.values(manifest).filter(item => item.properties.split(/\s+/).includes('nav'))) {
    try {
      const path = epubPath(base, item.href), source = await read(path); if (!source) continue;
      const root = parse(source), navs = root.querySelectorAll('nav');
      const toc = navs.find(nav => (nav.getAttribute('epub:type') ?? '').split(/\s+/).includes('toc') || nav.getAttribute('role') === 'doc-toc')
        ?? (navs.length === 1 && !/(?:landmarks|page-list)/.test(navs[0].getAttribute('epub:type') ?? '') ? navs[0] : undefined);
      if (!toc) continue;
      for (const link of toc.querySelectorAll('a')) {
        let depth = -1;
        for (let parent = link.parentNode; parent && parent !== toc; parent = parent.parentNode) if (parent.rawTagName?.toLowerCase() === 'li') depth++;
        add(path, link.getAttribute('href') ?? '', link.text, Math.max(0, depth));
      }
      if (entries.length) return entries;
    } catch { /* A damaged optional TOC must not discard readable book content. */ }
  }
  const ncx = manifest[spineToc ?? ''] ?? Object.values(manifest).find(item => item.mediaType === 'application/x-dtbncx+xml');
  if (ncx) {
    try {
      const path = epubPath(base, ncx.href), source = await read(path); if (!source) return entries;
      const xml = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true }).parse(source);
      const visit = (points: any, depth: number) => {
        if (depth > 12 || entries.length >= 5000) return;
        for (const point of array(points)) {
          add(path, point.content?.['@_src'] ?? '', text(point.navLabel?.text), depth);
          visit(point.navPoint, depth + 1);
        }
      };
      visit(xml.ncx?.navMap?.navPoint, 0);
    } catch { /* Fall back to the original document headings. */ }
  }
  return entries;
}
