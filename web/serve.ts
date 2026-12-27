// Serves the built site (dist/) on this computer, for trying it and for the browser checks, the way Cloudflare
// Pages serves it: each response carries the headers that dist/_headers gives its path, a directory's address
// without its final slash is redirected to the address with it, a path that dist/_redirects rewrites is answered with what
// is at the path it gives, a directory is served as its index.html, and a
// path that names no file is answered with 404.html. It answers GET and HEAD only and stores nothing. The headers
// matter: a worker takes its content security policy from its own response, not from the page, so the policy
// that keeps the worker from reaching any network and evaluating any code has to come as a header.
// Usage: node web/serve.ts [port]

import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

// A file's type: by its extension, or, for a served file (setup.ts), which a person downloads, bytes to save.
const typeOf = (file: string): string | undefined => TYPES[extname(file)] ?? (file.split(sep).includes('served') ? 'application/octet-stream' : undefined);

// A header's value null: the header is taken off, as the rules before this one gave it.
export type HeaderRule = { pattern: RegExp; headers: [string, string | null][] };

// The rules of a _headers file: a line that starts in its first column is a path, in which `*` matches any run
// of characters, the empty run included; each indented `Name: value` line under it is a header for that path, and each
// indented `! Name` line takes that header off.
export function headerRules(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      const pattern = new RegExp(`^${line.trim().split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
      rules.push({ pattern, headers: [] });
      continue;
    }
    const off = /^\s+! ([^:\s]+)$/.exec(line);
    if (off && rules.length > 0) {
      rules.at(-1)!.headers.push([off[1].toLowerCase(), null]);
      continue;
    }
    const m = /^\s+([^:\s]+):\s*(.*)$/.exec(line);
    if (!m || rules.length === 0) throw new Error(`_headers: "${line}" is neither a path nor a header under one`);
    rules.at(-1)!.headers.push([m[1].toLowerCase(), m[2]]);
  }
  return rules;
}

// The headers for a path: those of every rule that matches it, the values of a header that several rules give
// joined with ", ".
export function headersFor(rules: HeaderRule[], path: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rules) if (r.pattern.test(path)) for (const [k, v] of r.headers) {
    if (v === null) delete out[k];
    else out[k] = k in out ? `${out[k]}, ${v}` : v;
  }
  return out;
}

// The rules of a _redirects file, of which UGM uses those that answer a path with what is at another path of the site: each
// line is a path, the path it stands for, and 200. In the first, `:name` matches a run of characters without `/`, and `*`
// any run of characters, which `:splat` stands for in the second. The first rule that matches a path applies, once.
export function rewriteRules(text: string): (path: string) => string {
  const rules = text.split('\n').filter((l) => l.trim() !== '' && !l.trim().startsWith('#')).map((line) => {
    const m = /^(\/\S*)\s+(\/\S*)\s+200$/.exec(line.trim());
    if (!m) throw new Error(`_redirects: "${line}" is not a path, the path it stands for, and 200`);
    const from = m[1].split(/(:[A-Za-z]\w*|\*)/).map((p) => (p === '*' ? '(?<splat>.*)' : p.startsWith(':') ? `(?<${p.slice(1)}>[^/]+)` : p.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))).join('');
    return { from: new RegExp(`^${from}$`), to: m[2] };
  });
  return (path) => {
    for (const { from, to } of rules) {
      const m = from.exec(path);
      if (m) return to.replace(/:([A-Za-z]\w*)/g, (all, name: string) => m.groups?.[name] ?? all);
    }
    return path;
  };
}

export function serve(dir: string, port = 0): Promise<{ url: string; close: () => Promise<void> }> {
  const rules = headerRules(readFileSync(join(dir, '_headers'), 'utf8'));
  const rewritten = rewriteRules(readFileSync(join(dir, '_redirects'), 'utf8'));
  const fileAt = (path: string): string | null => {
    const file = normalize(join(dir, path));
    try {
      return file.startsWith(dir + sep) && typeOf(file) !== undefined && statSync(file).isFile() ? file : null;
    } catch {
      return null;
    }
  };
  const isDirectory = (path: string): boolean => {
    try {
      const d = normalize(join(dir, path));
      return d.startsWith(dir + sep) && statSync(d).isDirectory();
    } catch {
      return false;
    }
  };
  const server = createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD' }).end();
      return;
    }
    const url = new URL(req.url ?? '/', 'http://host');
    const asked = decodeURIComponent(url.pathname);
    const headers = { ...headersFor(rules, asked), 'cache-control': 'no-store' };
    const path = rewritten(asked);
    if (!path.endsWith('/') && isDirectory(path)) {
      res.writeHead(308, { ...headers, location: `${url.pathname}/${url.search}` }).end();
      return;
    }
    // Files whose names start with "_" configure the host and are not served.
    const found = path.split('/').some((p) => p.startsWith('_')) ? null : fileAt(path.endsWith('/') ? `${path}index.html` : path);
    const file = found ?? fileAt('404.html');
    if (!file) {
      res.writeHead(404, headers).end();
      return;
    }
    res.writeHead(found ? 200 : 404, { ...headers, 'content-type': typeOf(file) });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const a = server.address();
      const p = typeof a === 'object' && a ? a.port : port;
      resolve({ url: `http://127.0.0.1:${p}/`, close: () => new Promise((r) => server.close(() => r())) });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = fileURLToPath(new URL('../dist', import.meta.url));
  void serve(dir, Number(process.argv[2] ?? 8080)).then((s) => console.log(`UGM is at ${s.url}`));
}
