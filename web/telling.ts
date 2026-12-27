// The words that a machine's picture shows, as text beside the picture: large enough to read on a phone, with all that the
// game has said to scroll back to and to copy, and for a screen reader or the browser's voice to say. A worker reads them in
// the pictures (reader.ts), with the letters that it finds in what the machine keeps.

import { el, make } from './dom.ts';
import { paragraphsOf, Transcript } from './transcript.ts';
import type { FromReader, ToReader } from './reader.ts';
import type { Line, MemoryBytes } from '../src/letters.ts';

type Frame = { width: number; height: number; rgba: Uint8Array };

const LOOK_MS = 150; // how often a new picture is looked for
const LONG_MS = 1000; // how long a picture that keeps changing may go untold: else it is told once it has stayed the same
const SEARCH_MS = 2000; // how long after a search for letters, in a game whose words are not read, the next one may come;
const SEARCH_MOST_MS = 32000; // it is twice as long after each, up to this
const SAY_MS = 700; // how long the text has stayed the same before what is new of it is said

const LOOKING = 'Looking for the game’s letters…';
const NONE = 'There are no words here that UGM can read. It reads those that a game writes with letters from its own memory, and not those that are part of a drawing.';

export class Telling {
  private readonly frame: () => Frame | null;
  private readonly ask: () => void; // asks for what the machine keeps, for `letters`
  private readonly changed: () => void; // the text takes another place on the page
  private readonly transcript = new Transcript();
  private worker: Worker | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private reading = false; // whether a picture is with the worker
  private last: Frame | null = null; // the picture that was read last
  private waiting: Line[] | null = null; // its lines, until they are told
  private toldAt = 0;
  private search = { asked: false, next: 0, wait: SEARCH_MS, of: null as Frame | null };
  private fonts: number | null = null; // null until the first search is over
  private saidUpTo = 0; // the last line that was said
  private saying: ReturnType<typeof setTimeout> | undefined;
  private shown: HTMLElement[] = [];

  constructor(frame: () => Frame | null, ask: () => void, changed: () => void) {
    [this.frame, this.ask, this.changed] = [frame, ask, changed];
    el('telling-copy').onclick = () => {
      void navigator.clipboard.writeText(paragraphsOf(this.transcript.said).map((p) => p.text).join('\n')).then(() => {
        el('telling-copy').textContent = 'Copied';
        setTimeout(() => { el('telling-copy').textContent = 'Copy it all'; }, 2000);
      }, () => { el('telling-copy').textContent = 'This browser did not let UGM copy it'; });
    };
    el('telling-aloud').onclick = () => {
      const on = !this.aloud;
      el('telling-aloud').setAttribute('aria-pressed', String(on));
      if (on) this.speak(this.lastSaid());
      else speechSynthesis.cancel();
    };
    if ('speechSynthesis' in window) {
      const offer = (): void => { el('telling-aloud').hidden = voice() === null; };
      offer();
      speechSynthesis.addEventListener?.('voiceschanged', offer);
    }
  }

  get on(): boolean {
    return !el('telling').hidden;
  }

  // Whether the person has selected some of the text.
  get selected(): boolean {
    const s = getSelection();
    return s !== null && !s.isCollapsed && el('telling-text').contains(s.anchorNode);
  }

  private get aloud(): boolean {
    return el('telling-aloud').getAttribute('aria-pressed') === 'true';
  }

