// "Change the music" on the Play page: a person has the last seconds of the running game's sound shown, with the notes in it,
// moves notes up and down, and hears what the game then plays. The worker (tuner.ts) finds what says each note, has the
// machine play the changed ones, and puts them in the game. A change to the content that the person loaded is kept as the
// changed bytes are (causes.ts), as a part of their mod.

import { el } from './dom.ts';
import { LOWEST_NOTE, NOTES_SHOWN, type FromRunner, type NoteView, type NoteWanted, type ToRunner } from './protocol.ts';
import type { Heard } from '../src/heard.ts';

type Told = Extract<FromRunner, { t: 'listen-work' | 'heard' | 'notes' | 'tuned' | 'tune-kept' | 'listen-failed' | 'listen-over' }>;

const SECONDS = 6; // how much of the sound is heard again
const ROW = 4; // CSS pixels for a semitone
const BEFORE = 0.3; // seconds heard before a changed note
const AFTER = 1.2; // and from its start on
const NEAR = 10; // CSS pixels from a note at which a press still takes it
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const VOICES = 5; // how many voices have a colour of their own

export const noteName = (pitch: number): string => {
  const p = Math.round(pitch);
  return `${NAMES[((p % 12) + 12) % 12]}${Math.floor(p / 12) - 1}`;
};

export class Tune {
  private readonly post: (m: ToRunner) => void;
  private id = 0; // of the last time that was listened to
  private heard: Extract<FromRunner, { t: 'heard' }> | null = null;
  private picture: HTMLCanvasElement | null = null;
  private notes: NoteView[] = [];
  private readonly wanted = new Map<string, NoteWanted>(); // the changed notes, by what says them
  private picked: number | null = null; // the note that is chosen
  private near: number | null = null; // the time near which notes are looked for
  private unkept = false;
  private changing = false; // the machine plays a change, or it is put in the game
  private found = 0; // the part of the work that is done
  private audio: AudioContext | null = null;
  private playing: { nodes: AudioBufferSourceNode[]; from: number; since: number; seconds: number } | null = null;

  constructor(post: (m: ToRunner) => void) {
    this.post = post;
    el('tune-listen').onclick = () => this.listen();
    el('tune-play').onclick = () => (this.playing ? this.stop() : this.play());
    el('tune-up').onclick = () => this.move(1);
    el('tune-down').onclick = () => this.move(-1);
    el('tune-back').onclick = () => this.move(0);
    el('tune-earlier').onclick = () => this.step(-1);
    el('tune-later').onclick = () => this.step(1);
    el('tune-keep').onclick = () => {
      this.busy(true);
      this.say('Following the notes back to the game’s file…');
      this.post({ t: 'tune-keep', id: this.id, wanted: this.changes() });
    };
    const roll = el<HTMLCanvasElement>('tune-roll');
    roll.onclick = (e) => this.press(e);
    roll.onkeydown = (e) => {
      const does = { ArrowUp: () => this.move(1), ArrowDown: () => this.move(-1), ArrowLeft: () => this.step(-1), ArrowRight: () => this.step(1) }[e.key];
      if (!does) return;
      e.preventDefault();
      does();
    };
    new ResizeObserver(() => this.draw()).observe(roll);
  }

  // A machine was opened.
  open(): void {
    this.close('');
  }

  // The machine runs or not: once it goes on, other notes are the last ones.
  running(yes: boolean): void {
    if (yes && this.heard && !this.changing) this.close(this.unkept ? 'The game ran on before the notes were put in it. Listen again.' : '');
  }

  private close(text: string): void {
    this.id++;
    this.stop();
    this.heard = this.picture = this.picked = this.near = null;
    this.notes = [];
    this.wanted.clear();
    this.unkept = false;
    el('tune-part').hidden = true;
    this.busy(false);
    this.say(text);
  }

  private say(text: string): void {
    el('tune-said').textContent = text;
  }

  private busy(yes: boolean): void {
    this.changing = yes;
    this.show();
  }

  private listen(): void {
    this.close('Hearing the last seconds again…');
    this.audio ??= new AudioContext();
    void this.audio.resume();
    el<HTMLButtonElement>('tune-listen').disabled = true;
    this.post({ t: 'listen', id: this.id, seconds: SECONDS });
  }

