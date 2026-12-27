// The messages between the page (app.ts) and the worker that runs the Session (runner.ts).

import type { Alphabet, Form, Found, HostInfo, Lenses, Look, Mod, Recording, Source, Text, WordPlace } from '../src/index.ts';
import type { MemoryBytes } from '../src/letters.ts';
import type { Heard } from '../src/heard.ts';
import type { Box } from '../src/pixels.ts';
import type { Edge, Reason } from '../src/condition.ts';
import type { RuleText } from '../src/ruletext.ts';
import type { Reading } from './rules.ts';
import type { FileBytes } from './files.ts';
import type { Labels } from './diagram.ts';
import type { Pos } from '../src/syntax.ts';
import type { PixelShape } from '../src/ir.ts';
import type { Message, Plan } from '../src/together.ts';
import type { Manifest } from './together.ts';
import type { KeptGiven, Play } from './plays.ts';

// A save state: a Session snapshot, and which Session of which description it was taken in.
export type SaveState = {
  design: string; // the description's identity (see `designKey` in runner.ts)
  run: string; // the Session it was taken in; a state of any other Session starts a new Session
  generation: number; // how many restores had cut back that Session's log when the state was taken
  tick: number;
  logLength: number;
  state: Uint8Array;
  hash: string;
  drives?: Drives; // absent: every removable medium was the one that the page loaded before the first tick
  // The SHA-256 of the content of each medium that the machine reads in parts (src/ir.ts, Storage), which is not in the state.
  media?: Record<string, string>;
  given?: KeptGiven; // what the machine was given up to this state; absent: a UGM that did not keep it made the state
};

// The id of the disk in each removable medium's place (host.ts, `removable`), by the storage's name; null: none, or one
// without an id. A disk is any such medium, a tape too. Its id is the page's own, and the label of its load (host.ts, load).
export type Drives = Record<string, string | null>;
// A drive as the page shows it: the disk in it; whether it holds one; and the one that goes in next, once the drive has
// been empty for CHANGE_SECONDS (host.ts) of the machine's time.
export type DriveStatus = { name: string; disk: string | null; full: boolean; coming: string | null };

// 'fastest': the WebAssembly tier when the description has a module (src/wasm.ts, wasmSupport) and the browser runs
// it; else the compiled tier when the build generated the description's program; else the closure tier.
// 'wasm': the WebAssembly tier when the description has a module and the browser runs it, else the closure tier.
// 'compiled': the compiled tier when the build generated the description's program, else the closure tier.
// 'closure': the closure tier. 'reference': the reference interpreter.
export type TierChoice = 'fastest' | 'wasm' | 'compiled' | 'closure' | 'reference';

// The ways of running a Design, by what a person can choose: the reference interpreter first, whose behaviour
// defines what a description means, then the faster tiers, which are checked against it. ('fastest' is a choice
// among them, not a tier.)
export const TIERS: { choice: Exclude<TierChoice, 'fastest'>; name: string; about: string }[] = [
  { choice: 'reference', name: 'reference interpreter', about: 'defines what every description means' },
  { choice: 'closure', name: 'closure tree', about: 'runs a tree of closures, checked against the reference' },
  { choice: 'compiled', name: 'compiled', about: 'runs code generated at build time, checked against the reference' },
  { choice: 'wasm', name: 'WebAssembly', about: 'runs a WebAssembly module made from the description, checked against the reference' },
];
export const ACTIVITY_LIMIT = 262144;

export const tierName = (choice: Exclude<TierChoice, 'fastest'>): string => TIERS.find((t) => t.choice === choice)!.name;

