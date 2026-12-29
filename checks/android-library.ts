// The class library of UGM's Android phone (machines/android): Android's own, of version 4.4, as its makers published it compiled,
// under the Apache License 2.0, with UGM's own classes (checks/android) for what a real phone has in native code.
//
// Two kinds of UGM's classes take the place of Android's. A class with the name of one of Android's stands for it whole. A class
// `C$Native` has static methods that stand for the methods of C with their names and types, the object first if there is one:
// a method marked @At is then the machine's own, and any other is called from the stub that C gets.

import { parameters, readClass, rewritten, type ClassInfo, type Instead } from './class-files.ts';
import { Program } from './java-compiler.ts';
import type { Files } from './java-library.ts';
import type { CheckEnv } from '../src/evidence.ts';
import { zip } from '../web/zip.ts';

const CORE_PACKAGES = /^(java|javax\/(crypto|net|security|xml|microedition)|libcore|dalvik|sun\/misc|org\/(json|xml|xmlpull|kxml2|w3c|robovm\/rt\/Refl.*|apache\/harmony))(\/|\.)/;
// What of the framework no game of the machine needs, or needs native code that is not described.
const LEFT_OUT = new RegExp(`^(${[
  'android/(app/(admin|backup|usagestats)|drm|filterfw|filterpacks|gesture/.*Library|hardware/(camera2|display/Wifi|input/.*Sideband|usb)|media/(effect|videoeditor)|mtp|net/(http|sip|wifi/(?!Wifi))|nfc|renderscript|speech|telephony/(cdma|gsm)|test|service/(dreams|notification|wallpaper))',
  'com/android/(webview|future|location|okhttp|org|server|commands|internal/(app/(backup|procstats|ProcessStats)|backup|http|net|os/(ProcessStats|Batt.*Stats|SamplingProf.*|WrapperInit|ZygoteConn.*)|telephony/(?!I[A-Z])|widget/multiwaveview))',
  'android/ddm|com/google/(?!android/collect).*|gov|javax/(?!microedition/khronos).*|java|libcore|dalvik/(bytecode|system/profiler)|sun|org/(?!ccil)|junit|SQLite|jsr166|vogar|tests',
].join('|')})/`);

// Which of Android's packages of drawables are kept: the densities of the phone's screen, and what stands for all.
const RESOURCES = /^(resources\.arsc|AndroidManifest\.xml|res\/(?!.*(-(ldpi|xhdpi|xxhdpi|tvdpi|sw\d+dp|car|television|watch|large|xlarge)[-/])).*)$/;

