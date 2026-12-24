// "Change the pictures" on the Play page: a person drags a box over the running game's picture, and paints on what is in it,
// in the colours that the machine can show there. The worker (painter.ts) finds what each pixel is made of, shows the
// picture as the machine makes it of what is painted, and puts it in the game. A change to the content that the person
// loaded is kept as the changed bytes are (causes.ts), as a part of their mod.

import { el, make } from './dom.ts';
import type { FromRunner, ToRunner } from './protocol.ts';
import type { Box } from '../src/pixels.ts';

type Told = Extract<FromRunner, { t: 'paint-work' | 'canvas' | 'painted' | 'paint-kept' | 'paint-failed' | 'paint-over' }>;
type Canvas = Extract<FromRunner, { t: 'canvas' }>;

const LARGEST = 64; // the most rows, and columns, of a box
const SMALLEST = 4; // a drag of fewer pixels than this takes in a box around it
const AROUND = 32; // of this many columns and rows
const COLOURS = 48; // the most colours shown to choose from

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

export class Paint {
  private readonly post: (m: ToRunner) => void;
  private readonly screens: ReadonlyMap<string, CanvasRenderingContext2D>;
  private id = 0; // of the last box
  private choosing: AbortController | null = null; // while a box can be dragged on the screens
  private video = '';
  private canvas: Canvas | null = null;
  private now: Uint32Array = new Uint32Array(); // the box as the machine shows it now
  private colour = 0;
  private unkept = false; // something is painted that is not put in the game
  private busy = false;

  constructor(post: (m: ToRunner) => void, screens: ReadonlyMap<string, CanvasRenderingContext2D>) {
    this.post = post;
    this.screens = screens;
    el('paint-choose').onclick = () => (this.choosing ? this.stopChoosing() : this.choose());
    el('paint-undo').onclick = () => this.post({ t: 'undab', id: this.id });
    el('paint-keep').onclick = () => {
      this.work(true);
      this.say('Following the pixels back to the game’s file…');
      this.post({ t: 'paint-keep', id: this.id });
    };
    el<HTMLInputElement>('paint-any').oninput = () => this.take(parseInt(el<HTMLInputElement>('paint-any').value.slice(1), 16));
    this.listen();
  }

  // A machine was opened.
  open(): void {
    this.stopChoosing();
    this.close('');
  }

  // The machine runs or not: once it goes on, the picture is another.
  running(yes: boolean): void {
    if (yes && this.canvas && !this.busy) this.close(this.unkept ? 'The game ran on before the painting was put in it. Choose a part of the picture again.' : '');
  }

  private close(text: string): void {
    this.id++;
    this.canvas = null;
    this.unkept = false;
    el('paint-part').hidden = true;
    this.work(false);
    this.say(text);
  }

  private say(text: string): void {
    el('paint-said').textContent = text;
  }

  private work(yes: boolean): void {
    this.busy = yes;
    this.buttons(0);
  }

  private undo = 0;
  private buttons(undo: number | null): void {
    if (undo !== null && !this.busy) this.undo = undo;
    el<HTMLButtonElement>('paint-undo').disabled = this.busy || this.undo === 0;
    el<HTMLButtonElement>('paint-keep').disabled = this.busy || !this.unkept;
  }

  // ----- choosing a part of the picture -----

