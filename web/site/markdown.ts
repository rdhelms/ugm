// The articles in articles/ and their Markdown, rendered to HTML at build. Every character of the source reaches
// the HTML escaped; markup comes only from the constructs below, and a source that uses anything else that looks
// like markup the format leaves out is refused with its file and line.
//
// The format of an article: the file is articles/YYYY-MM-DD-slug.md; its first line is `# Title`; the first
// paragraph after the title is its summary. Its body holds `##` and `###` headings, paragraphs, `-` and `1.` lists
// (an item continues on the lines indented under it), fenced code blocks, `>` blockquotes, and, inside text,
// [links](url), *emphasis*, **strong** and `inline code`. A backslash before a punctuation character makes it
// literal. No raw HTML (it is shown as text) and no images.

export const escape = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export class MarkdownError extends Error {}

// A link's target: an absolute http or https URL, a path on this site, a fragment, or a path relative to the page.
// Any other scheme (javascript:, data:, mailto: and the rest) is refused.
function target(url: string, where: string): string {
  if (/^https?:\/\/[^\s]+$/i.test(url) || /^[^\s:]*$/.test(url) || /^[^\s:]*[/?#][^\s]*$/.test(url)) return url;
  throw new MarkdownError(`${where}: the link target "${url}" is not an http(s) URL, a path or a fragment`);
}

// Inline text as HTML (`html`) or as plain text with the markup taken out (`text`, already escaped for HTML).
export function inline(s: string, where = 'text', mode: 'html' | 'text' = 'html', inLink = false): string {
  const tag = (name: string, inner: string, attrs = '') => (mode === 'html' ? `<${name}${attrs}>${inner}</${name}>` : inner);
  let out = '';
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '\\' && i + 1 < s.length && /[!-/:-@[-`{-~]/.test(s[i + 1])) {
      out += escape(s[i + 1]);
      i += 2;
      continue;
    }
    if (c === '`') {
      const end = s.indexOf('`', i + 1);
      if (end > i) {
        out += tag('code', escape(s.slice(i + 1, end)));
        i = end + 1;
        continue;
      }
    }
    if (c === '!' && s[i + 1] === '[') throw new MarkdownError(`${where}: images are not part of the format`);
    if (c === '[' && !inLink) {
      const close = closing(s, i + 1, ']');
      if (close > i && s[close + 1] === '(') {
        const end = s.indexOf(')', close + 2);
        if (end > close) {
          const url = target(s.slice(close + 2, end).trim(), where);
          out += tag('a', inline(s.slice(i + 1, close), where, mode, true), ` href="${escape(url)}"`);
          i = end + 1;
          continue;
        }
      }
    }
    if (c === '*') {
      const strong = s[i + 1] === '*';
      const mark = strong ? '**' : '*';
      const end = findMark(s, i + mark.length, mark);
      if (end > i + mark.length) {
        out += tag(strong ? 'strong' : 'em', inline(s.slice(i + mark.length, end), where, mode, inLink));
        i = end + mark.length;
        continue;
      }
    }
    out += escape(c);
    i++;
  }
  return out;
}

// The index of the `]` that closes the bracket opened before `from`, skipping code spans and nested brackets.
function closing(s: string, from: number, close: string): number {
  let depth = 0;
  for (let i = from; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === '`') {
      const end = s.indexOf('`', i + 1);
      if (end < 0) return -1;
      i = end;
    } else if (s[i] === '[') depth++;
    else if (s[i] === close) {
      if (depth === 0) return i;
      depth--;
    }
  }
  return -1;
}

// The index of the next `mark` (`*` or `**`) at or after `from` that is not inside a code span or escaped; a
// single `*` does not match either half of a `**`.
function findMark(s: string, from: number, mark: string): number {
  for (let i = from; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === '`') {
      const end = s.indexOf('`', i + 1);
      if (end < 0) return -1;
      i = end;
    } else if (mark === '**' && s.startsWith('**', i)) return i;
    else if (mark === '*' && s[i] === '*') {
      if (s[i + 1] === '*') i++;
      else return i;
    }
  }
  return -1;
}