  // ----- what the worker tells -----

  told(m: Told): void {
    if (m.id !== this.id) return;
    const percent = (done: number): string => `${Math.round(100 * done)}%`;
    if (m.t === 'listen-work') {
      if (m.part === 'sound') this.say(`Hearing the last seconds again… ${percent(m.done)}`);
      else if (m.part === 'notes') {
        this.found = m.done;
        this.show();
      }
    } else if (m.t === 'listen-failed') this.close(m.why);
    else if (m.t === 'listen-over') this.close('The game has gone on. Listen again.');
    else if (m.t === 'heard') {
      this.heard = m;
      this.found = 0;
      this.picture = pictured(m);
      this.say('');
      el('tune-part').hidden = false;
      this.show();
      this.play();
    } else if (m.t === 'notes') {
      this.notes = m.notes;
      this.show();
    } else if (m.t === 'tuned') {
      this.changing = false;
      // Where the game cannot say the pitch that was asked for, it has the nearest that it can say.
      let short = false;
      for (const w of m.wanted) {
        const known = this.wanted.get(this.notes[w.note].field);
        if (!known) continue;
        if (Math.abs(known.pitch - w.pitch) > 0.5) short = true;
        if (Math.abs(this.notes[w.note].pitch - w.pitch) < 0.01) this.wanted.delete(this.notes[w.note].field);
        else known.pitch = w.pitch;
      }
      this.say(short ? 'The game cannot say another pitch for this note there: it has the nearest that it can.' : '');
      this.show();
      this.sound(m.sounds, m.from);
    } else {
      this.unkept = false;
      this.busy(false);
      const notes = (n: number): string => `${n} ${n === 1 ? 'note' : 'notes'}`;
      const { passing } = m;
      const done = m.notes - passing;
      this.say(m.notes === 0 ? 'The music is as the game has it.'
        : passing === 0 ? `Done: ${notes(done)} changed in the game’s own file, as a part of your changes under Mods. Run the game to hear ${done === 1 ? 'it' : 'them'} when it comes to ${done === 1 ? 'it' : 'them'} again.`
        : passing === m.notes ? `Where the game’s file keeps ${passing === 1 ? 'this note' : 'these notes'} was not found, so ${passing === 1 ? 'it is' : 'they are'} not part of your changes.`
        : `Done: ${notes(done)} changed in the game’s own file, as a part of your changes under Mods. Where it keeps ${passing === 1 ? 'the other one' : `the other ${passing}`} was not found.`);
    }
    if (m.t === 'heard' || m.t === 'listen-failed' || m.t === 'listen-over') el<HTMLButtonElement>('tune-listen').disabled = false;
  }

  // ----- choosing and changing notes -----

  private changes(): NoteWanted[] {
    return [...this.wanted.values()].map((w) => ({ ...w }));
  }

  // The pitch that a note has now.
  private pitchOf(n: NoteView): number {
    const w = this.wanted.get(n.field);
    return w ? n.pitch + w.pitch - this.notes[w.note].pitch : n.pitch;
  }

  // Goes to the note before or after the chosen one.
  private step(by: 1 | -1): void {
    const order = this.notes.map((_, i) => i).sort((a, b) => this.notes[a].at - this.notes[b].at || this.notes[a].pitch - this.notes[b].pitch);
    if (order.length === 0) return;
    const at = this.picked === null ? (by > 0 ? -1 : order.length) : order.indexOf(this.picked);
    this.pick(order[Math.max(0, Math.min(order.length - 1, at + by))]);
  }

  private pick(note: number): void {
    this.picked = note;
    this.say('');
    this.show();
  }

  // Moves the chosen note by a semitone, or back to where the game has it (0).
  private move(by: 1 | -1 | 0): void {
    if (this.picked === null || this.changing) return;
    const n = this.notes[this.picked];
    if (by === 0) this.wanted.delete(n.field);
    else {
      const w = this.wanted.get(n.field) ?? { note: this.picked, pitch: n.pitch };
      this.wanted.set(n.field, { ...w, pitch: w.pitch + by });
    }
    this.unkept = true;
    this.ask('part');
  }