  // Shows the words of the machine that is open, or no longer does. What was read of another machine is forgotten.
  show(on: boolean): void {
    this.end();
    el('telling').hidden = !on;
    el('telling-toggle').setAttribute('aria-pressed', String(on));
    document.body.classList.toggle('telling-on', on);
    if (on) {
      this.worker = new Worker(new URL('./reader.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<FromReader>) => this.told(e.data);
      this.timer = setInterval(() => this.look(), LOOK_MS);
      this.render();
    }
    this.changed();
  }

  private end(): void {
    this.worker?.terminate();
    this.worker = null;
    clearInterval(this.timer);
    clearTimeout(this.saying);
    if (this.aloud) speechSynthesis.cancel();
    this.transcript.clear();
    this.shown = [];
    el('telling-text').replaceChildren();
    el('telling-new').textContent = '';
    this.reading = false;
    this.last = this.waiting = this.fonts = null;
    this.toldAt = 0;
    this.search = { asked: false, next: 0, wait: SEARCH_MS, of: null };
  }

  private post(m: ToReader, transfer: Transferable[]): void {
    this.worker?.postMessage(m, transfer);
  }

  private look(): void {
    const frame = this.frame();
    if (this.reading || !frame || document.hidden) return;
    if (frame === this.last) return this.tell();
    // The letters are looked for in a game that shows a picture, and again while none of its pictures has words.
    const now = performance.now();
    if (!this.search.asked && now >= this.search.next && (this.fonts === null || (this.transcript.now === 0 && this.search.of !== frame))) {
      this.search = { asked: true, next: 0, wait: this.search.wait, of: frame };
      this.ask();
    }
    if (this.fonts === null) return;
    this.last = frame;
    this.reading = true;
    const rgba = frame.rgba.slice();
    this.post({ t: 'picture', width: frame.width, height: frame.height, rgba }, [rgba.buffer]);
  }

  // What the machine keeps, as asked for.
  letters(memories: MemoryBytes[]): void {
    this.post({ t: 'memories', memories }, memories.map((m) => m.bytes.buffer));
  }

  private told(m: FromReader): void {
    if (m.t === 'letters') {
      this.search = { asked: false, next: performance.now() + this.search.wait, wait: Math.min(SEARCH_MOST_MS, 2 * this.search.wait), of: this.search.of };
      if (m.fonts !== this.fonts) this.last = null; // the picture is read again with them
      this.fonts = m.fonts;
      return this.render();
    }
    this.reading = false;
    const first = this.waiting === null;
    this.waiting = m.lines;
    if (first && this.toldAt === 0) return this.tell();
    if (!m.other || performance.now() - this.toldAt > LONG_MS) this.tell();
  }

  private tell(): void {
    if (this.waiting === null) return;
    const changed = this.transcript.see(this.waiting);
    this.waiting = null;
    this.toldAt = performance.now();
    if (this.transcript.now > 0) this.search.wait = SEARCH_MS;
    if (!changed) return;
    this.render();
    clearTimeout(this.saying);
    this.saying = setTimeout(() => this.say(), SAY_MS);
  }

  private render(): void {
    const { said } = this.transcript;
    el('telling-none').textContent = this.fonts === null ? LOOKING : NONE;
    el('telling-none').hidden = said.length > 0;
    el('telling-text').hidden = el('telling-does').hidden = said.length === 0;
    const box = el('telling-text');
    // The newest line stays in sight, unless the person has scrolled back.
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    // Only the paragraphs that changed are made anew, so that what the person has selected stays selected.
    const next = paragraphsOf(said);
    const by = new Map(this.shown.map((p) => [p.dataset.id, p]));
    this.shown = next.map(({ id, text }) => {
      const p = by.get(String(id)) ?? make('p', { dataset: { id: String(id) } });
      if (p.textContent !== text) p.textContent = text;
      return p;
    });
    for (const p of by.values()) if (!this.shown.includes(p)) p.remove();
    this.shown.forEach((p, k) => { if (box.children[k] !== p) box.insertBefore(p, box.children[k] ?? null); });
    if (atEnd) box.scrollTop = box.scrollHeight;
  }

  private lastSaid(): string {
    return paragraphsOf(this.transcript.said.slice(-this.transcript.now)).map((p) => p.text).join('\n');
  }

  // Says what is new: to a screen reader, and aloud when the person asked for that.
  private say(): void {
    const text = paragraphsOf(this.transcript.said.filter((s) => s.id > this.saidUpTo)).map((p) => p.text).join('\n');
    this.saidUpTo = this.transcript.said.at(-1)?.id ?? 0;
    if (text === '') return;
    el('telling-new').textContent = text;
    if (this.aloud) this.speak(text);
  }

  private speak(text: string): void {
    const with_ = voice();
    if (!with_ || text === '') return;
    const u = new SpeechSynthesisUtterance(text.replaceAll('·', ' '));
    u.voice = with_;
    u.lang = with_.lang;
    speechSynthesis.speak(u);
  }
}

// A voice of the person's own device, since what is said by another is sent to whoever makes it: an English one, as the
// letters that are read are most often of English words, or else any.
function voice(): SpeechSynthesisVoice | null {
  const own = speechSynthesis.getVoices().filter((v) => v.localService);
  return own.find((v) => v.lang.startsWith('en') && v.default) ?? own.find((v) => v.lang.startsWith('en')) ?? own[0] ?? null;
}