export type ToRunner =
  // roots: the candidates, when known. lenses: the text of each lenses.json that came with the sources; the one whose
  // root is the opened root gives the description's lenses.
  // labels: what the about.json files say about the sources' components, for the machine's diagram (diagram.ts).
  // carry: start from the state of the open description where the two have the same state (runner.ts `open`).
  // rules: the text of rules (src/syntax.ts) that the root is given, if any. When the root cannot be given them, it runs
  // without them, and the 'contents' that answers 'start' says why.
  | { t: 'open'; sources: Source[]; root: string | null; roots: string[] | null; tier: TierChoice; lenses: string[]; labels: Labels; carry: boolean; rules: string | null }
  // Sent once the storages are loaded and before the first tick: the worker reads the content of every lens target
  // (the base), applies the mod to it, if one is given, and answers with 'contents'.
  | { t: 'start'; mod: Mod | null }
  // Where the samples of an audio output go: each channel's as a Float32Array, scaled to -1 .. 1, as the machine makes them.
  | { t: 'speaker'; name: string; port: MessagePort }
  // Elaborates sources without running them, and answers with 'checked'.
  | { t: 'check'; id: number; sources: Source[]; root: string | null }
  // Reads the content of every lens target in the running machine, and answers with 'live'.
  | { t: 'read' }
  // Writes content into the running machine (storage through the host boundary, memories and registers as a state
  // edit, from which a new Session starts), and answers with 'live'.
  | { t: 'write'; contents: Record<string, Uint8Array> }
  // Gives the running machine these rules in place of those it has (null: none), from the state it is in, and answers with
  // 'ruled'.
  | { t: 'rules'; text: string | null }
  // Completes a mod made here with the SHA-256 of each content that the person loaded and the machine never writes (the
  // game that the mod's rules are for), checks that the mod can be shared (src/mod.ts, checkMod), and answers with
  // 'sealed'.
  | { t: 'seal'; id: number; mod: Mod }
  // Looks for a value in the running machine's state (src/search.ts): with `first`, a new search. Answers with 'found'.
  | { t: 'look'; first: boolean; look: Look | null }
  // Asks for the values that the places found and the places that the rules name hold now, and answers with 'numbers'.
  | { t: 'numbers' }
  // Sets what the machine keeps at a found place, or at a place that the rules name, as a state edit (see 'write').
  | { t: 'set-found'; found: Found; value: number }
  | { t: 'set-place'; name: string; value: bigint }
  // Asks what last changed a value (src/cause.ts), before tick `until` when it is given, and answers with 'cause'.
  | { t: 'cause'; id: number; of: ValueAt; until: number | null }
  // Looks for changes of one byte that keep the machine from making the change that the last 'cause' found, and answers
  // with 'stops'.
  | { t: 'stops'; id: number }
  // Asks which of the other numbers that the machine keeps decided that the change that the last 'cause' found came when
  // it did (src/reason.ts), and answers with 'why'.
  | { t: 'why'; id: number }
  // Looks for changes of one byte that move an end of the values of reason `of` of the last 'why' to `to`, and answers
  // with 'moves'.
  | { t: 'moves'; id: number; of: number; edge: Edge; to: bigint }
  // Pauses the machine, and finds the rule by which it computes a number from one picture to the next (web/learner.ts). It
  // answers with 'rule-work' as it goes, and with 'rule' or 'rule-failed'; with 'rule-over' when the machine goes on before.
  | { t: 'rule'; id: number; of: ValueAt }
  // Sets bytes of what the machine keeps, all at once, as a state edit; those of the content that the person loaded may be
  // set to what their file holds (null). Answers with 'patched' for those of the content. text: what the person changed them
  // to and from, when they are a text.
  | { t: 'patch'; bytes: { byte: ByteAt; value: number | null }[]; text: Changed | null }
  // Looks for words in all that the running machine keeps (src/words.ts), `known` being an alphabet found already, and
  // answers with 'worded'.
  | { t: 'words'; words: string; known: Alphabet | null }
  // Asks for what the machine keeps now, in which its letters may be (src/letters.ts), and answers with 'letters'.
  | { t: 'letters'; of: number }
  // Asks for the texts in the memory of a place that are written in its alphabet and hold `holding`, and answers with 'texts'.
  | { t: 'texts'; id: number; place: WordPlace; holding: string }
  // Painting on the picture (web/painter.ts). 'paint' pauses the machine and finds which colours the pixels of a box of the
  // picture last shown, of a video of `width` by `height` pixels, can have: it answers with 'paint-work' as it goes, and
  // with 'canvas'. 'dab' paints pixels, by their places in the box, on what shows or on one of the things that lie in front
  // of it and let it through (`on` in Painting.flips, src/paint.ts). 'undab' takes the last dab back; both answer with 'painted'. 'paint-keep' puts what is painted in the running machine, and in the content that the person
  // loaded (see 'patch'), and answers with 'paint-kept'. id: of the 'paint' that they are about. Any of them may be
  // answered with 'paint-over': the machine has gone on from the picture.
  | { t: 'paint'; id: number; video: string; width: number; height: number; box: Box }
  | { t: 'dab'; id: number; places: number[]; colour: number; on: number }
  | { t: 'undab'; id: number }
  | { t: 'paint-keep'; id: number }
  // Changing notes (web/tuner.ts). 'listen' pauses the machine and hears the last seconds of it again: it answers with
  // 'listen-work' as it goes, with 'heard', and then with 'notes' as it finds them, near the time `at` first once
  // 'listen-near' names one. 'tune' has the machine play a part of those seconds with other notes, and answers with 'tuned'.
  // 'tune-keep' puts the notes in the running machine, and in the content that the person loaded (see 'patch'), and answers
  // with 'tune-kept'. Times are in seconds from the first one heard. id: of the 'listen' that they are about. Any of them may
  // be answered with 'listen-over': the machine has gone on.
  | { t: 'listen'; id: number; seconds: number }
  | { t: 'listen-near'; id: number; at: number }
  | { t: 'tune'; id: number; wanted: NoteWanted[]; from: number; to: number }
  | { t: 'tune-keep'; id: number; wanted: NoteWanted[] }
  // Goes back to a tick that the rewind keeps, and pauses there.
  | { t: 'go'; tick: number }
  | { t: 'run' }
  | { t: 'pause' }
  | { t: 'step'; ticks: number; untilFrame: boolean }
  // Answered with 'ready', once the machine has taken all that the page sent before it. of: the opening that it is about.
  | { t: 'ready'; of: number }
  | { t: 'speed'; factor: number | null } // null: as fast as the host can run
  | { t: 'input'; name: string; value: bigint }
  // disk: the id of a removable medium's content. mine: a medium's content is not what the game's files make it: the machine
  // wrote on it, or the person gave another, so that no one else's machine starts with it.
  | { t: 'load'; name: string; bytes: FileBytes; disk: string | null; mine: boolean }
  // Takes out what is in a removable medium's place, and puts a disk there (null: none). A disk that has been in the machine
  // since it opened holds what it held when it was taken out, whatever `bytes` is.
  | { t: 'change'; name: string; disk: { id: string; bytes: FileBytes } | null }
  // A disk that is in no drive holds what the page says from now on (see 'change').
  | { t: 'renew'; disk: string }
  // left: the state is the one that the person leaves the game in; the answer says it again.
  | { t: 'snapshot'; left: boolean }
  // media: the content of each medium in `state.media`, as far as the page has it.
  | { t: 'restore'; state: SaveState; media: Record<string, FileBytes> }
  | { t: 'view'; memory: string | null; from: number; count: number }
  // Asks for the Session's log (host.ts, Recording), and answers with 'recording'.
  | { t: 'recording' }
  // Starts the Session again from the state it started in and makes the recording's loads and inputs at their ticks,
  // up to the tick at which it ended (runner.ts, replay), and answers with 'replayed'.
  | { t: 'replay'; recording: Recording }
  // Plays (plays.ts). 'given' asks for what the machine was given since its first tick, and is answered with 'given'. 'watch'
  // starts the machine again as it started and gives it the play, at the speed that it runs at; the person's own inputs are
  // not taken, and what the machine writes is not kept. It is answered with 'watched' once the play has ended, where the
  // machine then pauses, or with 'not-watched' when the machine did not start as the play did. The machine is the person's
  // from where it is once 'take-over' says so, or once it runs on from the end of the play or is changed.
  | { t: 'given' }
  | { t: 'watch'; play: Play }
  | { t: 'take-over' }
  // Asks which registers and memories have changed since the last 'activity' (or since the description opened), and
  // answers with 'activity'.
  | { t: 'activity' }
  // Playing together (src/together.ts, web/together.ts). 'room-manifest' asks what the worker runs, to compare it with
  // the other browsers', and is answered with 'room-manifest'. 'room-start' starts a new Session from the description's
  // initial state with the content last loaded into each media (and none into the saves) and plays it in lockstep by
  // the plan. 'room-in' is a message from another browser. 'room-end' plays on alone, from where the game is.
  | { t: 'room-manifest' }
  | { t: 'room-start'; plan: Plan }
  | { t: 'room-in'; message: Message }
  | { t: 'room-end' }
  // Rewind and run-ahead (src/rewind.ts). 'rewind' starts (hold true) or stops holding back: while held, the machine
  // steps back a frame at a time through what the rewind keeps; when let go, it runs on if it ran before. 'rewind-budget'
  // sets how many bytes the rewind keeps; 'run-ahead' how many frames the frames shown run ahead (0: none).
  | { t: 'rewind'; hold: boolean }
  | { t: 'rewind-budget'; bytes: number }
  | { t: 'run-ahead'; frames: number };