const LIST_ITEM = /^(-|\d+\.)[ \t]+(.*)$/;
const HEADING = /^(#{1,6})[ \t]+(.*)$/;
const FENCE = /^```/;

// Block-level Markdown as HTML. `line` is the number of the first line of `text` in its file; `ids` collects the
// ids given to headings, so that each is unique on the page.
export function blocks(text: string, file: string, line = 1, ids = new Set<string>()): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const where = (n: number) => `${file}:${line + n}`;
  const out: string[] = [];
  let i = 0;
  const startsBlock = (l: string) => l.trim() === '' || HEADING.test(l) || FENCE.test(l) || l.startsWith('>') || LIST_ITEM.test(l);
  while (i < lines.length) {
    const l = lines[i];
    if (l.trim() === '') {
      i++;
      continue;
    }
    const h = HEADING.exec(l);
    if (h) {
      const level = h[1].length;
      if (level !== 2 && level !== 3) throw new MarkdownError(`${where(i)}: the body uses only ## and ### headings`);
      const base = inline(h[2], where(i), 'text').replace(/&[a-z0-9#]+;/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section';
      let id = base;
      for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
      ids.add(id);
      out.push(`<h${level} id="${id}">${inline(h[2], where(i))}</h${level}>`);
      i++;
      continue;
    }
    if (FENCE.test(l)) {
      const start = i;
      const body: string[] = [];
      for (i++; i < lines.length && !/^```\s*$/.test(lines[i]); i++) body.push(lines[i]);
      if (i >= lines.length) throw new MarkdownError(`${where(start)}: the code block is not closed`);
      i++;
      out.push(`<pre tabindex="0"><code>${escape(body.join('\n'))}</code></pre>`);
      continue;
    }
    if (l.startsWith('>')) {
      const start = i;
      const body: string[] = [];
      for (; i < lines.length && lines[i].startsWith('>'); i++) body.push(lines[i].replace(/^> ?/, ''));
      out.push(`<blockquote>${blocks(body.join('\n'), file, line + start, ids)}</blockquote>`);
      continue;
    }
    const item = LIST_ITEM.exec(l);
    if (item) {
      const ordered = item[1] !== '-';
      const first = ordered ? Number.parseInt(item[1], 10) : 1;
      const items: { text: string; at: number }[] = [];
      while (i < lines.length) {
        const m = LIST_ITEM.exec(lines[i]);
        if (!m || (m[1] !== '-') === !ordered) break;
        const at = i;
        const parts = [m[2]];
        for (i++; i < lines.length && /^[ \t]+\S/.test(lines[i]); i++) {
          if (LIST_ITEM.test(lines[i].trim())) throw new MarkdownError(`${where(i)}: lists do not nest`);
          parts.push(lines[i].trim());
        }
        items.push({ text: parts.join(' '), at });
      }
      const start = ordered && first !== 1 ? ` start="${first}"` : '';
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}${start}>${items.map((x) => `<li>${inline(x.text, where(x.at))}</li>`).join('')}</${tag}>`);
      continue;
    }
    const start = i;
    const para: string[] = [];
    for (; i < lines.length && (i === start || !startsBlock(lines[i])); i++) para.push(lines[i].trim());
    out.push(`<p>${inline(para.join(' '), where(start))}</p>`);
  }
  return out.join('\n');
}

export type Article = {
  file: string; // the path in the repository
  date: string; // YYYY-MM-DD, from the file name
  slug: string;
  title: string; // plain text, escaped for HTML
  titleHtml: string;
  summary: string; // plain text, escaped for HTML
  summaryHtml: string;
  body: string; // HTML of everything after the summary
};

export const ARTICLE_FILE = /^(\d{4}-\d{2}-\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/;

// Reads one article. `name` is its file name in articles/.
export function parseArticle(name: string, text: string): Article {
  const file = `articles/${name}`;
  const m = ARTICLE_FILE.exec(name);
  if (!m) throw new MarkdownError(`${file}: an article's file name is YYYY-MM-DD-slug.md, the slug in lower-case letters, digits and hyphens`);
  const [, date, slug] = m;
  if (Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
    throw new MarkdownError(`${file}: ${date} is not a date`);
  }
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const title = /^# (.+)$/.exec(lines[0]);
  if (!title) throw new MarkdownError(`${file}:1: the first line of an article is "# Title"`);
  let i = 1;
  while (i < lines.length && lines[i].trim() === '') i++;
  const summaryStart = i;
  const summaryLines: string[] = [];
  for (; i < lines.length && lines[i].trim() !== ''; i++) summaryLines.push(lines[i].trim());
  if (summaryLines.length === 0 || /^(#|```|>|-[ \t]|\d+\.[ \t])/.test(summaryLines[0])) {
    throw new MarkdownError(`${file}:${summaryStart + 1}: the title is followed by the summary, a paragraph`);
  }
  const where = `${file}:${summaryStart + 1}`;
  const summary = summaryLines.join(' ');
  const ids = new Set<string>();
  return {
    file,
    date,
    slug,
    title: inline(title[1], `${file}:1`, 'text'),
    titleHtml: inline(title[1], `${file}:1`),
    summary: inline(summary, where, 'text'),
    summaryHtml: inline(summary, where),
    body: blocks(lines.slice(i).join('\n'), file, i + 1, ids),
  };
}