  private choose(): void {
    const done = (this.choosing = new AbortController());
    const { signal } = done;
    el('paint-choose').setAttribute('aria-pressed', 'true');
    this.say('Drag a box over the picture. Escape stops it.');
    el('screens').scrollIntoView({ block: 'center' });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.stopChoosing(); }, { signal });
    for (const [name, { canvas }] of this.screens) {
      const cover = make('div', { className: 'paint-cover' });
      const frame = make('div', { className: 'paint-box', hidden: true });
      cover.append(frame);
      canvas.parentElement!.append(cover);
      signal.addEventListener('abort', () => cover.remove());
      const place = (): void => {
        cover.style.left = `${canvas.offsetLeft}px`;
        cover.style.top = `${canvas.offsetTop}px`;
        cover.style.width = `${canvas.offsetWidth}px`;
        cover.style.height = `${canvas.offsetHeight}px`;
      };
      place();
      window.addEventListener('resize', place, { signal });
      const at = (e: PointerEvent): { x: number; y: number } => {
        const r = canvas.getBoundingClientRect();
        const part = (v: number, size: number, count: number): number => Math.max(0, Math.min(count - 1, Math.floor((v / size) * count)));
        return { x: part(e.clientX - r.left, r.width, canvas.width), y: part(e.clientY - r.top, r.height, canvas.height) };
      };
      let from: { x: number; y: number } | null = null;
      const box = (e: PointerEvent): Box => {
        const to = at(e);
        const side = (a: number, b: number): [number, number] => {
          const end = Math.max(a - LARGEST + 1, Math.min(a + LARGEST - 1, b));
          return [Math.min(a, end), Math.abs(end - a) + 1];
        };
        const [x, width] = side(from!.x, to.x);
        const [y, height] = side(from!.y, to.y);
        return { x, y, width, height };
      };
      cover.onpointerdown = (e) => {
        e.preventDefault();
        cover.setPointerCapture(e.pointerId);
        from = at(e);
        cover.onpointermove!(e);
      };
      cover.onpointermove = (e) => {
        if (!from) return;
        const b = box(e);
        frame.hidden = false;
        frame.style.left = `${(100 * b.x) / canvas.width}%`;
        frame.style.top = `${(100 * b.y) / canvas.height}%`;
        frame.style.width = `${(100 * b.width) / canvas.width}%`;
        frame.style.height = `${(100 * b.height) / canvas.height}%`;
      };
      cover.onpointerup = (e) => {
        if (!from) return;
        let b = box(e);
        if (b.width < SMALLEST && b.height < SMALLEST) {
          const near = (v: number, count: number): number => Math.max(0, Math.min(count - AROUND, v - AROUND / 2));
          b = { x: near(from.x, canvas.width), y: near(from.y, canvas.height), width: Math.min(AROUND, canvas.width), height: Math.min(AROUND, canvas.height) };
        }
        this.stopChoosing();
        this.look(name, canvas, b);
      };
    }
  }

  private stopChoosing(): void {
    if (!this.choosing) return;
    this.choosing.abort();
    this.choosing = null;
    el('paint-choose').setAttribute('aria-pressed', 'false');
    this.say('');
  }

  private look(video: string, { width, height }: { width: number; height: number }, box: Box): void {
    this.close('Finding what each pixel is made of…');
    this.video = video;
    this.work(true);
    this.post({ t: 'paint', id: this.id, video, width, height, box });
  }

  // ----- what the worker tells -----

  told(m: Told): void {
    if (m.id !== this.id) return;
    if (m.t === 'paint-work') {
      if (m.part !== 'origins') this.say(`Finding ${m.part === 'pixels' ? 'what each pixel is made of' : 'the colours that each pixel can have'}… ${Math.round(100 * m.done)}%`);
    } else if (m.t === 'paint-failed') this.close(m.why);
    else if (m.t === 'paint-over') this.close('The game has gone on from that picture. Choose a part of it again.');
    else if (m.t === 'canvas') this.ready(m);
    else if (m.t === 'painted') {
      this.now = m.pixels;
      this.unkept = true;
      this.buttons(m.undo);
      this.say(m.refused === 0 ? '' : m.refused === 1 ? 'That pixel cannot have this colour in this game.' : `${m.refused} of those pixels cannot have this colour in this game.`);
      const screen = this.screens.get(this.video);
      if (screen) screen.putImageData(new ImageData(new Uint8ClampedArray(m.picture.buffer as ArrayBuffer), screen.canvas.width, screen.canvas.height), 0, 0);
      this.draw();
    } else {
      this.unkept = false;
      this.work(false);
      const pixels = (n: number): string => `${n} ${n === 1 ? 'pixel' : 'pixels'}`;
      const { painted, passing } = m;
      this.say(painted === 0 ? 'The picture is as the game has it.'
        : passing === 0 ? `Done: ${pixels(painted)} changed in the game’s own file, as a part of your changes under Mods.`
        : passing === painted ? `Done, for now: where the game’s file keeps ${painted === 1 ? 'this pixel' : 'these pixels'} was not found, or it cannot say them so. They last until the game draws them anew, and are not part of your changes.`
        : `Done: ${pixels(painted - passing)} changed in the game’s own file, as a part of your changes under Mods. ${passing === 1 ? 'One other lasts' : `${passing} others last`} only until the game draws ${passing === 1 ? 'it' : 'them'} anew, as the file cannot say ${passing === 1 ? 'it' : 'them'} so or where it does was not found.`);
    }
  }

  private ready(m: Canvas): void {
    this.canvas = m;
    this.now = m.pixels;
    this.work(false);
    const count = new Map<number, number>();
    for (const ways of m.ways) for (const c of ways) count.set(c, (count.get(c) ?? 0) + 1);
    const colours = [...count].sort((a, b) => b[1] - a[1]).slice(0, COLOURS).map(([c]) => c);
    const any = m.any.some((x) => x);
    const fixed = m.ways.filter((w, i) => w.length < 2 && !m.any[i]).length;
    if (fixed === m.ways.length) return this.close('The game does not draw this part from pixels that it keeps, or it was not found where. Try another part.');
    this.say(fixed === 0 ? '' : `${fixed} of these ${m.ways.length} pixels cannot be painted: they are shown dimmed.`);
    el('paint-colours').replaceChildren(...colours.map((c) => {
      const b = make('button', { className: 'lens-brush', title: hex(c), ariaLabel: `Colour ${hex(c)}`, dataset: { colour: hex(c) } }, make('span', { className: 'lens-swatch' }));
      b.setAttribute('role', 'radio');
      (b.firstElementChild as HTMLElement).style.background = hex(c);
      b.onclick = () => this.take(c);
      return b;
    }));
    el('paint-any-field').hidden = !any;
    el('paint-on-field').hidden = m.fronts === 0;
    el('paint-on').replaceChildren(...Array.from({ length: m.fronts + 1 }, (_, on) => make('option', { value: String(on) },
      on === 0 ? 'what shows there' : on === 1 ? 'what lies in front of that and shows nothing yet' : `what lies ${on} layers in front of that and shows nothing yet`)));
    // The first colour to paint with is the likeliest that is not the commonest in the picture.
    const seen = (c: number): number => m.pixels.reduce((n, v) => n + Number(v === c), 0);
    const [most] = [...colours].sort((a, b) => seen(b) - seen(a));
    const { canvas } = el<HTMLCanvasElement>('paint-canvas').getContext('2d')!;
    canvas.width = m.box.width;
    canvas.height = m.box.height;
    const shape = this.screens.get(this.video)!.canvas.dataset;
    const across = (m.box.width * Number(shape.across)) / Number(shape.down);
    canvas.style.aspectRatio = `${across} / ${m.box.height}`;
    canvas.style.width = `min(100%, ${Math.round(Math.min(640, across * Math.min(16, 480 / m.box.height)))}px)`;
    el('paint-part').hidden = false;
    this.take(colours.find((c) => c !== most) ?? most);
    this.draw();
    el('paint-panel').scrollIntoView({ block: 'nearest' });
  }

  private take(colour: number): void {
    this.colour = colour;
    for (const b of el('paint-colours').children) b.setAttribute('aria-checked', String((b as HTMLElement).dataset.colour === hex(colour)));
    el<HTMLInputElement>('paint-any').value = hex(colour);
  }

  // ----- painting -----

  private draw(): void {
    const { box, ways, any } = this.canvas!;
    const image = new ImageData(box.width, box.height);
    this.now.forEach((c, i) => image.data.set([c >> 16, (c >> 8) & 255, c & 255, ways[i].length < 2 && !any[i] ? 90 : 255], 4 * i));
    el<HTMLCanvasElement>('paint-canvas').getContext('2d')!.putImageData(image, 0, 0);
  }

  private listen(): void {
    const canvas = el<HTMLCanvasElement>('paint-canvas');
    let last: { x: number; y: number } | null = null; // the pixel painted last, while the button is held
    let stroke = new Set<number>(); // the pixels of the stroke
    const at = (e: PointerEvent): { x: number; y: number } => {
      const r = canvas.getBoundingClientRect();
      return { x: Math.floor(((e.clientX - r.left) / r.width) * canvas.width), y: Math.floor(((e.clientY - r.top) / r.height) * canvas.height) };
    };
    const inside = ({ x, y }: { x: number; y: number }): boolean => x >= 0 && y >= 0 && x < canvas.width && y < canvas.height;
    // The pixels between two, so that a fast stroke has no gaps.
    const line = (a: { x: number; y: number }, b: { x: number; y: number }): void => {
      const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y), 1);
      const image = canvas.getContext('2d')!;
      image.fillStyle = hex(this.colour);
      for (let i = 0; i <= steps; i++) {
        const p = { x: Math.round(a.x + ((b.x - a.x) * i) / steps), y: Math.round(a.y + ((b.y - a.y) * i) / steps) };
        const place = p.y * canvas.width + p.x;
        if (!inside(p) || stroke.has(place)) continue;
        stroke.add(place);
        if (this.can(place)) image.fillRect(p.x, p.y, 1, 1);
      }
    };
    canvas.onpointerdown = (e) => {
      if (!this.canvas || this.busy) return;
      e.preventDefault();
      const p = at(e);
      if (!inside(p)) return;
      // The other button takes the colour under it.
      if (e.button === 2) return this.take(this.now[p.y * canvas.width + p.x]);
      canvas.setPointerCapture(e.pointerId);
      stroke = new Set();
      line(p, last = p);
    };
    canvas.oncontextmenu = (e) => e.preventDefault();
    canvas.onpointermove = (e) => {
      if (!this.canvas) return;
      const p = at(e);
      // The colours that the pixel under the pointer cannot have are dimmed.
      const ways = inside(p) && !this.canvas.any[p.y * canvas.width + p.x] ? this.canvas.ways[p.y * canvas.width + p.x] : null;
      for (const b of el('paint-colours').children) b.classList.toggle('cannot', ways !== null && !ways.includes(parseInt((b as HTMLElement).dataset.colour!.slice(1), 16)));
      if (last) {
        line(last, p);
        last = p;
      }
    };
    canvas.onpointerleave = () => { for (const b of el('paint-colours').children) b.classList.remove('cannot'); };
    canvas.onpointerup = canvas.onpointercancel = () => {
      if (!last) return;
      last = null;
      if (this.canvas && stroke.size > 0) this.post({ t: 'dab', id: this.id, places: [...stroke], colour: this.colour, on: Number(el<HTMLSelectElement>('paint-on').value) });
    };
  }

  private can(place: number): boolean {
    return this.canvas!.any[place] || this.canvas!.ways[place].includes(this.colour);
  }
}
