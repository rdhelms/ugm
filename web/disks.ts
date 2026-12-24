// "Change the disk" on the Play page: the disks of the open game, which of them is in which drive, and putting another in
// while the game runs. A disk is any medium that a person takes out of the machine and puts another in the place of
// (src/ir.ts, `removable`), a tape too. The worker makes the change (runner.ts, `change`) and tells what is in each drive;
// each disk's content is kept in this browser, with what the machine wrote on it.

import * as store from './store.ts';
import { el, make } from './dom.ts';
import { sha256 } from '../src/sha256.ts';
import type { HostInfo } from '../src/index.ts';
import type { DriveStatus, ToRunner } from './protocol.ts';

// original: what it held before the machine first wrote on it. added: the order of the disks that the person added.
export type Disk = { file: string; bytes: Uint8Array; original?: Uint8Array; added?: number };
export type DiskFile = { file: string; bytes: Uint8Array };

// The disks of what is open. The id of the disk that a drive holds before the first tick is the name of its storage; the
// others have ids of their own. key: where a disk is kept; others: the start of the keys of the disks that are in no drive then; own:
// the machine's own content for a storage.
export type DiskPlace = { media: HostInfo['media']; key: (id: string) => string; others: string; own: (storage: string) => DiskFile | null };

type Host = {
  post: (m: ToRunner) => void;
  place: () => DiskPlace | null; // null: nothing is open, or its disks cannot be changed now
  running: () => boolean;
  read: (files: File[]) => Promise<DiskFile[]>; // the disks among the files that the person chose
  blank: () => { about: string; bytes: Uint8Array } | null; // a new disk with nothing on it, where the machine has one
  changed: () => void; // what this browser keeps has changed
};

const SAID_MS = 4000; // how long the page says that a disk is in

export const sameBytes = (a: Uint8Array | undefined, b: Uint8Array): boolean => a?.length === b.length && b.every((x, i) => x === a[i]);

// Keeps the disks that the place does not have yet, in this order.
export async function addDisks(place: DiskPlace, files: DiskFile[]): Promise<void> {
  const have = await Promise.all(place.media.filter((m) => m.removable).map((m) => store.get<Disk>(place.key(m.name))));
  let added = Date.now();
  for (const f of files) {
    const key = place.key(sha256(f.bytes).slice(0, 16));
    if (have.some((d) => sameBytes(d?.original ?? d?.bytes, f.bytes)) || await store.has(key)) continue;
    await store.put(key, { ...f, added: added++ } satisfies Disk);
  }
}

export async function disksAt(place: DiskPlace): Promise<{ id: string; disk: Disk }[]> {
  const first = await Promise.all(place.media.filter((m) => m.removable).map(async (m) => ({ id: m.name, disk: await store.get<Disk>(place.key(m.name)) ?? place.own(m.name) })));
  const others = await Promise.all((await store.keys(place.others)).map(async (k) => ({ id: k.slice(place.others.length), disk: await store.get<Disk>(k) ?? null })));
  others.sort((a, b) => (a.disk?.added ?? 0) - (b.disk?.added ?? 0));
  return [...first, ...others].filter((x): x is { id: string; disk: Disk } => x.disk !== null);
}

export class Disks {
  private readonly host: Host;
  private drives: DriveStatus[] = [];
  private told = false; // whether the worker has said what is in the drives since the machine opened
  private saidTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(host: Host) {
    this.host = host;
    const dialog = el<HTMLDialogElement>('disks-dialog');
    el('disks').onclick = () => void this.render().then(() => dialog.showModal());
    el('disks-close').onclick = () => dialog.close();
    // The keys are the game's again, and none of them presses the button that opened this.
    dialog.onclose = () => el('disks').blur();
    const input = el<HTMLInputElement>('disks-add');
    input.onchange = () => void (async () => {
      const files = [...(input.files ?? [])];
      input.value = '';
      const place = host.place();
      if (!place || files.length === 0) return;
      try {
        await addDisks(place, await host.read(files));
        this.problem(null);
      } catch (e) {
        this.problem((e as Error).message);
      }
      await this.render();
      host.changed();
    })();
    el('disks-blank').onclick = () => void (async () => {
      const place = host.place();
      const blank = host.blank();
      if (!place || !blank) return;
      const n = (await disksAt(place)).filter((x) => x.disk.file.startsWith('Blank ')).length;
      // Every blank disk holds the same, so its id is not its content's.
      const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
      await store.put(place.key(id), { file: `Blank ${this.word()}${n === 0 ? '' : ` ${n + 1}`}`, bytes: blank.bytes, added: Date.now() } satisfies Disk);
      await this.render();
      host.changed();
    })();
  }

  // Another description, or the same from its start, is open.
  open(): void {
    this.drives = [];
    this.told = false;
    this.say(null);
    el<HTMLDialogElement>('disks-dialog').close();
    this.refresh();
  }