  // Has the machine play what is changed: around the chosen note, or all of it.
  private ask(what: 'part' | 'all'): void {
    this.stop();
    this.busy(true);
    const at = this.picked === null ? 0 : this.notes[this.picked].at;
    const [from, to] = what === 'part' ? [at - BEFORE, at + AFTER] : [0, this.heard!.seconds];
    this.post({ t: 'tune', id: this.id, wanted: this.changes(), from: Math.max(0, from), to: Math.min(this.heard!.seconds, to) });
  }

  private press(e: MouseEvent): void {
    if (!this.heard) return;
    const roll = el<HTMLCanvasElement>('tune-roll');
    const r = roll.getBoundingClientRect();
    const [x, y] = [e.clientX - r.left, e.clientY - r.top];
    let best: number | null = null;
    let least = NEAR;
    this.notes.forEach((n, i) => {
      const box = this.boxOf(n, this.pitchOf(n), r.width);
      const away = Math.hypot(Math.max(box.x - x, 0, x - box.x - box.width), Math.max(box.y - y, 0, y - box.y - box.height));
      if (away < least) [best, least] = [i, away];
    });
    if (best !== null) return this.pick(best);
    this.picked = null;
    this.near = (x / r.width) * this.heard.seconds;
    this.post({ t: 'listen-near', id: this.id, at: this.near });
    this.show();
  }

  // ----- playing -----

  private play(): void {
    if (this.wanted.size > 0) this.ask('all');
    else this.sound(this.heard!.sounds, 0);
  }

  private sound(sounds: readonly Heard[], from: number): void {
    this.stop();
    const audio = this.audio!;
    const length = Math.max(...sounds.map((s) => s.channels[0].length / s.rate));
    if (!(length > 0)) return;
    const nodes = sounds.map((s) => {
      const buffer = audio.createBuffer(s.channels.length, s.channels[0].length, s.rate);
      s.channels.forEach((c, i) => buffer.copyToChannel(c as Float32Array<ArrayBuffer>, i));
      const node = audio.createBufferSource();
      node.buffer = buffer;
      node.connect(audio.destination);
      node.start();
      return node;
    });
    const now = (this.playing = { nodes, from, since: audio.currentTime, seconds: length });
    nodes[0].onended = () => { if (this.playing === now) this.stop(); };
    const draw = (): void => {
      if (this.playing !== now) return;
      this.draw();
      requestAnimationFrame(draw);
    };
    this.show();
    draw();
  }

  private stop(): void {
    const was = this.playing;
    this.playing = null;
    was?.nodes.forEach((n) => n.stop());
    if (was) this.show();
  }

  // ----- showing -----

  private show(): void {
    const n = this.picked === null ? null : this.notes[this.picked];
    const w = n && this.wanted.get(n.field);
    const disabled = (id: string, yes: boolean): void => { el<HTMLButtonElement>(id).disabled = yes; };
    el('tune-play').textContent = this.playing ? 'Stop' : this.wanted.size > 0 ? 'Hear it with your notes' : 'Hear it';
    disabled('tune-play', this.changing);
    disabled('tune-up', !n || this.changing);
    disabled('tune-down', !n || this.changing);
    disabled('tune-back', !w || this.changing);
    disabled('tune-earlier', this.notes.length === 0);
    disabled('tune-later', this.notes.length === 0);
    disabled('tune-keep', this.changing || !this.unkept);
    const others = n ? this.notes.filter((x) => x.field === n.field).length - 1 : 0;
    el('tune-note').textContent = !n ? (this.notes.length > 0 ? 'Choose a note.' : '')
      : `${noteName(n.pitch)}${w ? `, now ${noteName(this.pitchOf(n))}` : ''}, ${n.at.toFixed(1)} s${others > 0 ? `. ${others === 1 ? 'Another note here is' : `${others} other notes here are`} said by the same place in the game, and ${others === 1 ? 'changes' : 'change'} with it.` : !n.whole ? '. The game keeps this pitch in a table: every note that uses it changes.' : ''}`;
    el('tune-found').textContent = !this.heard ? '' : `${this.notes.length === 0 ? 'No notes' : `${this.notes.length} ${this.notes.length === 1 ? 'note' : 'notes'}`} found${this.found < 1 ? `${this.notes.length === 0 ? ' yet' : ' so far'}, looking for ${this.notes.length === 0 ? 'them' : 'more'}${this.near === null ? '' : ` around ${this.near.toFixed(1)} s first`}… ${Math.round(100 * this.found)}%` : ''}`;
    this.draw();
  }

