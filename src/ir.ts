// The elaborated form of a description: one flattened, fully resolved, width-checked machine.
//
// Elaboration (elaborate.ts) turns source text into a Design. The reference interpreter (interpret.ts) gives a
// Design its meaning. Every other way of running a Design must produce the same states and outputs.
//
// Values: every value is an unsigned integer of a stated width w (1 <= w), 0 <= value < 2^w. Every operation
// produces a value of its stated width; arithmetic wraps modulo 2^w.
//
// One tick of a machine:
//   1. settle: evaluate every combinational assignment, in `comb` order, from the state and the host inputs.
//   2. clock:  run every tick body, in `ticks` order, with signals frozen at their settled values.
// A tick body reads and writes the state of its own instance, and reads signals. An instance's state can be state
// that its container gives it, so one register or memory can be the state of more than one instance. Tick bodies run
// one after another, in `ticks` order (each instance before the instances inside it, these in the order of their
// declarations), and each reads the state as the bodies before it in the tick left it.

export type Width = number;

export type RegSlot = { path: string; width: Width; init: bigint };
export type MemSlot = { path: string; width: Width; size: number; init: number | null }; // init: the table of its power-on contents (null: all 0)
export type SignalSlot = { path: string; width: Width; role: 'input' | 'output' | 'internal' };
export type Table = { name: string; width: Width; values: bigint[] };

export type BinOp =
  | 'add' | 'sub' | 'mul' | 'divu' | 'remu'
  | 'and' | 'or' | 'xor'
  | 'shl' | 'shr' | 'sar'
  | 'eq' | 'ne' | 'ltu' | 'leu' | 'lts' | 'les';

export type Expr =
  | { k: 'const'; w: Width; v: bigint }
  | { k: 'reg'; w: Width; slot: number }
  | { k: 'mem'; w: Width; slot: number; index: Expr }
  | { k: 'table'; w: Width; table: number; index: Expr }
  | { k: 'sig'; w: Width; slot: number }
  | { k: 'local'; w: Width; slot: number }
  | { k: 'slice'; w: Width; e: Expr; lo: number }
  | { k: 'not'; w: Width; e: Expr }
  | { k: 'neg'; w: Width; e: Expr }
  | { k: 'bin'; w: Width; op: BinOp; l: Expr; r: Expr }
  | { k: 'mux'; w: Width; c: Expr; t: Expr; f: Expr }
  | { k: 'zext'; w: Width; e: Expr }
  | { k: 'sext'; w: Width; e: Expr }
  | { k: 'cat'; w: Width; parts: Expr[] } // parts[0] is the most significant
  | { k: 'call'; w: Width; fn: number; args: Expr[] };

// Where an assignment stores its value. `lo` and `w` of a Set select the bits lo .. lo+w-1 of the place.
export type Place =
  | { k: 'reg'; slot: number }
  | { k: 'mem'; slot: number; index: Expr }
  | { k: 'local'; slot: number };

// Bits lo .. lo+w-1 of a place.
export type PlacePart = { place: Place; lo: number; w: Width };

// A place that rules name (syntax.ts, place), for the tools that show and set what a machine keeps there: `parts` are the
// places that hold it, the most significant bits first, whose indices read only state and signals of the Design.
export type NamedPlace = { rules: string; name: string; width: Width; parts: PlacePart[] };

// A pattern matches a value v when (v & care) == value.
export type Pattern = { care: bigint; value: bigint };

export type Stmt =
  | { k: 'set'; place: Place; lo: number; w: Width; value: Expr }
  | { k: 'if'; cond: Expr; then: Stmt[]; else: Stmt[] }
  | { k: 'match'; subject: Expr; arms: { patterns: Pattern[]; body: Stmt[] }[] } // the first matching arm runs
  // local = from, from+1, .. to-1. `until`, when given, ends the loop at the start of the first step at which it is
  // not 0. Elaboration never gives it: only optimize.ts does, in the Designs that a tier (wasm.ts) makes for itself, so
  // no other executor meets it. `samePath`, when given, changes nothing that the loop does: it says that two steps at
  // whose starts these expressions have the same values mostly take the same branches (syntax.ts, "same_path"), which
  // paths.ts uses.
  | { k: 'for'; local: number; from: bigint; to: bigint; body: Stmt[]; until?: Expr; samePath?: Expr[] }
  | { k: 'proc'; proc: number; args: Expr[] }
  | { k: 'return'; value: Expr | null };

