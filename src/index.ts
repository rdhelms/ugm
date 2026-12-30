// The UGM core: one description language, its reference interpreter, and the host boundary.

export { parse, declarations, DescriptionError } from './syntax.ts';
export { elaborate, elaborateLink, parseRoot, formatRoot, type Source } from './elaborate.ts';
export { LinkChecker, type LinkRun, type LinkDivergence, type LinkDifference } from './link.ts';
export { Machine, interpreter } from './interpret.ts';
export type { Executor, Tier } from './executor.ts';
export { snapshot, restore, stateHash, stateDigest, encodeState, decodeState, diffStates, carryState, type Difference } from './state.ts';
export { Session, CHANGE_SECONDS, replay, recordingOf, descriptionOf, eventsOf, type Description, type Recording, type HostInfo, type InputEvent, type VideoFrame, type AudioSamples, type RunOutput, type SessionSnapshot } from './host.ts';
export { changesFrom, Parts, partOf, sha256Of, sha256In, withChanges, type Content, type Medium, type Records } from './content.ts';
export { Rewind, runAhead, writtenMemories } from './rewind.ts';
export { sha256, Sha256 } from './sha256.ts';
export type * from './ir.ts';
export { parseLenses, decode, encode, encodePart, noteName, noteOf, REST, sentenceOf, nameIn, fix, placedBy, generate, valueAt, withValueAt, targetKey, targetBytes, type Lens, type Lenses, type Layout, type Value, type Target, type Path } from './lens.ts';
export { parseMod, rulesIn, withRules, RULES_FILE, applyMod, applyUndo, editTarget, compose, diffMod, lensEdits, checkMod, fingerprint, readTarget, readContents, writeContents, parseTargetKey, MOD_FORMAT, BASE_RUN, type Mod, type Edit, type Contents, type Media, type Undo } from './mod.ts';
export { Search, placeValue, setFound, setPlace, expressionOf, encodeAs, valueOf, type Form, type Found, type Look } from './search.ts';
export { lastChange, sourcesOf, stopsOf, cellsOfFound, cellsOfPlace, cellName, textOf, type Cell, type Change, type Piece, type Stop, type Write } from './cause.ts';
export { reasonsOf, movesOf, conditionOf, edgesOf, type Edge, type Reason, type Why } from './reason.ts';
export { Turns, type Followed, type Given } from './turns.ts';
export { logicOf, applied, expressionsOf, placeOf, type Logic, type Rule } from './logic.ts';
export { textOfRule, type Name, type RuleText } from './ruletext.ts';
export { Pixels, type Bit, type Box, type Shown } from './pixels.ts';
export { Painting } from './paint.ts';
export { Origins, changesFor, type Dot } from './origins.ts';
export { Notes, type Field, type Note } from './notes.ts';
export { Ear, levels, pictureOf, type Heard } from './heard.ts';
export { findWords, findIn, textsIn, readText, codesFor, joinAlphabets, byteOf, isAscii, memoryBytes, type Alphabet, type Text, type WordPlace } from './words.ts';
