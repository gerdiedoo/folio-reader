import JSZip from 'jszip';
import { parse, NodeType, type Node, type HTMLElement } from 'node-html-parser';
import { createEpubAssets } from './epubAssets';

export const documentTypes = 'EPUB, TXT, Markdown, HTML, FB2 or DOCX';
const maxText = 4 * 1024 * 1024;
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

export function documentFormat(name: string) {
  const extension = name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
  if (!extension || !['epub','txt','md','markdown','html','htm','xhtml','fb2','docx'].includes(extension)) {
    throw Error(`Choose a supported file (${documentTypes}).`);
  }
  return extension;
}

export function checkDocumentSize(size: number, format: string) {
  const limit = format === 'docx' ? 16 : 4;
  if (size > limit * 1024 * 1024) throw Error(`This document exceeds the ${limit} MB import limit.`);
}

/** Extract reading text only. Never render publisher markup or request linked resources. */
function markupText(source: string, format: string, add: (text: string, heading?: number) => void) {
  const doc = parse(source);
  const word = format === 'docx', fiction = format === 'fb2';
  const tag = (n: Node) => (n as HTMLElement).rawTagName?.toLowerCase().split(':').pop() ?? '';
  const bodies = word ? doc.querySelectorAll('*').filter(el => tag(el) === 'body') : doc.querySelectorAll('body');
  if ((word || fiction) && !bodies.length) throw Error('This document has no readable body.');
  const title = fiction ? doc.querySelector('book-title')?.text : word ? undefined : doc.querySelector('title')?.text;
  const author = fiction ? doc.querySelector('title-info author')?.structuredText : undefined;
  const blocks = new Set(['p','div','section','article','aside','blockquote','li','pre','tr','td','th','br','hr','v','subtitle','title','text-author']);
  const skip = new Set(['head','script','style','noscript','template','iframe','svg','object','binary','description','deltext','instrtext']);
  let line = '';
  const flush = (level: number) => { add(line, level); line = ''; };
  function visit(n: Node, level = 0, depth = 0) {
    if (depth > 128) throw Error('This document has too many nested elements.');
    if (n.nodeType === NodeType.TEXT_NODE) { if (!word) line += n.text; return; }
    const key = tag(n);
    if (skip.has(key)) return;
    if (word && key === 't') { line += n.text; return; }
    if (word && (key === 'tab' || key === 'br')) { line += ' '; return; }
    if (key === 'img') { line += ' ' + ((n as HTMLElement).getAttribute('alt') || '') + ' '; return; }
    const heading = /^h[1-6]$/.test(key) ? Number(key[1]) : fiction && key === 'title' ? 1 : level;
    const boundary = blocks.has(key) || heading !== level;
    if (boundary) flush(level);
    for (const child of n.childNodes) visit(child, heading, depth + 1);
    if (boundary) flush(heading);
  }
  for (const body of bodies.length ? bodies : [doc]) { visit(body); flush(0); }
  return { title, author };
}

/** Reuse the EPUB storage, page, recovery and backup paths. Fixed ZIP dates
 * keep edition fingerprints stable when the same file is imported again. */
export async function readingCopy(name: string, bytes: Uint8Array) {
  const format = documentFormat(name);
  checkDocumentSize(bytes.length, format);
  if (format === 'docx') {
    const archive = await JSZip.loadAsync(bytes).catch(() => { throw Error('Could not open this DOCX. Choose an unprotected Word document.'); });
    const xml = await createEpubAssets(archive).readBytes('word/document.xml', maxText);
    if (!xml) throw Error('This DOCX is missing the main document.');
    bytes = xml;
  }
  let source = await new JSZip().file('text', bytes).file('text')!.async('string');
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd]/.test(source)) throw Error('Choose a UTF-8 text document without binary content.');
  source = source.replace(/^\ufeff/, '');
  const content: string[] = [];
  function add(text: string, heading = 0) {
    const value = clean(text);
    if (!value) return;
    if (content.length >= 30000) throw Error('This document has too many paragraphs. Split it into smaller files.');
    const tag = heading ? 'h' + heading : 'p';
    content.push(`<${tag}>${escape(value)}</${tag}>`);
  }
  let title = name.replace(/\.[^.]+$/, ''), author = '';
  if (['md','markdown','txt'].includes(format)) {
    for (const line of source.split(/\r\n?|\n/)) {
      const heading = format !== 'txt' && line.match(/^(#{1,6})\s+(.+)$/);
      if (heading) add(heading[2], heading[1].length);
      else add(line);
    }
  } else {
    const metadata = markupText(source, format, add);
    title = clean(metadata.title || '') || title;
    author = clean(metadata.author || '');
  }
  if (!content.length) throw Error('No readable text found. Image-only documents need text recognition first.');
  const zip = new JSZip();
  const file = (path: string, data: string) => zip.file(path, data, { date: new Date('2000-01-01T00:00:00Z'), createFolders: false });
  file('mimetype', 'application/epub+zip');
  file('META-INF/container.xml', '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  file('book.opf', `<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escape(title)}</dc:title><dc:creator>${escape(author)}</dc:creator></metadata><manifest><item id="text" href="text.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="text"/></spine></package>`);
  file('text.xhtml', `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${escape(title)}</title></head><body>${content.join('\n')}</body></html>`);
  return zip.generateAsync({ type: 'uint8array' });
}