// A function or procedure body. Parameters occupy locals 0 .. params-1.
// `tabled`, which elaboration never gives (only tabulate.ts does), says that a table of a fn's results, for every value
// of its parameters, is worth its size. `sameAs`, when given, names an instruction (instructions.ts) that computes what the
// body of a fn does; the body alone says what the fn is.
export type Routine = { name: string; params: Width[]; locals: Width[]; body: Stmt[]; tabled?: true; sameAs?: string };

export type CombAssign = { signal: number; value: Expr };
export type TickBody = { instance: string; locals: Width[]; body: Stmt[] };

export type Rational = { num: bigint; den: bigint };
// A video: `mem` holds width x height pixels, row by row. When `shown` is given, the picture's size is the values of
// those signals in the frame's tick, columns by rows, and each frame is the first columns x rows pixels of `mem`, row
// by row: columns is taken as at least 1 and at most width x height, and rows as at least 1 and at most the rows of
// that many columns that the memory holds. `pixelShape` is the shape in which the machine's display showed each pixel:
// `across` units wide for every `down` units tall, in lowest terms; { across: 1, down: 1 } is a square pixel. A
// machine whose display shows pixels of a shape that changes (with a video mode) gives it as the values of the
// signals `acrossSignal` and `downSignal` in the frame's tick, each taken as at least 1, in place of fixed numbers.
// A frame's picture is shown columns x across units wide and rows x down units tall, so a picture whose shown size
// changes keeps the shape of its pixels.
export type Video = { name: string; mem: number; width: number; height: number; frame: number; shown: { columns: number; rows: number } | null; pixelShape: PixelShape | { acrossSignal: number; downSignal: number } };
export type PixelShape = { across: number; down: number };
export type Audio = { name: string; rate: Rational; strobe: number; channels: number[] };
// A storage: `optional` media is content that the machine runs without, so that a host need not ask for it. `length`,
// when not null, is a register that the host sets, each time it loads the storage, to the number of the memory's
// elements that the content fills (the size of the medium that a person inserts, such as a cartridge's ROM).
// `removable` media is a medium that a person takes out of the machine, and puts another in its place, while the machine
// runs, such as a disk in a drive: it is optional and has a `length`, whose 0 is how the machine senses that there is
// none.
// A medium with a `part` is one that the machine reads in parts, such as a disc that a memory of the machine's could not
// hold. Its memory holds a part of the content: the first elements of it once the host has loaded it, and, after each tick
// in which the signal `fetch` is 1, its elements from the one on whose number the signal `at` has in that tick (0 past
// its end). Its `length` counts the elements of the whole content, and `most` is how many there can be. No tick body writes
// the memory. The content is no state of the machine, as an input is none.
// A machine that writes on such a medium does so in a save whose `changes` is the medium's name, and the medium then holds
// what the save says over the content. The save is a list of records, of which its `length` counts the elements. A record
// is the number of a part of the content, in as many elements as make 32 bits, the lowest first, and then the part's
// elements: part n has the elements from n x S on, where S is the size of the medium's memory. No two records are of the
// same part.
export type Part = { at: number; fetch: number; most: number }; // at, fetch: signal slots
export type Storage = { name: string; mem: number; optional: boolean; length: number | null; removable: boolean; part: Part | null; changes: string | null };
// A keyboard: bit k of the `in` port `input` is 1 while the person holds the key that types character chars[k], a
// Unicode code point, with 8 for backspace, 9 for tab, 13 for return, 27 for escape and 127 for delete; 0: no key of
// the keyboard sets bit k. With `held` empty, the keys type `chars` while no bit that another keyboard of the input
// holds is 1; otherwise they type `chars` while one of the bits `held` is 1 (a shift key, say), and a host that types
// one of these characters sets the first of them. An input has at most one keyboard for each set of `held` bits.
export type Keyboard = { name: string; input: number; chars: number[]; held: number[] };
// Places: bit k of the `in` port `input` is 1 while the person holds the key at place usages[k] on a keyboard, given
// as the key's usage ID in the Keyboard/Keypad page (07h) of the USB HID Usage Tables (04h the A key, E1h the left
// shift key, 5Fh the keypad's 7, ...); 0: no place. A place is the place of at most one bit of an input.
export type Places = { name: string; input: number; usages: number[] };
// A pad: the controls that a person holds to set bits of the `in` port `input`. `directions` gives the bit of each
// direction of a direction pad (null for a direction it does not have), or is null when the pad has no direction
// pad; each button gives its bit and the label that names it to the person. Bit k is 1 while the person holds the
// control of bit k. Each of `sticks` is a stick that leans any way and springs back to its centre: the `in` ports x and y
// hold how far the person pushes it to the right and down, as signed numbers of the ports' widths, from the least (all
// the way to the left, or up) to the greatest, and 0 at its centre.
export type Directions = { up: number | null; down: number | null; left: number | null; right: number | null };
export type Pad = { name: string; input: number; directions: Directions | null; buttons: { bit: number; label: string }[]; sticks: { x: number; y: number }[] };
// A pointer, such as a mouse or a touch, over the video `video` (an index into `video`). A pointer gives where it is,
// where it has moved, or both. Where it is: the host holds the `in` ports x and y at the column and row of the pixel
// under it, as that video shows its pixels, keeping their last values while the pointer is off the video. Where it
// has moved: `motionX` and `motionY` count the pointer's motion, to the right and down, in pixels of that video as
// it shows them, from 0 when the host starts and wrapping at their widths; they count motion that has no position
// too, such as a mouse's while the host holds it to the video (as a page's pointer lock does). Bit k of `buttons`
// (when given) is 1 while button k is held: 0 the primary button (or a touch), 1 the secondary button, 2 the middle
// button. `wheelX` and `wheelY` (when given) count the steps that a wheel has turned, to the right and down, wrapping
// at their widths.
export type Pointer = { name: string; video: number; x: number | null; y: number | null; motionX: number | null; motionY: number | null; buttons: number | null; wheelX: number | null; wheelY: number | null };
// A clock of the time of day: the host holds the `in` port `input` at the local date and time, as the number of
// seconds from 1970-01-01 00:00:00 to it, counting every day as 86400 seconds, and changes it as the seconds pass.
export type Time = { name: string; input: number };