// What the rewind keeps: from which tick on, the bytes it keeps and may keep, the bytes of the state it holds whole,
// how long its last capture took, and how long the last run-ahead took.
export type RewindStatus = { earliest: number; bytes: number; budget: number; stateBytes: number; captureMs: number; aheadMs: number };

// While playing together: the turn the Session is in, the seats whose inputs for the next turn it waits for, and the
// first turn at which the digests of the browsers' states differed, if any.
export type RoomStatus = { turn: number; waitingFor: number[]; diverged: { turn: number } | null };

export type Value = { path: string; width: number; value: bigint };

export type StateView = {
  tick: number;
  hash: string;
  regs: Value[];
  inputs: Value[];
  signals: Value[]; // not state: the values that settle from this state
  mems: { path: string; width: number; size: number }[];
  window: { path: string; width: number; from: number; values: bigint[] } | null;
};

// A value that the machine keeps: at a found place, or at one that the rules name.
export type ValueAt = { found: Found } | { name: string };
// A byte of what the machine keeps at an element of a memory (0: its lowest). `content` names it in the content that the
// person loaded, by its target key (src/lens.ts) and its place there; null when the machine itself writes that memory.
export type ByteAt = { path: string; index: number; width: number; byte: number; content: { target: string; offset: number } | null };
// A text of the game that the person changed: what it was, and what it is now.
export type Rewritten = { was: string; now: string };
// A part of a picture that they painted on: where, and how many pixels of it they painted.
export type Repainted = { picture: Box; painted: number };
// Notes of its music that they changed: how many.
export type Retuned = { notes: number };
export type Changed = Rewritten | Repainted | Retuned;
// A note heard: when, for how long, its pitch in semitones (69: A of 440 Hz), its voice, the name of what says it (notes with
// the same one change together), and whether that says it by whole semitones.
export type NoteView = { at: number; seconds: number; pitch: number; voice: number; field: string; whole: boolean };
// The pitch that a person wants for a note, by its place in the last 'notes'.
export type NoteWanted = { note: number; pitch: number };
// The semitones that the picture of a sound shows: the lowest, and how many.
export const LOWEST_NOTE = 24;
export const NOTES_SHOWN = 84;
// A place where words were found: the text before them, they, and the text after them; the width of its memory's elements;
// the key of the content that the person loaded which it is in, if any; and whether the words that the game shows were seen
// to come from there.
export type WordsView = { place: WordPlace; around: [string, string, string]; width: number; target: string | null; shown: boolean };
// The most texts, and places of words, that the page lists.
export const TEXTS_LISTED = 200;
export const PLACES_LISTED = 12;