  // Where a note of a pitch lies, in CSS pixels.
  private boxOf(n: NoteView, pitch: number, width: number): { x: number; y: number; width: number; height: number } {
    const across = width / this.heard!.seconds;
    return { x: n.at * across, y: (LOWEST_NOTE + NOTES_SHOWN - 1 - pitch) * ROW, width: Math.max(ROW, n.seconds * across - 1), height: ROW };
  }

  private draw(): void {
    const roll = el<HTMLCanvasElement>('tune-roll');
    if (!this.heard || !this.picture || roll.clientWidth === 0) return;
    const [width, height] = [roll.clientWidth, NOTES_SHOWN * ROW];
    const scale = window.devicePixelRatio || 1;
    if (roll.width !== Math.round(width * scale) || roll.height !== Math.round(height * scale)) [roll.width, roll.height] = [Math.round(width * scale), Math.round(height * scale)];
    const c = roll.getContext('2d')!;
    const style = getComputedStyle(roll);
    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.imageSmoothingEnabled = false;
    c.drawImage(this.picture, 0, 0, width, height);
    c.font = `10px ${style.fontFamily}`;
    for (let p = LOWEST_NOTE; p < LOWEST_NOTE + NOTES_SHOWN; p += 12) {
      const y = (LOWEST_NOTE + NOTES_SHOWN - p) * ROW;
      c.fillStyle = 'rgba(255, 255, 255, 0.14)';
      c.fillRect(0, y - 0.5, width, 1);
      c.fillStyle = 'rgba(255, 255, 255, 0.6)';
      c.fillText(noteName(p), 4, y - 3);
    }
    if (this.near !== null && this.found < 1) {
      c.fillStyle = 'rgba(255, 255, 255, 0.12)';
      const at = (this.near / this.heard.seconds) * width;
      c.fillRect(at - 12, 0, 24, height);
    }
    this.notes.forEach((n, i) => {
      const colour = style.getPropertyValue(`--voice-${n.voice % VOICES}`);
      const pitch = this.pitchOf(n);
      const box = this.boxOf(n, pitch, width);
      if (Math.abs(pitch - n.pitch) > 0.01) {
        const was = this.boxOf(n, n.pitch, width);
        c.strokeStyle = colour;
        c.lineWidth = 1;
        c.setLineDash([2, 2]);
        c.strokeRect(was.x + 0.5, was.y + 0.5, was.width - 1, was.height - 1);
        c.setLineDash([]);
      }
      c.fillStyle = colour;
      c.fillRect(box.x, box.y, box.width, box.height);
      if (i === this.picked) {
        c.strokeStyle = '#fff';
        c.lineWidth = 2;
        c.strokeRect(box.x - 2, box.y - 2, box.width + 4, box.height + 4);
      }
    });
    if (this.playing) {
      const at = this.playing.from + Math.min(this.playing.seconds, this.audio!.currentTime - this.playing.since);
      c.fillStyle = '#fff';
      c.fillRect((at / this.heard.seconds) * width, 0, 1.5, height);
    }
  }
}

// The picture of a sound, a pixel for each semitone of each part of its time.
function pictured({ columns, picture }: { columns: number; picture: Uint8Array }): HTMLCanvasElement {
  const out = document.createElement('canvas');
  [out.width, out.height] = [columns, NOTES_SHOWN];
  const image = new ImageData(columns, NOTES_SHOWN);
  for (let x = 0; x < columns; x++) for (let p = 0; p < NOTES_SHOWN; p++) {
    const v = picture[x * NOTES_SHOWN + p] / 255;
    const strong = v * v * v;
    image.data.set([20 + 110 * strong, 20 + 120 * strong, 26 + 150 * strong, 255], 4 * ((NOTES_SHOWN - 1 - p) * columns + x));
  }
  out.getContext('2d')!.putImageData(image, 0, 0);
  return out;
}