// What the machine offers the host. Nothing else crosses the host boundary.
export type HostInterface = {
  clock: Rational | null; // ticks per second
  inputs: number[]; // signal slots of the root's `in` ports
  outputs: number[]; // signal slots of the root's `out` ports
  video: Video[];
  audio: Audio[];
  media: Storage[]; // memories whose content the host supplies
  save: Storage[]; // memories that the host keeps from one session to the next
  keyboard: Keyboard[]; // inputs whose bits are keys that type characters
  places: Places[]; // inputs whose bits are keys at places on a keyboard
  pads: Pad[]; // inputs whose bits are directions and buttons that a person holds, and those that sticks set
  pointers: Pointer[]; // inputs that a pointer over a video sets
  time: Time[]; // inputs that hold the time of day
};

// An instance of a component: `path` names it as the paths of its registers, memories and signals begin ('' for the
// root), and `component` is the component it is an instance of.
export type Instance = { path: string; component: string };

export type Design = {
  root: string;
  instances: Instance[]; // every instance of the tree, each before the instances inside it, the root first
  regs: RegSlot[];
  mems: MemSlot[];
  signals: SignalSlot[];
  tables: Table[];
  fns: Routine[];
  procs: Routine[];
  comb: CombAssign[]; // in evaluation order
  ticks: TickBody[];
  host: HostInterface;
  places?: NamedPlace[]; // of a root with rules: the places that its rules name. They change nothing that the Design does
};

// A link: a mapping from the state of a lower Design to the state of a higher one, and how their ticks correspond.
// The k-th tick of the lower Design whose settled `atLower` signal is 1, and whose `whenLower` expression is 1 when
// it has one, corresponds to the k-th such tick of the higher Design (every higher tick when atHigher is null). At
// each pair of corresponding ticks, before either clocks, every mapped element of the higher state equals its value
// mapped from the lower state.
// `when`: a u1 expression over the lower state; when not null, the map holds (and is compared) only at the
// corresponding ticks at which it is 1.
export type LinkMap = (
  | { k: 'reg'; path: string; higher: number; value: Expr } // a higher register = an expression over the lower state
  // a higher memory = a lower memory from element `offset`, element by element: higher[i] = lower[offset + i]
  | { k: 'mem'; path: string; higher: number; lower: number; offset: number }
  // a higher memory, element by element: higher[i] = an expression over the lower state in which local 0 is i (a
  // value of as many bits as the highest index needs, at least 1), so that an element can be any function of the
  // lower state: a bit or a few bits of a lower element, or an element at a place that the lower state gives
  | { k: 'elem'; path: string; higher: number; value: Expr }
) & { when: Expr | null };

export type Link = {
  name: string;
  lower: Design;
  higher: Design;
  tables: Table[]; // the tables indexed by the map expressions
  atLower: number; // a u1 signal of the lower Design
  whenLower: Expr | null; // a u1 expression over the lower Design's state and signals
  atHigher: number | null; // a u1 signal of the higher Design
  whenHigher: Expr | null; // a u1 expression over the higher Design's state and signals
  maps: LinkMap[];
};