export type Entry = { name: string; read: () => Promise<Uint8Array> };
// The files of an archive (ZIP), each read when it is asked for.
export function entries(data: Uint8Array): Entry[] {
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  let end = data.length - 22;
  while (view.getUint32(end, true) !== 0x06054b50) end--;
  const out: Entry[] = [];
  for (let i = 0, at = view.getUint32(end + 16, true), n = view.getUint16(end + 10, true); i < n; i++) {
    const from = view.getUint32(at + 42, true);
    const size = view.getUint32(at + 20, true);
    const packed = view.getUint16(at + 10, true) !== 0;
    const name = new TextDecoder().decode(data.subarray(at + 46, at + 46 + view.getUint16(at + 28, true)));
    out.push({
      name,
      read: async () => {
        const start = from + 30 + view.getUint16(from + 26, true) + view.getUint16(from + 28, true);
        const part = data.slice(start, start + size);
        return packed ? new Uint8Array(await new Response(new Blob([part]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) : part;
      },
    });
    at += 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return out;
}

// The table of resources without what other languages than English and other densities have, and without the texts that only those use.
export function pruned(table: Uint8Array): Uint8Array {
  const v = new DataView(table.buffer, table.byteOffset, table.length);
  const u16 = (a: number): number => v.getUint16(a, true), u32 = (a: number): number => v.getUint32(a, true);
  const chunks = (from: number, to: number): number[] => { const r: number[] = []; for (let a = from; a < to; a += u32(a + 4)) r.push(a); return r; };
  const [pool, ...packages] = chunks(12, table.length);
  const used = new Set<number>();
  const kept = (a: number): boolean => {
    if (u16(a) !== 0x201) return true;
    const language = table[a + 28] ? String.fromCharCode(table[a + 28], table[a + 29]) : '', region = table[a + 30], density = u16(a + 34);
    if (language && language !== 'en' || region && region !== 85 || ![0, 160, 240, 0xffff].includes(density)) return false;
    for (let i = 0, start = a + u32(a + 16); i < u32(a + 12); i++) {
      const at = u32(a + u16(a + 2) + i * 4);
      if (at === 0xffffffff) continue;
      const e = start + at, many = u16(e + 2) & 1, n = many ? u32(e + 12) : 1;
      for (let k = 0; k < n; k++) { const value = e + u16(e) + (many ? k * 12 + 4 : 0); if (table[value + 3] === 3) used.add(u32(value + 4)); }
    }
    return true;
  };
  const left = packages.map((p) => ({ p, parts: chunks(p + u16(p + 2), p + u32(p + 4)).filter(kept) }));
  const strings = u32(pool + 8), styles = u32(pool + 12), from = pool + u32(pool + 20), looks = pool + u32(pool + 24), offsets = pool + 28;
  for (let i = 0; i < styles; i++) if (used.has(i)) for (let a = looks + u32(offsets + (strings + i) * 4); u32(a) !== 0xffffffff; a += 12) used.add(u32(a));
  const out: number[] = [], texts: number[] = [0, 0, 0, 0], at: number[] = [];
  const word = (n: number): void => { out.push(n & 255, n >>> 8 & 255, n >>> 16 & 255, n >>> 24); };
  for (let i = 0; i < strings; i++) {
    if (!used.has(i)) { at.push(0); continue; }
    let a = from + u32(offsets + i * 4), length = 0;
    const start = a;
    a += table[a] & 128 ? 2 : 1;
    if (table[a] & 128) length = (table[a++] & 127) << 8;
    length += table[a++];
    at.push(texts.length);
    for (let k = start; k <= a + length; k++) texts.push(table[k]);
  }
  while (texts.length % 4) texts.push(0);
  const size = 28 + (strings + styles) * 4, end = styles ? pool + u32(pool + 4) : looks;
  if (!(u32(pool + 16) & 256)) throw new Error('the texts of the resources are not in UTF-8');
  [u32(pool), size + texts.length + (styles ? end - looks : 0), strings, styles, 256, size, styles ? size + texts.length : 0, ...at].forEach(word);
  const parts: Uint8Array[] = [];
  const styled = table.slice(offsets + strings * 4, offsets + (strings + styles) * 4);
  parts.push(Uint8Array.from(out), styled, Uint8Array.from(texts), table.slice(looks, styles ? end : looks));
  for (const { p, parts: of } of left) {
    const head = table.slice(p, p + u16(p + 2));
    new DataView(head.buffer).setUint32(4, head.length + of.reduce((n, a) => n + u32(a + 4), 0), true);
    parts.push(head, ...of.map((a) => table.subarray(a, a + u32(a + 4))));
  }
  const all = new Uint8Array(12 + parts.reduce((n, x) => n + x.length, 0));
  all.set(table.subarray(0, 12));
  new DataView(all.buffer).setUint32(4, all.length, true);
  let to = 12;
  for (const x of parts) { all.set(x, to); to += x.length; }
  return all;
}

export type Library = { classes: Map<string, Uint8Array>; others: { name: string; bytes: Uint8Array }[] };
// Android's classes and resources as they were published, those that are kept.
export async function published(framework: Uint8Array, core: Uint8Array): Promise<Library> {
  const classes = new Map<string, Uint8Array>();
  const others: Library['others'] = [];
  for (const [data, kept] of [[core, (n: string) => CORE_PACKAGES.test(n)], [framework, (n: string) => !LEFT_OUT.test(n)]] as const) {
    for (const e of entries(data)) {
      if (e.name.endsWith('.class')) { if (kept(e.name) && !classes.has(e.name.slice(0, -6))) classes.set(e.name.slice(0, -6), await e.read()); } else if (data === framework && RESOURCES.test(e.name)) others.push({ name: e.name, bytes: e.name === 'resources.arsc' ? pruned(await e.read()) : await e.read() });
    }
  }
  return { classes, others };
}

const NATIVE = 256, STATIC = 8, PRIVATE = 2, INTERFACE = 512, ABSTRACT = 1024;

// The phone's services answer what programs ask through interfaces of up to a hundred methods, of which UGM describes those that matter to a
// game. A class of UGM's that is a service extends C$Rest instead of C or of C$Stub: that is written here, and says of each method that is left
// that it was asked for, and returns 0, false or null.
const REST = [
  'android/app/ActivityManagerNative', 'android/app/IAlarmManager$Stub', 'android/app/INotificationManager$Stub', 'android/content/ContentProviderNative', 'android/content/IClipboard$Stub',
  'android/content/pm/IPackageManager$Stub', 'android/hardware/display/IDisplayManager$Stub', 'android/hardware/input/IInputManager$Stub',
  'android/media/IAudioService$Stub', 'android/net/IConnectivityManager$Stub', 'android/os/IPowerManager$Stub', 'android/os/IUserManager$Stub', 'android/os/IVibratorService$Stub', 'android/os/storage/IMountService$Stub',
  'android/view/IWindowManager$Stub', 'android/view/IWindowSession$Stub', 'android/view/accessibility/IAccessibilityManager$Stub',
  'android/webkit/WebViewFactoryProvider', 'android/webkit/WebViewFactoryProvider$Statics', 'android/webkit/WebViewProvider', 'android/webkit/WebViewProvider$ScrollDelegate', 'android/webkit/WebViewProvider$ViewDelegate',
  'com/android/internal/view/IInputMethodManager$Stub',
];
const NUMBERS: Record<string, string> = { Z: 'boolean', B: 'byte', C: 'char', S: 'short', I: 'int', J: 'long', F: 'float', D: 'double', V: 'void' };
const javaType = (t: string): string => (t[0] === '[' ? `${javaType(t.slice(1))}[]` : (NUMBERS[t] ?? t.slice(1, -1).replaceAll('/', '.')));
function restOf(name: string, classes: Map<string, Uint8Array>): string {
  const there = new Set<string>(), left = new Map<string, string>();
  const look = (n: string): void => {
    const bytes = classes.get(n);
    if (!bytes) return;
    const c = readClass(bytes);
    for (const m of c.methods) if (m.flags & ABSTRACT) left.set(m.name + m.type, m.name); else there.add(m.name + m.type);
    if (c.up) look(c.up);
    c.interfaces.forEach(look);
  };
  look(name);
  const at = name.lastIndexOf('/');
  const known = (type: string): boolean => [...type.matchAll(/L([^;]+);/g)].every(([, c]) => classes.has(c));
  const methods = [...left].filter(([key, m]) => !there.has(key) && known(key.slice(m.length))).map(([key, m]) => {
    const type = key.slice(m.length), back = type.slice(type.indexOf(')') + 1);
    const answer = back === 'V' ? '' : ` return ${back === 'Z' ? 'false' : back in NUMBERS ? '0' : back === 'Ljava/util/List;' ? 'new java.util.ArrayList()' : /^\[[^[]/.test(back) ? `new ${javaType(back.slice(1))}[0]` : 'null'};`;
    return `  public ${javaType(back)} ${m}(${parameters(type).map((p, i) => `${javaType(p)} p${i}`).join(', ')}) { Machine.unanswered("${name.slice(at + 1).replace('$Stub', '')}.${m}");${answer} }`;
  });
  return `package ${name.slice(0, at).replaceAll('/', '.')};\nimport ugm.Machine;\npublic abstract class ${name.slice(at + 1).replace('$Stub', '')}$Rest ${readClass(classes.get(name)!).flags & INTERFACE ? 'implements' : 'extends'} ${name.slice(at + 1)} {\n${methods.join('\n')}\n}\n`;
}
export type Built = { classes: Map<string, Uint8Array>; others: Library['others']; missing: string[] };
export function built(from: Library, source: Files): Built {
  const known = new Map(from.classes);
  const rest = Object.fromEntries(REST.map((name) => [`${name}$Rest.java`, restOf(name, from.classes)]));
  const own = new Program({ ...rest, ...source }, {}, (n) => known.get(n)).compile();
  const classes = new Map<string, Uint8Array>();
  const instead = new Map<string, Map<string, Instead>>();
  const missing: string[] = [];
  for (const { name, bytes } of own) {
    classes.set(name, bytes);
    if (!name.endsWith('$Native')) continue;
    const of = name.slice(0, -7);
    const c = from.classes.get(of);
    if (!c) throw new Error(`${name}: there is no ${of}`);
    const methods = new Map(readClass(c).methods.map((m) => [m.name + m.type, m]));
    const all = new Map<string, Instead>();
    let code = false;
    for (const m of readClass(bytes).methods) {
      if (m.name === '<init>' || m.name === '<clinit>' || m.flags & PRIVATE) { if (m.name !== '<init>') code = true; continue; }
      const self = `L${of};`;
      const same = methods.get(m.name + m.type);
      const key = same && same.flags & STATIC ? m.name + m.type : parameters(m.type)[0] === self ? `${m.name}(${m.type.slice(1 + self.length)}` : '';
      const target = methods.get(key);
      if (!target || (target.flags & STATIC) !== (key === m.name + m.type ? STATIC : 0)) throw new Error(`${name}: ${of} has no method for ${m.name}${m.type}`);
      const at = m.attributes.find((a) => a.name === 'At');
      if (!at) code = true;
      all.set(key, at ? { at: bytesAt(bytes, at.at) } : { of: name, type: m.type });
    }
    if (!code) classes.delete(name);
    instead.set(of, all);
  }
  for (const [name, bytes] of from.classes) {
    if (classes.has(name)) continue;
    let c: ClassInfo;
    try { c = readClass(bytes); } catch (e) { throw new Error(`${name}: ${String(e)}`); }
    const mine = instead.get(name);
    for (const m of c.methods) if (m.flags & NATIVE && !mine?.has(m.name + m.type)) missing.push(`${name}.${m.name}${m.type}`);
    classes.set(name, rewritten(c, mine));
  }
  return { classes, others: from.others, missing };
}
const bytesAt = (b: Uint8Array, at: number): number => b[at] << 8 | b[at + 1];

// The library as the machine reads it: an archive whose files are stored as they are.
export const packed = (b: Pick<Built, 'classes' | 'others'>): Uint8Array =>
  zip([...[...b.classes].map(([name, bytes]) => ({ name: `${name}.class`, bytes })), ...b.others.map((o) => ({ name: `android/${o.name}`, bytes: o.bytes }))]);

// ----- the library as the site serves it (machines/android/setups.json, the served medium `library`)

type Pin = { url: string; bytes: number };
type Reading = Pick<CheckEnv, 'text' | 'list'>;

// The upstream files that the library is made of, in the order in which they follow each other.
export async function upstreams(env: Reading): Promise<Pin[]> {
  const { upstream, served } = JSON.parse(await env.text('machines/android/setups.json')) as { upstream: Record<string, Pin>; served: { library: { file: { from: string; steps: { append?: string }[] } } } };
  const { from, steps } = served.library.file;
  return [from, ...steps.flatMap((s) => s.append ?? [])].map((id) => upstream[id]);
}

// The files that UGM's own classes are in: those of checks/android, and the reader of MIDI files that the Java phone has too.
async function own(env: Reading): Promise<Files> {
  const names = [...(await env.list('checks/android')).map((n) => `checks/android/${n}`), 'checks/java/score.java'];
  return Object.fromEntries(await Promise.all(names.map(async (n): Promise<[string, string]> => [n, await env.text(n)])));
}

// SQLite itself, which NestedVM translated from the instructions of a processor to those of the Java machine, and what it needs of NestedVM.
const SQLITE = /^org\/(sqlite\/SQLite|ibex\/nestedvm\/(Runtime(?!Compiler)|UnixRuntime|UsermodeConstants|Registers|util\/(?!ELF|Platform)).*)\.class$/;

// The class library: Android's framework and core library, SQLite as Java classes, and Android's fonts and time zones. files: the
// content of each of the upstream files.
export async function served(env: Reading, files: Uint8Array[]): Promise<Uint8Array> {
  const [framework, core, sqlite, ...others] = files;
  const from = await published(framework, core);
  for (const e of entries(sqlite)) if (SQLITE.test(e.name)) from.classes.set(e.name.slice(0, -6), await e.read());
  const b = built(from, await own(env));
  const names = (await upstreams(env)).slice(3).map(({ url }) => url.split('/').at(-1)!);
  b.others.push(...others.map((bytes, i) => ({ name: `system/${names[i] === 'tzdata' ? 'usr/share/zoneinfo' : 'fonts'}/${names[i]}`, bytes })));
  return packed(b);
}
