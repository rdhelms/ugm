// Serves the built site (dist/) on this computer, for trying the app and for the browser checks. It answers GET
// and HEAD only and stores nothing; the app works the same from any static file host. Every response carries the
// page's content security policy as a header, because a worker takes its policy from its own response, not from
// the page: so the worker, too, can reach no network and evaluate no code.
// Usage: node web/serve.ts [port]

import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

// The policy that index.html declares in its <meta http-equiv="Content-Security-Policy">.
export function pagePolicy(dir: string): string {
  const m = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(readFileSync(join(dir, 'index.html'), 'utf8'));
  if (!m) throw new Error('index.html declares no content security policy');
  return m[1];
}

export function serve(dir: string, port = 0): Promise<{ url: string; close: () => Promise<void> }> {
  const policy = pagePolicy(dir);
  const server = createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD' }).end();
      return;
    }
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://host').pathname);
    const file = normalize(join(dir, path.endsWith('/') ? `${path}index.html` : path));
    const type = TYPES[extname(file)];
    let ok = false;
    try {
      ok = file.startsWith(dir + sep) && type !== undefined && statSync(file).isFile();
    } catch {
      ok = false;
    }
    if (!ok) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'content-security-policy': policy });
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
