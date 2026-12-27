// A browser driven by WebDriver (https://www.w3.org/TR/webdriver2/), the standard way that each engine's own driver takes, so
// that one check runs in every engine: Firefox by geckodriver, and WebKit, which is Safari's engine, by WebKitGTK's
// WebKitWebDriver. (Chromium, which browser.test.ts drives, is Chrome's.)

import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export type Engine = 'Firefox' | 'WebKit';

// How each engine's driver starts, on the port given, and the capabilities that it is asked for. WebKitGTK's own small browser needs a
// screen and a session bus, which xvfb-run and dbus-run-session make for it alone.
const MINI_BROWSER = '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser';
const DRIVERS: Record<Engine, { command: (port: number) => string[]; capabilities: () => Record<string, unknown> }> = {
  Firefox: {
    command: (port) => ['geckodriver', '--port', String(port)],
    capabilities: () => ({ 'moz:firefoxOptions': { args: ['-headless'], ...(process.env.UGM_FIREFOX && { binary: process.env.UGM_FIREFOX }) } }),
  },
  WebKit: {
    command: (port) => ['xvfb-run', '-a', 'dbus-run-session', '--', 'WebKitWebDriver', `--port=${port}`],
    capabilities: () => ({ 'webkitgtk:browserOptions': { binary: MINI_BROWSER, args: ['--automation'] } }),
  },
};

const freePort = (): Promise<number> => new Promise((resolve) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address() as { port: number };
    s.close(() => resolve(port));
  });
});

// Whether this host has the engine's driver, and what that needs.
export const hasDriver = (engine: Engine): boolean => DRIVERS[engine].command(0).filter((x) => /^[a-zA-Z][\w-]+$/.test(x)).every((x) => spawnSync('which', [x]).status === 0);

export class Driven {
  private readonly base: string;
  private readonly process: ChildProcess;
  private readonly home: string;
  private session = '';

  private constructor(base: string, process: ChildProcess, home: string) {
    this.base = base;
    this.process = process;
    this.home = home;
  }

  // Starts the engine with nothing kept of an earlier run.
  static async start(engine: Engine): Promise<Driven> {
    const port = await freePort();
    const home = mkdtempSync(join(tmpdir(), 'ugm-engine-'));
    const [program, ...args] = DRIVERS[engine].command(port);
    const env = { ...process.env, HOME: home, XDG_DATA_HOME: join(home, 'data'), XDG_CACHE_HOME: join(home, 'cache'), GDK_BACKEND: 'x11', WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS: '1' }; // it opens this repository's site alone
    const child = spawn(program, args, { stdio: 'ignore', detached: true, env });
    const d = new Driven(`http://127.0.0.1:${port}`, child, home);
    try {
      for (const until = Date.now() + 20_000; ; await sleep(100)) {
        if (await d.ask('GET', '/status').then(() => true, () => false)) break;
        if (Date.now() > until) throw new Error(`${engine}'s driver did not start`);
      }
      const { sessionId } = await d.ask('POST', '/session', { capabilities: { alwaysMatch: DRIVERS[engine].capabilities() } }) as { sessionId: string };
      d.session = `/session/${sessionId}`;
      await d.ask('POST', `${d.session}/timeouts`, { script: 120_000, pageLoad: 60_000 });
      return d;
    } catch (e) {
      await d.stop();
      throw e;
    }
  }

  private async ask(method: string, path: string, body?: unknown): Promise<unknown> {
    const r = await fetch(this.base + path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const { value } = await r.json() as { value: unknown };
    if (!r.ok) throw new Error(`${method} ${path}: ${JSON.stringify(value).slice(0, 600)}`);
    return value;
  }

  async open(url: string): Promise<void> {
    await this.ask('POST', `${this.session}/url`, { url });
  }

  // What a function gives in the page. It reaches the page as its text, so it uses only what it is given.
  async run<A extends unknown[], R>(f: (...args: A) => R | Promise<R>, ...args: A): Promise<R> {
    const script = `const done = arguments[arguments.length - 1]; Promise.resolve().then(() => (${f})(...[...arguments].slice(0, -1))).then((v) => done({ v }), (e) => done({ e: String(e) }));`;
    const { v, e } = await this.ask('POST', `${this.session}/execute/async`, { script, args }) as { v: R; e?: string };
    if (e !== undefined) throw new Error(`in the page: ${e}`);
    return v;
  }

  // Waits until a function gives something true in the page, and gives that. `what` says what it waits for.
  async until<A extends unknown[], R>(what: string, f: (...args: A) => R, ...args: A): Promise<R> {
    for (const until = Date.now() + 60_000; ; await sleep(100)) {
      const r = await this.run(f, ...args);
      if (r) return r;
      if (Date.now() > until) throw new Error(`after a minute, not yet: ${what}. The page shows: ${await this.run(() => document.body.innerText.slice(0, 600))}`);
    }
  }

  async click(selector: string): Promise<void> {
    await this.run((selector: string) => document.querySelector<HTMLElement>(selector)!.click(), selector); // WebKitGTK's driver has no pointer
  }
  // Presses a key down or lets it go; by WebDriver's code for it, such as '\uE015' for the down arrow.
  async key(type: 'keyDown' | 'keyUp', value: string): Promise<void> {
    await this.ask('POST', `${this.session}/actions`, { actions: [{ type: 'key', id: 'keyboard', actions: [{ type, value }] }] });
  }

  async stop(): Promise<void> {
    if (this.session) await this.ask('DELETE', this.session).catch(() => {});
    try {
      process.kill(-this.process.pid!); // the driver, and all that it started
    } catch { /* it has ended */ }
    await sleep(200);
    rmSync(this.home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