// A piece of a formula (src/cause.ts, Piece), whose cell the page can ask about in turn, and the bytes of content that a
// number came from, with what they hold.
export type FormulaPiece = { text: string; cell: Found | null; from: (ByteAt & { value: number })[] };
// What last changed a value: the tick; how long before now, in seconds of the machine's clock (null without one); the
// bits that the value held before and after, of `width` bits; and of each part of it that changed, its place and formula.
export type CauseView = { tick: number; ago: number | null; width: number; was: bigint; now: bigint; form: Form | null; writes: { place: string; formula: FormulaPiece[] }[] };
// A change of one byte that stops it (src/cause.ts, Stop).
export type StopView = { byte: ByteAt; was: number; now: number; value: number; others: number };

// A number that decided it (src/condition.ts, Reason): `place` is the expression of where it is, and `cell` is null for what
// a host input holds.
export type ReasonView = { place: string; cell: Found | null; reason: Reason };

// A place that the rule of a number reads; `of` asks for its own rule, null where it has none that is asked for.
export type RuleRead = Reading & { of: ValueAt | null };

// A place that the machine's rules name, and the bits that it holds.
export type PlaceValue = { name: string; width: number; value: bigint };
// The most places that a search lists.
export const FOUND_LISTED = 24;

export type FromRunner =
  // drawing: the machine's diagram, as markup (drawing.ts). carried: with `carry`, how many registers and memories
  // kept their values; otherwise null. turn: the signal that is 1 in the ticks in which the first video's picture is
  // whole, by its path, for rules to run after each picture (syntax.ts, rules); null for a machine without a video.
  // loaded: the addresses of all that the worker has loaded.
  | { t: 'opened'; info: HostInfo; root: string; design: string; run: string; tier: string; lenses: Lenses | null; lensError: string | null; turn: string | null; drawing: string; carried: number | null; loaded: string[] }
  // The paths of the registers and memories whose values changed; memories of more than ACTIVITY_LIMIT elements, or
  // of elements wider than 32 bits, are not compared.
  | { t: 'activity'; changed: string[] }
  | { t: 'choose'; roots: string[] } // the sources have more than one possible root component
  | { t: 'error'; message: string; at: Pos | null } // at: where in the sources, for an error in a description
  // Content by target key (lens.ts): before the mod, and as the machine starts. modError: why the mod was not applied.
  | { t: 'contents'; base: Record<string, Uint8Array>; current: Record<string, Uint8Array>; mod: Mod | null; modError: string | null }
  // roots: the components that can be the root; root: the one elaborated, if any.
  | { t: 'live'; contents: Record<string, Uint8Array> }
  // error: why the machine does not have the rules asked for (it goes on with those it had); at: where in their text.
  | { t: 'ruled'; error: string | null; at: Pos | null; text: string | null; design: string; tier: string }
  | { t: 'sealed'; id: number; mod: Mod; problems: string[] }
  // count: the places left; list: the first of them (at most FOUND_LISTED).
  | { t: 'found'; count: number; list: Found[] }
  | { t: 'numbers'; list: Found[]; places: PlaceValue[] }
  // cause: null when there is none, and why.
  | { t: 'cause'; id: number; cause: CauseView | null; why: string }
  | { t: 'stops'; id: number; stops: StopView[] }
  | { t: 'why'; id: number; reasons: ReasonView[] }
  | { t: 'moves'; id: number; of: number; stops: StopView[] }
  // done: how much of the pictures is looked at, or of the time for finding the rule has passed, from 0 to 1.
  | { t: 'rule-work'; id: number; part: 'turns' | 'rule'; done: number }
  // rule: null when none was found. right: in how many of the last `turns` pictures it is right. trials: how many trials in a
  // row came out as it says; sure: whether these are as many as were asked for.
  | { t: 'rule'; id: number; rule: RuleText | null; reads: RuleRead[]; turns: number; right: number; trials: number; sure: boolean }
  | { t: 'rule-failed'; id: number; why: string }
  | { t: 'rule-over'; id: number }
  // base: what the person's own file holds there. prints: the SHA-256 fingerprint of all that it holds, by target key.
  | { t: 'patched'; bytes: { target: string; offset: number; base: number; value: number }[]; prints: Record<string, string>; text: Changed | null }
  // count: the places found; list: the first of them (at most PLACES_LISTED).
  | { t: 'worded'; count: number; list: WordsView[] }
  // of: the opening that was asked about.
  | { t: 'letters'; of: number; memories: MemoryBytes[] }
  // count: how many texts there are; list: those nearest to the place (at most TEXTS_LISTED).
  | { t: 'texts'; id: number; count: number; list: Text[] }
  // done: how much of the pixels, or of the colours, is found, from 0 to 1.
  | { t: 'paint-work'; id: number; part: 'pixels' | 'colours' | 'origins'; done: number }
  // Of each pixel of the box, row by row: its colour (0xRRGGBB), the colours that it can have, and whether it can have about
  // any other. fronts: how many things lie in front of what shows and let it through, at the pixel with
  // the most.
  | { t: 'canvas'; id: number; box: Box; pixels: Uint32Array; ways: Uint32Array[]; any: boolean[]; fronts: number }
  // The box as the machine shows it now, how many of the pixels painted last cannot have that colour, how many dabs can be
  // taken back, and the whole picture as RGBA bytes.
  | { t: 'painted'; id: number; pixels: Uint32Array; refused: number; undo: number; picture: Uint8Array }
  // painted: how many pixels are put in the machine; passing: how many of them only until the machine makes them anew.
  | { t: 'paint-kept'; id: number; painted: number; passing: number }
  | { t: 'paint-failed'; id: number; why: string }
  | { t: 'paint-over'; id: number }
  | { t: 'listen-work'; id: number; part: 'sound' | 'notes' | 'change' | 'origins'; done: number }
  // The sounds of the machine's outputs, between -1 and 1, and a picture of them (src/heard.ts, pictureOf).
  | { t: 'heard'; id: number; seconds: number; sounds: Heard[]; columns: number; picture: Uint8Array }
  // All the notes found so far; those told before keep their places.
  | { t: 'notes'; id: number; notes: NoteView[] }
  // The sounds from the time `from` on, and the pitches that the notes have in them: the nearest that the game can say.
  | { t: 'tuned'; id: number; wanted: NoteWanted[]; from: number; sounds: Heard[] }
  // notes: how many are put in the machine; passing: how many of them only until the machine makes them anew.
  | { t: 'tune-kept'; id: number; notes: number; passing: number }
  | { t: 'listen-failed'; id: number; why: string }
  | { t: 'listen-over'; id: number }
  | { t: 'checked'; id: number; roots: string[]; root: string | null; error: string | null; at: Pos | null; ms: number }
  // time: the frame's time by the machine's clock, at the speed it runs at (ms), for the page to show it at (steps.ts); null
  // for a frame to be shown at once.
  | { t: 'frame'; name: string; time: number | null; width: number; height: number; pixelShape: PixelShape; rgba: Uint8Array }
  | { t: 'ready'; of: number }
  // advancing: the machine is running or stepping, so the worker spends its time running ticks.
  // watching: whether the machine is still a play's (see 'watch').
  | { t: 'status'; tick: number; running: boolean; advancing: boolean; ticksPerSecond: number; fitted: number; room: RoomStatus | null; rewind: RewindStatus | null; watching: boolean } // fitted: how many times the machine's module has been fitted to what it does (fitter.ts)
  // The machine changed the content of a save or media memory; disk: the id of a removable medium's content.
  | { t: 'save'; name: string; bytes: Uint8Array; disk: string | null }
  | { t: 'drives'; drives: DriveStatus[] } // sent when it differs from the last
  | { t: 'view'; view: StateView }
  | { t: 'recording'; recording: Recording }
  // A replay has reached the tick at which its recording ended: the state the recording ended in, and the state the
  // Session is in.
  | { t: 'replayed'; end: Recording['end']; tick: number; hash: string }
  // end: of a play that ends where the machine is.
  | { t: 'given'; given: KeptGiven; end: Play['end'] }
  | { t: 'watched'; same: boolean } // same: the machine's picture is the one that the play ended with
  | { t: 'not-watched'; why: string }
  | { t: 'snapshot'; state: SaveState; left: boolean }
  // manifest: null when the description cannot be played together, and why. digestMs: how long a digest of the state
  // took here, for the plan's digestEvery.
  | { t: 'room-manifest'; manifest: Manifest | null; why: string | null; digestMs: number }
  // Messages for the other browsers.
  | { t: 'room-out'; messages: Message[] };