  // Shows the button where there is a disk that can be changed now.
  refresh(): void {
    const button = el('disks');
    button.hidden = this.drives.length === 0 || this.host.place() === null;
    if (button.hidden) return el<HTMLDialogElement>('disks-dialog').close();
    button.title = this.drives.length === 1 ? `Change the ${this.word()}` : `Change a ${this.word()}`;
    button.querySelector('span')!.textContent = this.word().replace(/^./, (c) => c.toUpperCase());
  }

  now(drives: DriveStatus[]): void {
    const was = this.told ? this.drives : drives;
    this.drives = drives;
    this.told = true;
    this.refresh();
    if (el<HTMLDialogElement>('disks-dialog').open) void this.render();
    const place = this.host.place();
    if (!place) return;
    void (async () => {
      const names = new Map((await disksAt(place)).map((x) => [x.id, x.disk.file]));
      for (const d of drives) {
        const before = was.find((x) => x.name === d.name);
        if (d.coming !== null && d.coming !== before?.coming) this.say(`${names.get(d.coming) ?? 'It'} goes into ${this.where(d.name)}${this.host.running() ? '…' : ' when the game runs on.'}`, true);
        else if (d.disk !== null && d.disk !== before?.disk) this.say(`${names.get(d.disk) ?? 'It'} is in ${this.where(d.name)}.`);
        else if (!d.full && d.coming === null && before && (before.full || before.coming !== null)) this.say(`There is no ${this.word()} in ${this.where(d.name)}.`);
      }
    })();
  }

  // What the storage is called, when it is the only one; several are drives, for disks.
  private word(): string {
    return this.drives.length === 1 ? this.drives[0].name.replace(/_/g, ' ') : 'disk';
  }

  private where(name: string): string {
    return this.drives.length === 1 ? 'the machine' : name.replace(/_/g, ' ').replace(/ ([a-z])$/, (_, c: string) => ` ${c.toUpperCase()}`);
  }

  private say(text: string | null, stay = false): void {
    const line = el('disks-said');
    if (this.saidTimer !== null) clearTimeout(this.saidTimer);
    this.saidTimer = text === null || stay ? null : setTimeout(() => this.say(null), SAID_MS);
    line.hidden = text === null;
    line.textContent = text ?? '';
  }

  private problem(text: string | null): void {
    el('disks-problem').hidden = text === null;
    el('disks-problem').textContent = text ?? '';
  }

  private async render(): Promise<void> {
    const place = this.host.place();
    if (!place) return;
    const list = await disksAt(place);
    const word = this.word();
    el('disks-title').textContent = el('disks').title;
    el('disks-note').textContent = `Put in the ${word} that the game asks for. What the game writes on a ${word} stays on it, in this browser.`;
    el('disks-none').hidden = list.length > 0;
    el('disks-none').textContent = `There is no ${word} here yet. Add the files of the game’s.`;
    const blank = this.host.blank();
    el('disks-blank').hidden = blank === null;
    el('disks-blank').textContent = `Add a blank ${word}`;
    el('disks-blank').title = blank?.about ?? '';
    el('disks-list').replaceChildren(...list.map(({ id, disk }) => {
      const at = this.drives.find((d) => d.disk === id);
      const to = this.drives.find((d) => d.coming === id);
      const button = (text: string, press: () => void, look = '') => {
        const b = make('button', { className: `button small${look}`, textContent: text });
        b.onclick = press;
        return b;
      };
      // What cannot be had back is asked for twice.
      const twice = (text: string, again: string, press: () => Promise<void>) => {
        const b = button(text, () => {
          if (b.textContent === again) void press().then(() => this.render()).then(this.host.changed);
          else b.textContent = again;
        }, ' quiet');
        return b;
      };
      const change = (drive: string, into: boolean) => () => {
        this.host.post({ t: 'change', name: drive, disk: into ? { id, bytes: disk.bytes } : null });
        el<HTMLDialogElement>('disks-dialog').close();
      };
      const puts = this.drives.filter((d) => d !== at && d !== to).map((d) => button(this.drives.length === 1 ? 'Put in' : `Put in ${this.where(d.name)}`, change(d.name, true), ' primary'));
      const first = place.media.some((m) => m.name === id);
      const free = !at && !to;
      return make('li', { dataset: { disk: id, at: at?.name ?? '' } },
        make('span', { className: 'disk-name' }, make('strong', {}, disk.file),
          make('span', { className: 'note' }, [at ? `In ${this.where(at.name)}` : to ? `Goes into ${this.where(to.name)}` : '', disk.original ? 'The game wrote on it' : ''].filter((t) => t !== '').join(' · '))),
        make('span', { className: 'state-actions' }, ...puts, at || to ? button('Take out', change((at ?? to)!.name, false)) : '',
          disk.original && free ? twice('Discard what the game wrote', 'Press again to discard it', async () => {
            await store.put(place.key(id), { file: disk.file, bytes: disk.original!, ...(disk.added === undefined ? {} : { added: disk.added }) } satisfies Disk);
            this.host.post({ t: 'renew', disk: id });
          }) : '',
          !first && free ? twice('Remove', 'Press again to remove it', () => store.remove(place.key(id))) : ''));
    }));
  }
}
