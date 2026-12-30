// A machine's setups: the ways a person sets the machine up to play, each saying how the content of its media
// storages is made from files the person supplies, from media that UGM's own code makes, and from third-party media
// that UGM serves. A setup is data, read by code: machines/<machine>/setups.json, which belongs to its machine's
// directory because every fact in it is true of that machine and the software it names. UGM supplies no supplied file:
// the person does, and the page keeps it in the browser (README, "Legal by construction"). The media that UGM makes are
// UGM's own work, under UGM's licence, so UGM serves them: the build runs the code that makes them, and the page gets
// their bytes with the setups. A served medium is someone else's work that its licence lets UGM pass on: the build
// fetches it, and every file that its licence's conditions need (the licence's text and, for a licence that asks for
// it, the complete source), from where its publishers publish them, checks each against its SHA-256, and puts them on
// UGM's site beside the page; nothing of it is in the repository. The build refuses a served medium whose licence
// UGM does not know, or whose conditions its files do not meet (servedProblems). The page (app.ts) and the checks
// make a setup's storages with the same function, makeStorages.
//
// setups.json:
//   machine   the directory's name
//   yields_to optional: the names of machines, each of which plays a file or a folder that its rules and this machine's
//             (`known_by`) take equally, in place of this machine; this one is offered beside it
//   files     the files a person supplies, by an id: `name` (the publisher's file name), `about` (what it is, and its
//             licence, in plain words), `from` (the publisher's page where a person gets it), `bytes` and `sha256`
//             (the file, exactly; a file that differs is refused)
//   upstream  the files that publishers publish, from which served media and their files are taken, by an id: `url`
//             (https, or http where the publisher offers no https: the SHA-256 finds a file changed on its way),
//             `bytes` and `sha256` (the file, exactly)
//   served    the third-party media that UGM serves, by an id: `name`, `about` (what it is, in plain words), `file` (the
//             medium, pinned), and `parts`: each component of the medium that has its own licence, each with `name`,
//             `licence` (an id of LICENCES), `notice` (its authors, its licence and its lack of warranty, in plain
//             words), `licence_files` (pinned files that hold the licence's text), `source` (pinned files that hold
//             its complete source, when its licence asks for it, and optionally when not), and, when the medium is a
//             FAT disk, `holds` (the paths of its files on the disk) and `boot_sector` (true for the one part whose
//             work the disk's boot sector is); every file of the disk is held by exactly one part. The parts of a medium
//             that is not a FAT disk, such as a game's program and its music, have neither. A pinned file: `path` (where the site serves it, from the
//             medium's own directory), `from` (an upstream id), `steps` (each making one file of the one before
//             it: {"zip": an entry's name}, {"iso": a path on an ISO 9660 image} or {"fat": a path on a FAT disk image,
//             with "/" between names}, the file it holds; {"gzip": true} or {"bzip2": true}, the file that gzip or bzip2 compressed into it;
//             {"range": [offset, length]}, the `length` bytes of the file from byte `offset`; {"c_array": a name}, the
//             bytes of the array of that name in a C source file (cArray); {"append": an upstream id}, the file
//             followed by the whole of that upstream file, or, with "steps" beside it, by what those make of it; {"option_rom":
//             N}, the file completed as a PC option ROM of N bytes (optionRom), a change to the work that the part's
//             notice states; {"tar": a path}, the file of that path in a tar archive; {"lzh": a name}, the file of that
//             name in an LHA archive; {"part": {"folder", "files"}}, a zip archive of only those files of a folder of a zip
//             archive, by their names from that folder, a name that ends in "/" standing for all files below it; {"pack": {"name",
//             "with"}}, a zip archive of the file, by that name, and of other files, `with` (a list of {"name", "from": an upstream id,
//             "steps"}); {"code": {"module", "export"}}, what a function of UGM's own code returns for the
//             file's bytes, named as a made medium's is, a change that the part's notice states; none for the upstream
//             file itself), `bytes` and `sha256` (the file, exactly)
//   made      the media that UGM's own code makes, by an id: `name`, `about` (what it is, in plain words), `module` (a
//             TypeScript file of this repository, by its path from the repository's root) and `export` (the name of
//             that module's export: a function that takes no arguments and returns the medium's bytes)
//   blank     optional: a disk with nothing on it that the machine reads and writes, for the person to add to a game's disks
//             (disks.ts): `about` (what it is, in plain words), `bytes` (its size), and `at` (a list of {"offset": where,
//             "hex": bytes in hexadecimal}: what the disk holds there; its other bytes are zeros)
//   offered   optional: games for the machine that their owners let anyone download from a page, a list of: `name` (one of the
//             games of the machine's about.json), `about` (what the game is, in plain words), `terms` (what its owners let a
//             person do with it, in a few plain words) and `from` (the page, https). UGM serves nothing of them: the library
//             shows the page (app.ts)
//   games     optional: the games for the machine that UGM serves, each by an id that the page's address names it by: `served`
//             (the served medium that is the game's file), `name` (optional: the game's name, when it is not the medium's),
//             `setup` (the name of the setup that plays it: the page gives the medium to each storage that the setup takes a
//             game's file for, or, for a setup that takes a folder, the files of the medium, a .zip, just as when a person
//             opens a copy of their own), `about` (what the game is and how it is played, in plain words),
//             `genres` and `players` (what it is like to play, genres.ts), `command`
//             (when the setup runs one: the one that starts the game), `values` (optional: values for the setup's
//             parameters, by name, in place of its first choices), `picture`: when in its run the picture is taken that
//             the library shows of it (shot.ts; pictures.ts takes it), and `controls` (optional: the keys and buttons that
//             the game is played with, which the page puts on a touch screen, layout.ts parseLayout; without it, those that
//             the machine usually has there). The setup needs no other file of the person's
//   setups    each: `name`, `about` (plain words), `roots` (the root components it sets up), `command` (when the
//             setup runs a command that the person gives: what to ask for; else absent), `root_by` (optional: how
//             the root is chosen from the file that its `given` storage holds, below), `parameters` (optional: a
//             choice the person makes for a parameter of whichever root it opens, by the parameter's name: {"label":
//             plain words, "choices": [[a choice's words, its value, a whole number], ...]}, the first choice the one
//             made until the person makes another; the page opens the root with the value chosen, as "name(TV = 1)",
//             in place of any value the root itself gives that parameter; optionally "lighter": the values, of the
//             choices, with which the machine is less work for the person's computer, each less than the one before it:
//             the page offers the next of them when the computer cannot run the machine at its speed), `told_in_words` (optional:
//             true when its games are read, such as a text adventure: the page then shows the words on the screen as text
//             from the start, telling.ts), and `storages`: for each
//             media storage it fills, by name, exactly one of
//               file    a file's id: its content; with `entry`, the content of that entry of the file, a zip archive
//               given   what the person gives, in plain words (such as "the cartridge's ROM file"): any file they
//                       choose, its content; the page keeps it in the browser by its SHA-256. A setup with `root_by`
//                       has one storage with `given` and without `same_for_every_game`, whose file its rules are about;
//                       any other setup, as many as it needs. With `into` ({"made": a made medium's id, "at": an
//                       offset, "length_at": an offset, "length_bytes": a count}), the content is the made medium's
//                       first `at` bytes (zeros where it has fewer) followed by the given file, with the file's length
//                       in bytes written over them at `length_at`, as a number of `length_bytes` bytes, least
//                       significant byte first.
//                       With `optional` (true), the setup starts without the file too, and leaves the storage empty.
//                       With `drive`, the name by which the machine's software calls the drive that reads the storage, such
//                       as "D:": the programs on a disc given are then among those that the page offers to start.
//                       With `same_for_every_game` (true), the file belongs to the machine and not to a game, such as a
//                       console's start-up program: the page puts the one that the person gave last with each game. With
//                       `known_by` too, the machine's page finds the storage for a file that the person opens there
//                       (ways.ts, sortFiles)
//                       With `known_by`, below, the page finds this setup for a file that the person opens
//               set     what the person gives, in plain words (such as "the game's ROMs (a .zip)"): of a game whose set is
//                       in the machine's sets.json (sets.ts), what the set's ROMs put in this storage. The page finds the
//                       set by the files that a person opens, and opens the set's root
//               made    a made medium's id: its bytes
//               served  a served medium's id: its bytes; with `into`, placed as a given file is
//               folder  the name by which the machine's software calls the storage, such as "B:": the largest blank disk
//                       that the storage holds (fat.ts blankDisk), holding the files of a folder the person opens: every file
//                       whose path is made of DOS names, in the order of their paths, and none of the others, which
//                       are listed as left out. Of a setup's storages with `folder`, the folder goes to the first, in
//                       the order of `storages`, whose disk holds it; the others are not made
//                       With `known_by`, the page finds this setup for a folder that the person opens
//             and optionally `with` (another storage of the setup: this one is made only when that one is, such as
//             the option ROM that drives a disk), `boot` (with `folder`: a served medium, a FAT12 or FAT16 volume's
//             boot sector that starts a system, whose code the disk's volume takes, fat.ts withBootSector, so that
//             the machine starts the system from this disk; the system's own files are written with `write_media`),
//             `write`: text files written onto the content's FAT file
//             system, by path; "{command}" in a text stands for the command the person gives ("" when none), and
//             "{folder}" for the `folder` of the storage that the folder goes to; and `write_media`: files written
//             onto it, by path, each a served or a made medium's id: that medium's bytes.
//   root_by   rules, tried in order: the first whose conditions the given file meets chooses its `root`: one of the
//             setup's roots, or one of them with values for some of its parameters, as "name(P = 1, Q = 0x10)".
//   known_by  rules: a file that meets the conditions of one of them may be a file for that storage, and a folder one of
//             whose files meets them may be a folder for it (waysToPlay, web/ways.ts).
//   Conditions, of both, each optional: `named` (a list of patterns, one of which is the file's name, without its
//             folders and whatever the case of its letters: "*" stands for any characters), `at` ({"offset": where,
//             "hex": a list of byte sequences in hexadecimal, all of one length}, or a list of such: the file has one
//             of the sequences at each of these places), `on_disc` ({"sector": n, "offset": where, "hex": as for `at`}, or a
//             list of such: the file is the image of a compact disc (cue.ts), and the 2,048 bytes of data of sector n of its
//             first track of data have one of the sequences at the offset), `disc_holds` (a path, as "/IPL.TXT": that track holds a file there, in ISO 9660), `zip_holds` (a
//             pattern, as for `named`, or conditions as these: the file is a .zip archive that holds a file of such a name, or one that
//             meets them; the page then takes the archive itself as the game's file, and not the files that it holds), `bytes` (a list of sizes, one of which is the file's), `at_most`
//             (a count: the file has at most that many bytes), `holds` ({"hex": a byte sequence in hexadecimal,
//             "at_least": a count}: the file holds the sequence at least that many times, and, with the optional
//             "range": [offset, length], those `length` bytes of the file do; or a list of such), `accesses` ({"opcodes": [opcodes that an
//             address follows, low byte first], "from": an address, "to": an address, "mask": a mask, "at_least": a
//             count}: the file holds at least that many of those opcodes followed by an address whose bits under `mask`
//             lie from `from` to `to`), and `uniform`
//             ({"every": n, "first": k}: in each n-byte block of the file, the first k bytes are all one value).

import { firstData } from './cue.ts';
import { allFiles, blankDisk, isDosName, readFile, withBootSector, writeFiles } from './fat.ts';
import { isLarge, sameBytes, startOf, whole, type FileBytes } from './files.ts';
import { isoPlace } from './iso9660.ts';
import { type Sets } from './sets.ts';
import { unzipFile, zipNames } from './zip.ts';
import { sha256 } from '../src/sha256.ts';
import { formatRoot, parseRoot } from '../src/elaborate.ts';
import { parsePlayed, type Played } from './genres.ts';
import { parseLayout, type NamedLayout } from './layout.ts';
import { parseShot, type Shot } from './shot.ts';

export type SetupFile = { name: string; about: string; from: string; bytes: number; sha256: string };
export type MadeFile = { name: string; about: string; module: string; export: string; bytes: Uint8Array | (() => Promise<Uint8Array>) }; // a function: what loads them, on the page (app.ts, setupsOf)
export type Upstream = { url: string; bytes: number; sha256: string };
export type Step = { zip: string } | { gzip: true } | { bzip2: true } | { iso: string } | { fat: string } | { range: [number, number] } | { c_array: string } | { append: string; steps?: Step[] } | { option_rom: number }
  | { tar: string } | { lzh: string } | { part: { folder: string; files: string[] } } | { pack: { name: string; with: { name: string; from: string; steps: Step[] }[] } } | { code: { module: string; export: string } };
export type Pinned = { path: string; from: string; steps: Step[]; bytes: number; sha256: string };
export type Part = { name: string; licence: string; notice: string; licenceFiles: Pinned[]; source: Pinned[]; holds: string[] | null; bootSector: boolean };
// dir: the medium's directory on the site, from the page's own (its files are at `${dir}/${path}`); module: the module
// that holds its bytes, for the page (servedModule).
export type Served = { name: string; about: string; file: Pinned; parts: Part[]; dir: string; module: string };
export type Into = { made: string; at: number; lengthAt: number; lengthBytes: number };
// given: what the person gives; ofSet: as the ROMs of a set
export type StorageSource = { file: string | null; made: string | null; served: string | null; given: string | null; ofSet: boolean; into: Into | null; optional: boolean; sameForEveryGame: boolean; drive: string | null; knownBy: Conditions[]; entry: string | null; folder: string | null; with: string | null; boot: string | null; write: Record<string, string>; writeMedia: Record<string, string> };
export type Conditions = { named: string[] | null; at: { offset: number; hex: string[] }[]; onDisc: { sector: number; offset: number; hex: string[] }[]; discHolds: string | null; zipHolds: string | Conditions | null; bytes: number[] | null; atMost: number | null; holds: { hex: string; atLeast: number; range: [number, number] | null }[]; accesses: { opcodes: number[]; from: number; to: number; mask: number; atLeast: number } | null; uniform: { every: number; first: number } | null };
export type RootRule = { root: string } & Conditions;
export type Offered = { name: string; about: string; terms: string; from: string };
export type ServedGame = Played & { id: string; served: string; name: string; setup: string; about: string; command: string; values: Record<string, number>; picture: Shot; controls: NamedLayout | null };
export type Setup = { name: string; about: string; roots: string[]; command: string | null; storages: Record<string, StorageSource>; rootBy: RootRule[]; parameters: Record<string, Parameter>; toldInWords: boolean };
export type Parameter = { label: string; choices: [string, number][]; lighter: number[] };
export type Blank = { about: string; bytes: number; at: { offset: number; hex: string }[] };
export type Setups = { machine: string; yieldsTo: string[]; files: Record<string, SetupFile>; upstream: Record<string, Upstream>; served: Record<string, Served>; made: Record<string, MadeFile>; blank: Blank | null; offered: Offered[]; games: ServedGame[]; setups: Setup[]; sets: Sets | null };

// The licences under which UGM serves third-party media, by their SPDX ids, or by a name of UGM's own where SPDX has
// none: each with its name in plain words, phrases that its text holds (whitespace aside), the text's character encoding
// when it is not Latin-1, and whether it asks that whoever passes the work on also give its complete
// source. For the GNU GPL and LGPL, UGM gives the source from the same place as the work: LGPL 2.1 section 4 ("If
// distribution of object code is made by offering access to copy from a designated place, then offering equivalent
// access to copy the source code from the same place satisfies the requirement to distribute the source code"), GPL
// 2.0 section 3 ("If distribution of executable or object code is made by offering access to copy from a designated
// place, then offering equivalent access to copy the source code from the same place counts as distribution of the
// source code"), and GPL 3.0 section 6(d) ("Convey the object code by offering access from a designated place ...,
// and offer equivalent access to the Corresponding Source in the same way through the same place").
export const LICENCES: Record<string, { name: string; phrases: string[]; source: boolean; encoding?: string }> = {
  'GPL-1.0-or-later': { name: 'the GNU General Public License, version 1 or any later version', phrases: ['GNU GENERAL PUBLIC LICENSE', 'Version 1, February 1989'], source: true },
  'GPL-2.0-only': { name: 'the GNU General Public License, version 2', phrases: ['GNU GENERAL PUBLIC LICENSE', 'Version 2, June 1991'], source: true },
  'GPL-2.0-or-later': { name: 'the GNU General Public License, version 2 or any later version', phrases: ['GNU GENERAL PUBLIC LICENSE', 'Version 2, June 1991'], source: true },
  'GPL-3.0-or-later': { name: 'the GNU General Public License, version 3 or any later version', phrases: ['GNU GENERAL PUBLIC LICENSE', 'Version 3, 29 June 2007'], source: true },
  'LGPL-2.1-or-later': { name: 'the GNU Lesser General Public License, version 2.1 or any later version', phrases: ['GNU LESSER GENERAL PUBLIC LICENSE', 'Version 2.1, February 1999'], source: true },
  'Apache-2.0': { name: 'the Apache License, version 2.0', phrases: ['Apache License', 'Version 2.0, January 2004', 'Grant of Copyright License'], source: false },
  // Section 3.2 lets a program that has been compiled be passed on when its source is available too, and those who get the program are told where.
  'MPL-2.0': { name: 'the Mozilla Public License, version 2.0', phrases: ['Mozilla Public License Version 2.0', 'such Covered Software must also be made available in Source Code Form'], source: true },
  'Artistic-1.0': { name: 'the Artistic License (version 1.0)', phrases: ['The Artistic License', 'distribute a Standard Version of the executables and library files, together with instructions'], source: false },
  'BSD-3-Clause': { name: 'the BSD 3-Clause License', phrases: ['Redistribution and use in source and binary forms', 'Neither the name of'], source: false },
  'BSD-2-Clause': { name: 'the BSD 2-Clause License', phrases: ['Redistribution and use in source and binary forms', 'Redistributions in binary form must reproduce the above copyright notice'], source: false },
  'MIT': { name: 'the MIT License', phrases: ['Permission is hereby granted, free of charge', 'The above copyright notice and this permission notice shall be included'], source: false },
  'ISC': { name: 'the ISC License', phrases: ['Permission to use, copy, modify, and/or distribute this software for any', 'copyright notice and this permission notice appear in all copies'], source: false },
  'FSFAP': { name: 'the FSF All Permissive License', phrases: ['Copying and distribution of this file, with or without modification,', 'are permitted in any medium without royalty provided the copyright', 'notice and this notice are preserved', 'without any warranty'], source: false },
  'Unlicense': { name: 'the Unlicense, which gives the work to the public domain', phrases: ['This is free and unencumbered software released into the public domain', 'compile, sell, or distribute this software, either in source code form or as a compiled binary'], source: false },
  'CC0-1.0': { name: 'the CC0 1.0 Universal dedication to the public domain', phrases: ['CC0 1.0 Universal', 'No trademark or patent rights held by Affirmer are waived'], source: false },
  'CC-BY-4.0': { name: 'the Creative Commons Attribution 4.0 International License', phrases: ['Attribution 4.0 International', 'retain the following if it is supplied by the Licensor with the Licensed Material'], source: false },
  'CC-BY-SA-4.0': { name: 'the Creative Commons Attribution-ShareAlike 4.0 International License', phrases: ['Attribution-ShareAlike 4.0 International', 'retain the following if it is supplied by the Licensor with the Licensed Material'], source: false },
  'CC-BY-SA-3.0': { name: 'the Creative Commons Attribution-ShareAlike 3.0 Unported License', phrases: ['Creative Commons Attribution-ShareAlike 3.0 Unported', 'You must keep intact all notices that refer to this License'], source: false },
  'FTL': { name: 'the FreeType License', phrases: ['The FreeType Project LICENSE', 'Redistribution in binary form must provide a disclaimer that states that the software is based in part of the work of the FreeType Team'], source: false },
  'Bitstream-Vera': { name: 'the licence of the Bitstream Vera fonts', phrases: ['obtaining a copy of the fonts accompanying this license', 'only if the fonts are renamed to names not containing either the words "Bitstream" or the word "Vera"', 'may be sold as part of a larger software package'], source: false },
  'OFL-1.1': { name: 'the SIL Open Font License, version 1.1', phrases: ['Version 1.1 - 26 February 2007', 'The goals of the Open Font License (OFL) are to stimulate worldwide', 'must be distributed entirely under this license'], source: false },
  // What Amstrad allows of the ROMs of its computers and of Sinclair's, in the words of Cliff Lawson of Amstrad.
  'Amstrad-ROMs': { name: 'Amstrad\'s permission for the ROMs of its computers', phrases: ['Amstrad are happy for emulator writers to include images of our copyrighted', 'as long as the (c)opyright messages are not altered'], source: false },
  'Public-Domain': { name: 'its authors’ statement that it is in the public domain', phrases: ['Public Domain'], source: false },
  'Sharp-X-Series': { name: 'the terms of the Sharp Products Users Forum: free of charge, for Sharp X computers and their emulators only', phrases: ['リーズ上及びそのエミュレータ上でのみ使用できます', '営利を目的 とするいかなる行為も禁止します', '本文書の添付を必ず行って下さい'], source: false, encoding: 'shift_jis' },
  'PSF-2.0': { name: 'the Python Software Foundation License, version 2', phrases: ['PYTHON SOFTWARE FOUNDATION LICENSE VERSION 2', 'a brief summary of the changes made to Python'], source: false },
  'Unicode-3.0': { name: 'the Unicode License, version 3', phrases: ['UNICODE LICENSE V3', 'this copyright and permission notice appear with all copies of the Data Files or Software'], source: false },
  'W3C-20150513': { name: 'the W3C Software and Document Notice and License of 13 May 2015', phrases: ['Permission to copy, modify, and distribute this work, with or without modification,', 'The full text of this NOTICE in a location viewable to users'], source: false },
  'LicenseRef-public-domain': { name: 'a statement that the work is in the public domain', phrases: ['are in the public domain'], source: false },
  'W3C-19980720': { name: 'the W3C Software Notice and License of 20 July 1998', phrases: ['Permission to use, copy, modify, and distribute this software and its documentation, with or without modification,', 'The full text of this NOTICE in a location viewable to users of the redistributed or derivative work'], source: false },
  'WTFPL': { name: 'the Do What The Fuck You Want To Public License, version 2', phrases: ['DO WHAT THE FUCK YOU WANT TO PUBLIC LICENSE', 'Version 2, December 2004', 'Everyone is permitted to copy and distribute verbatim or modified'], source: false },
  'Zlib': { name: 'the zlib License', phrases: ['Permission is granted to anyone to use this software for any purpose', 'Altered source versions must be plainly marked as such'], source: false },
};
// A licence's text as its phrases are looked for in it, wherever its lines break.
export const flat = (t: string): string => t.replace(/\s+/g, ' ');

// The bytes of the array `name` in a C source file, whose elements are written as whole numbers, each a decimal number or
// a hexadecimal one after 0x. Throws when the file defines no such array or an element is not such a number up to 255.
export function cArray(source: Uint8Array, name: string): Uint8Array {
  const text = new TextDecoder('latin1').decode(source).replace(/\/\*[^]*?\*\/|\/\/.*/g, ' ');
  const body = [...text.matchAll(/\b(\w+)\s*\[[^\]]*\]\s*=\s*\{([^}]*)\}/g)].find((m) => m[1] === name)?.[2];
  if (body === undefined) throw new Error(`the file defines no array ${name}`);
  return Uint8Array.from(body.split(',').map((e) => e.trim()).filter((e, i, all) => e !== '' || i < all.length - 1), (e) => {
    const n = /^(0x[0-9a-f]+|0|[1-9][0-9]*)$/i.test(e) ? Number(e) : NaN;
    if (!(n <= 255)) throw new Error(`${name} has an element "${e}", which is not a byte`);
    return n;
  });
}

// A file completed as a PC option ROM of `size` bytes, as a PC's BIOS checks one before it runs it (GLaBIOS 0.4.2:
// BIOS_ROM_SCAN and ROM_CHECKSUM in GLABIOS.ASM): the file, which starts with 55h AAh and its size in 512-byte
// blocks, padded with zeros to `size` bytes, its last byte set so that the `size` bytes sum to 0 modulo 256. Throws
// when the file is not the start of such a ROM or leaves no byte for its checksum.
export function optionRom(file: Uint8Array, size: number): Uint8Array {
  if (file[0] !== 0x55 || file[1] !== 0xAA || file[2] * 512 !== size) throw new Error(`the file is not the start of an option ROM of ${size} bytes`);
  if (file.length > size - 1) throw new Error(`the file has ${file.length} bytes, which leave no byte of ${size} for the checksum`);
  const out = new Uint8Array(size);
  out.set(file);
  out[size - 1] = (256 - (file.reduce((a, b) => a + b, 0) & 255)) & 255;
  return out;
}

// Every pinned file of a served medium: the medium, then each part's licence files and source.
export const pinnedFiles = (s: Served): Pinned[] => [s.file, ...s.parts.flatMap((p) => [...p.licenceFiles, ...p.source])];

// The most bytes that the site's host, Cloudflare Pages, takes in one file: 25 MiB. A pinned file is served as it is when it and the
// module below are within that, and compressed by gzip when they are not, at its path with ".gz" after it.
export const MAX_FILE = 25 * 2 ** 20;
export const compressedOnSite = (p: Pick<Pinned, 'bytes'>): boolean => p.bytes > MAX_FILE * 3 / 4 - 1024;
export const sitePath = (p: Pinned): string => (compressedOnSite(p) ? `${p.path}.gz` : p.path);

// The text of the module that holds a served medium's bytes as the site has them (sitePath), which the page imports: the site's
// policy lets the page load scripts from the site and nothing else (test/legal.test.ts).
export function servedModule(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `export const base64 = ${JSON.stringify(btoa(binary))};\n`;
}

// What keeps UGM from serving a served medium: each pinned file that is missing or not the one pinned, a licence that
// LICENCES does not hold, a licence whose text no licence file holds, a licence that asks for the source with no
// source given, and, on a FAT disk, a file that no part holds or that two parts hold. read(p): the bytes of a pinned
// file, or null when there are none. Empty when there is nothing.
export function servedProblems(id: string, s: Served, read: (p: Pinned) => Uint8Array | null): string[] {
  const out: string[] = [];
  const bytes = new Map<Pinned, Uint8Array>();
  for (const p of pinnedFiles(s)) {
    const b = read(p);
    if (!b) out.push(`served ${id}: ${p.path} is missing`);
    else if (b.length !== p.bytes || sha256(b) !== p.sha256) out.push(`served ${id}: ${p.path} is not the file pinned (${p.bytes} bytes, SHA-256 ${p.sha256})`);
    else bytes.set(p, b);
  }
  for (const part of s.parts) {
    const licence = LICENCES[part.licence];
    if (!licence) { out.push(`served ${id}: ${part.name}: UGM knows no licence "${part.licence}"`); continue; }
    const texts = part.licenceFiles.map((p) => bytes.get(p)).filter((b) => b !== undefined).map((b) => flat(new TextDecoder(licence.encoding ?? 'latin1').decode(b)));
    if (!texts.some((t) => licence.phrases.every((ph) => t.includes(flat(ph))))) out.push(`served ${id}: ${part.name}: no licence file holds the text of ${licence.name}`);
    if (licence.source && part.source.length === 0) out.push(`served ${id}: ${part.name}: ${licence.name} asks for its source, and none is given`);
  }
  const medium = bytes.get(s.file);
  if (medium && s.parts.some((p) => p.holds !== null)) {
    const holders = new Map<string, string[]>();
    for (const part of s.parts) for (const path of part.holds ?? []) holders.set(path.toUpperCase(), [...(holders.get(path.toUpperCase()) ?? []), part.name]);
    let files: string[] = [];
    try { files = allFiles(medium).map((f) => f.path.toUpperCase()); } catch { out.push(`served ${id}: its parts hold files, and it is not a FAT disk`); }
    for (const f of files) if ((holders.get(f) ?? []).length !== 1) out.push(`served ${id}: ${f} is held by ${(holders.get(f) ?? []).length} parts, not 1`);
    for (const f of holders.keys()) if (!files.includes(f)) out.push(`served ${id}: a part holds ${f}, which the disk does not`);
    if (s.parts.filter((p) => p.bootSector).length !== 1) out.push(`served ${id}: not exactly one part holds the boot sector`);
  }
  return out;
}
export type FolderFile = { path: string; bytes: Uint8Array }; // path: from the folder, with "/" between names

// make(module, name): the bytes that the export `name` of `module` (a path from the repository's root) returns.
// sets: what the machine's sets.json holds, when it has one.
export function parseSetups(data: unknown, file: string, make: (module: string, name: string) => Uint8Array, sets: Sets | null = null): Setups {
  const fail = (why: string): never => { throw new Error(`${file}: ${why}`); };
  const obj = (v: unknown, what: string, keys: string[]): Record<string, unknown> => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return fail(`${what} is not an object`);
    for (const k of Object.keys(v)) if (!keys.includes(k)) fail(`${what} has an unknown field "${k}"`);
    return v as Record<string, unknown>;
  };
  const text = (v: unknown, what: string): string => (typeof v === 'string' && v.trim() !== '' ? v : fail(`${what} is not a non-empty string`));
  const o = obj(data, 'setups.json', ['machine', 'yields_to', 'files', 'upstream', 'served', 'made', 'blank', 'offered', 'games', 'setups']);
  const machine = text(o.machine, 'machine');
  const yieldsTo = (Array.isArray(o.yields_to ?? []) ? (o.yields_to ?? []) as unknown[] : fail('yields_to is not a list')).map((m) => text(m, 'yields_to: a machine'));
  const hash = (v: unknown, what: string): string => (typeof v === 'string' && /^[0-9a-f]{64}$/.test(v) ? v : fail(`${what}: sha256 is not 64 lowercase hexadecimal digits`));
  const size = (v: unknown, what: string): number => (Number.isSafeInteger(v) && (v as number) > 0 ? v as number : fail(`${what}: bytes is not a positive whole number`));
  const files: Record<string, SetupFile> = {};
  for (const [id, f] of Object.entries(obj(o.files ?? {}, 'files', Object.keys(o.files ?? {})))) {
    const x = obj(f, `file ${id}`, ['name', 'about', 'from', 'bytes', 'sha256']);
    if (!Number.isSafeInteger(x.bytes) || (x.bytes as number) <= 0) fail(`file ${id}: bytes is not a positive whole number`);
    if (typeof x.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(x.sha256)) fail(`file ${id}: sha256 is not 64 lowercase hexadecimal digits`);
    if (!/^https:\/\//.test(text(x.from, `file ${id}: from`))) fail(`file ${id}: from is not an https address`);
    files[id] = { name: text(x.name, `file ${id}: name`), about: text(x.about, `file ${id}: about`), from: x.from as string, bytes: x.bytes as number, sha256: x.sha256 as string };
  }
  // UGM's own code: a TypeScript file of the repository, and not in node_modules, which holds the code of others.
  const ownModule = (v: unknown, what: string): string => {
    const module = text(v, what);
    if (!/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_.-]+)*\.ts$/.test(module) || module.split('/').some((p) => p === '..' || p === 'node_modules')) fail(`${what} is not a path of a TypeScript file of this repository`);
    return module;
  };
  const offered = (Array.isArray(o.offered ?? []) ? (o.offered ?? []) as unknown[] : fail('offered is not a list')).map((g, i): Offered => {
    const x = obj(g, `offered ${i}`, ['name', 'about', 'terms', 'from']);
    const [name, about, terms, from] = ['name', 'about', 'terms', 'from'].map((k) => text(x[k], `offered ${i}: ${k}`));
    if (!/^https:\/\//.test(from)) fail(`offered ${i}: from is not an https address`);
    return { name, about, terms, from };
  });
  const upstream: Record<string, Upstream> = {};
  for (const [id, u] of Object.entries(obj(o.upstream ?? {}, 'upstream', Object.keys(o.upstream ?? {})))) {
    const x = obj(u, `upstream ${id}`, ['url', 'bytes', 'sha256']);
    if (!/^https?:\/\/[^\s]+$/.test(text(x.url, `upstream ${id}: url`))) fail(`upstream ${id}: url is not an https or http address`);
    upstream[id] = { url: x.url as string, bytes: size(x.bytes, `upstream ${id}`), sha256: hash(x.sha256, `upstream ${id}`) };
  }
  const served: Record<string, Served> = {};
  for (const [id, m] of Object.entries(obj(o.served ?? {}, 'served', Object.keys(o.served ?? {})))) {
    if (id in files) fail(`served ${id}: a file has the same id`);
    if (!/^[a-z0-9_]+$/.test(id)) fail(`served ${id}: the id is not lowercase letters, digits and _`);
    const x = obj(m, `served ${id}`, ['name', 'about', 'file', 'parts']);
    const paths = new Map<string, string>(); // path -> the pinned file's from, steps and sha256
    const pinned = (v: unknown, what: string): Pinned => {
      const y = obj(v, what, ['path', 'from', 'steps', 'bytes', 'sha256']);
      const path = text(y.path, `${what}: path`);
      if (!/^[A-Za-z0-9_-][A-Za-z0-9_.-]*(\/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*$/.test(path)) fail(`${what}: path is not names of letters, digits, _, - and . with / between them`);
      if (!(text(y.from, `${what}: from`) in upstream)) fail(`${what}: no upstream "${y.from}"`);
      const stepsOf = (list: unknown, what: string): Step[] => (Array.isArray(list ?? []) ? (list ?? []) as unknown[] : fail(`${what}: steps is not a list`)).map((st, i): Step => {
        const KINDS = ['zip', 'gzip', 'bzip2', 'iso', 'fat', 'range', 'c_array', 'append', 'option_rom', 'tar', 'lzh', 'part', 'pack', 'code'];
        const z = obj(st, `${what}: step ${i}`, [...KINDS, 'steps']);
        if (KINDS.filter((k) => z[k] !== undefined).length !== 1) fail(`${what}: step ${i} has not exactly one of ${KINDS.slice(0, -1).join(', ')} and ${KINDS.at(-1)}`);
        if (z.steps !== undefined && z.append === undefined) fail(`${what}: step ${i}: only append has steps`);
        if (z.range !== undefined) {
          const r = z.range;
          if (!Array.isArray(r) || r.length !== 2 || !Number.isSafeInteger(r[0]) || r[0] < 0 || !Number.isSafeInteger(r[1]) || r[1] <= 0) fail(`${what}: step ${i}: range is not [offset, length], whole numbers, the length positive`);
          return { range: [(r as number[])[0], (r as number[])[1]] };
        }
        if (z.gzip !== undefined) return z.gzip === true ? { gzip: true } : fail(`${what}: step ${i}: gzip is not true`);
        if (z.bzip2 !== undefined) return z.bzip2 === true ? { bzip2: true } : fail(`${what}: step ${i}: bzip2 is not true`);
        if (z.fat !== undefined) {
          const f = text(z.fat, `${what}: step ${i}: fat`);
          if (!f.split('/').every(isDosName)) fail(`${what}: step ${i}: fat is not a path of DOS names`);
          return { fat: f };
        }
        if (z.c_array !== undefined) return { c_array: text(z.c_array, `${what}: step ${i}: c_array`) };
        if (z.append !== undefined) {
          if (!(text(z.append, `${what}: step ${i}: append`) in upstream)) fail(`${what}: step ${i}: no upstream "${z.append}"`);
          return { append: z.append as string, ...(z.steps === undefined ? {} : { steps: stepsOf(z.steps, `${what}: step ${i}: append`) }) };
        }
        if (z.option_rom !== undefined) {
          const n = z.option_rom;
          if (!Number.isSafeInteger(n) || (n as number) < 512 || (n as number) > 65536 || (n as number) % 512 !== 0) fail(`${what}: step ${i}: option_rom is not a whole number of 512-byte blocks, up to 64 KiB`);
          return { option_rom: n as number };
        }
        if (z.tar !== undefined) return { tar: text(z.tar, `${what}: step ${i}: tar`) };
        if (z.lzh !== undefined) return { lzh: text(z.lzh, `${what}: step ${i}: lzh`) };
        if (z.part !== undefined) {
          const c = obj(z.part, `${what}: step ${i}: part`, ['folder', 'files']);
          if (!Array.isArray(c.files) || c.files.length === 0) fail(`${what}: step ${i}: part: files is not a list of names`);
          return { part: { folder: text(c.folder, `${what}: step ${i}: part: folder`), files: (c.files as unknown[]).map((f) => text(f, `${what}: step ${i}: part: a file`)) } };
        }
        if (z.pack !== undefined) {
          const at = `${what}: step ${i}: pack`;
          const c = obj(z.pack, at, ['name', 'with']);
          if (!Array.isArray(c.with) || c.with.length === 0) fail(`${at}: with is not a list of files`);
          const others = (c.with as unknown[]).map((v, k) => {
            const f = obj(v, `${at}: with ${k}`, ['name', 'from', 'steps']);
            if (!(text(f.from, `${at}: with ${k}: from`) in upstream)) fail(`${at}: with ${k}: no upstream "${f.from}"`);
            return { name: text(f.name, `${at}: with ${k}: name`), from: f.from as string, steps: stepsOf(f.steps, `${at}: with ${k}`) };
          });
          const name = text(c.name, `${at}: name`);
          if (new Set([name, ...others.map((f) => f.name)]).size !== others.length + 1) fail(`${at}: two files have one name`);
          return { pack: { name, with: others } };
        }
        if (z.code !== undefined) {
          const c = obj(z.code, `${what}: step ${i}: code`, ['module', 'export']);
          return { code: { module: ownModule(c.module, `${what}: step ${i}: code: module`), export: text(c.export, `${what}: step ${i}: code: export`) } };
        }
        return z.zip !== undefined ? { zip: text(z.zip, `${what}: step ${i}: zip`) } : { iso: text(z.iso, `${what}: step ${i}: iso`) };
      });
      const steps = stepsOf(y.steps, what);
      const out = { path, from: y.from as string, steps, bytes: size(y.bytes, what), sha256: hash(y.sha256, what) };
      // Parts may share a file, such as a licence's text, under one path; two different files may not.
      const same = JSON.stringify([out.from, out.steps, out.sha256]);
      if ((paths.get(path) ?? same) !== same) fail(`${what}: another file of served ${id} has the path ${path}`);
      paths.set(path, same);
      return out;
    };
    const list = (v: unknown, what: string): Pinned[] => (Array.isArray(v) ? v.map((p, i) => pinned(p, `${what} ${i}`)) : fail(`${what} is not a list`));
    const file = pinned(x.file, `served ${id}: file`);
    const parts = (Array.isArray(x.parts) && x.parts.length > 0 ? x.parts : fail(`served ${id}: parts is not a non-empty list`)).map((p: unknown, i: number): Part => {
      const at = `served ${id}: part ${i}`;
      const y = obj(p, at, ['name', 'licence', 'notice', 'licence_files', 'source', 'holds', 'boot_sector']);
      const holds = y.holds === undefined ? null : Array.isArray(y.holds) ? y.holds.map((h) => text(h, `${at}: holds`)) : fail(`${at}: holds is not a list`);
      if (y.boot_sector !== undefined && y.boot_sector !== true) fail(`${at}: boot_sector is not true`);
      return { name: text(y.name, `${at}: name`), licence: text(y.licence, `${at}: licence`), notice: text(y.notice, `${at}: notice`),
        licenceFiles: list(y.licence_files, `${at}: licence file`), source: list(y.source ?? [], `${at}: source`), holds, bootSector: y.boot_sector === true };
    });
    if (parts.some((p) => p.holds === null) && parts.some((p) => p.holds !== null)) fail(`served ${id}: one part holds files, and another none`);
    if (parts.some((p) => p.bootSector && p.holds === null)) fail(`served ${id}: a part holds the boot sector and no files`);
    served[id] = { name: text(x.name, `served ${id}: name`), about: text(x.about, `served ${id}: about`), file, parts, dir: `served/${machine}/${id}`, module: `served/${machine}/${id}.js` };
  }
  const made: Record<string, MadeFile> = {};
  for (const [id, m] of Object.entries(obj(o.made ?? {}, 'made', Object.keys(o.made ?? {})))) {
    if (id in files || id in served) fail(`made ${id}: a file or a served medium has the same id`);
    const x = obj(m, `made ${id}`, ['name', 'about', 'module', 'export']);
    const module = ownModule(x.module, `made ${id}: module`);
    const name = text(x.export, `made ${id}: export`);
    const bytes = make(module, name);
    if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail(`made ${id}: ${module}'s ${name}() returns no bytes`);
    made[id] = { name: text(x.name, `made ${id}: name`), about: text(x.about, `made ${id}: about`), module, export: name, bytes };
  }
  const count = (v: unknown, what: string): number => (Number.isSafeInteger(v) && (v as number) >= 0 ? v as number : fail(`${what} is not a whole number`));
  const CONDITIONS = ['named', 'at', 'on_disc', 'disc_holds', 'zip_holds', 'bytes', 'at_most', 'holds', 'accesses', 'uniform'];
  // The conditions among the fields of a rule.
  const conditions = (y: Record<string, unknown>, at: string): Conditions => {
    const listOf = <T>(v: unknown, what: string, each: (x: unknown) => T): T[] => (Array.isArray(v) && v.length > 0 ? v.map(each) : fail(`${what} is not a non-empty list`));
    const hexOf = (v: unknown, what: string): string => (/^([0-9a-f]{2})+$/.test(text(v, what)) ? v as string : fail(`${what} is not bytes in lowercase hexadecimal`));
    const named = y.named === undefined ? null : listOf(y.named, `${at}: named`, (n) => (/^[^/\\]+$/.test(text(n, `${at}: named`)) ? n as string : fail(`${at}: named: a pattern holds a folder`)));
    // The places that `field` lists: each an offset with byte sequences of one length, and the fields named in `more`.
    const placesOf = <K extends string>(field: string, more: K[]): ({ offset: number; hex: string[] } & Record<K, number>)[] => {
      const [v, what] = [y[field], `${at}: ${field}`];
      return v === undefined ? [] : listOf(Array.isArray(v) ? v : [v], what, (p) => {
        const z = obj(p, what, ['offset', 'hex', ...more]);
        const hex = listOf(z.hex, `${what}: hex`, (h) => hexOf(h, `${what}: hex`));
        if (new Set(hex.map((h) => h.length)).size !== 1) fail(`${what}: the byte sequences are not all of one length`);
        return { offset: count(z.offset, `${what}: offset`), hex, ...Object.fromEntries(more.map((k) => [k, count(z[k], `${what}: ${k}`)])) as Record<K, number> };
      });
    };
    const discHolds = y.disc_holds === undefined ? null : /^(\/[^/]+)+$/.test(text(y.disc_holds, `${at}: disc_holds`)) ? y.disc_holds as string : fail(`${at}: disc_holds is not a path from /`);
    const bytes = y.bytes === undefined ? null : listOf(y.bytes, `${at}: bytes`, (b) => count(b, `${at}: bytes`));
    const atMost = y.at_most === undefined ? null : count(y.at_most, `${at}: at_most`);
    const holds = y.holds === undefined ? [] : listOf(Array.isArray(y.holds) ? y.holds : [y.holds], `${at}: holds`, (v) => {
      const h = obj(v, `${at}: holds`, ['hex', 'at_least', 'range']);
      const range = h.range === undefined ? null : listOf(h.range, `${at}: holds: range`, (n) => count(n, `${at}: holds: range`));
      if (range && range.length !== 2) fail(`${at}: holds: range is not an offset and a length`);
      return { hex: hexOf(h.hex, `${at}: holds: hex`), atLeast: count(h.at_least, `${at}: holds: at_least`), range: range as [number, number] | null };
    });
    let accesses: Conditions['accesses'] = null;
    if (y.accesses !== undefined) {
      const a = obj(y.accesses, `${at}: accesses`, ['opcodes', 'from', 'to', 'mask', 'at_least']);
      const opcodes = Array.isArray(a.opcodes) ? a.opcodes.map((c) => count(c, `${at}: accesses: opcodes`)) : fail(`${at}: accesses: opcodes is not a list`);
      accesses = { opcodes, from: count(a.from, `${at}: accesses: from`), to: count(a.to, `${at}: accesses: to`), mask: count(a.mask, `${at}: accesses: mask`), atLeast: count(a.at_least, `${at}: accesses: at_least`) };
    }
    let uniform: Conditions['uniform'] = null;
    if (y.uniform !== undefined) {
      const u = obj(y.uniform, `${at}: uniform`, ['every', 'first']);
      uniform = { every: count(u.every, `${at}: uniform: every`), first: count(u.first, `${at}: uniform: first`) };
      if (uniform.every === 0 || uniform.first > uniform.every) fail(`${at}: uniform's first is not within a block of every bytes`);
    }
    const zipHolds = y.zip_holds === undefined ? null : typeof y.zip_holds === 'string' ? text(y.zip_holds, `${at}: zip_holds`) : conditions(obj(y.zip_holds, `${at}: zip_holds`, CONDITIONS), `${at}: zip_holds`);
    return { named, at: placesOf('at', []), onDisc: placesOf('on_disc', ['sector']), discHolds, zipHolds, bytes, atMost, holds, accesses, uniform };
  };
  let blank: Blank | null = null;
  if (o.blank !== undefined) {
    const x = obj(o.blank, 'blank', ['about', 'bytes', 'at']);
    const bytes = size(x.bytes, 'blank');
    const at = (Array.isArray(x.at) ? x.at : fail('blank: at is not a list')).map((p: unknown) => {
      const y = obj(p, 'blank: at', ['offset', 'hex']);
      const hex = text(y.hex, 'blank: at: hex');
      if (!/^([0-9a-f]{2})+$/.test(hex)) fail('blank: at: hex is not bytes in lowercase hexadecimal');
      const offset = count(y.offset, 'blank: at: offset');
      if (offset + hex.length / 2 > bytes) fail(`blank: at: ${offset} is past its ${bytes} bytes`);
      return { offset, hex };
    });
    blank = { about: text(x.about, 'blank: about'), bytes, at };
  }
  if (!Array.isArray(o.setups) || o.setups.length === 0) fail('setups is not a non-empty list');
  const setups = (o.setups as unknown[]).map((s, i): Setup => {
    const x = obj(s, `setup ${i}`, ['name', 'about', 'roots', 'command', 'storages', 'root_by', 'parameters', 'told_in_words']);
    const roots = Array.isArray(x.roots) && x.roots.length > 0 ? x.roots.map((r) => text(r, `setup ${i}: a root`)) : fail(`setup ${i}: roots is not a non-empty list`);
    const storages: Record<string, StorageSource> = {};
    for (const [name, v] of Object.entries(obj(x.storages, `setup ${i}: storages`, Object.keys(x.storages ?? {})))) {
      const at = `setup ${i}: storage ${name}`;
      const y = obj(v, at, ['file', 'made', 'served', 'given', 'set', 'into', 'optional', 'same_for_every_game', 'drive', 'known_by', 'entry', 'folder', 'with', 'boot', 'write', 'write_media']);
      if ([y.file, y.made, y.served, y.given, y.set, y.folder].filter((z) => z !== undefined).length !== 1) fail(`${at} has not exactly one of file, made, served, given, set and folder`);
      if (y.set !== undefined) text(y.set, `${at}: set`);
      if (y.set !== undefined && sets === null) fail(`${at}: set, and the machine has no sets.json`);
      if (y.given !== undefined) text(y.given, `${at}: given`);
      if (y.drive !== undefined && y.given === undefined) fail(`${at}: drive without given`);
      for (const k of ['optional', 'same_for_every_game']) if (y[k] !== undefined && (y[k] !== true || y.given === undefined)) fail(`${at}: ${k} is not true, or is without given`);
      if (y.known_by !== undefined && y.given === undefined && y.folder === undefined) fail(`${at}: known_by is without given or folder`);
      const knownBy = y.known_by === undefined ? [] : (Array.isArray(y.known_by) ? y.known_by : fail(`${at}: known_by is not a list`)).map((r: unknown, k: number) => conditions(obj(r, `${at}: known_by ${k}`, CONDITIONS), `${at}: known_by ${k}`));
      let into: Into | null = null;
      if (y.into !== undefined) {
        if (y.given === undefined && y.served === undefined) fail(`${at}: into without given or served`);
        const z = obj(y.into, `${at}: into`, ['made', 'at', 'length_at', 'length_bytes']);
        if (!(text(z.made, `${at}: into: made`) in made)) fail(`${at}: into: no made medium "${z.made}"`);
        const whole = (n: unknown, what: string): number => (Number.isSafeInteger(n) && (n as number) >= 0 ? (n as number) : fail(`${at}: into: ${what} is not a whole number`));
        into = { made: z.made as string, at: whole(z.at, 'at'), lengthAt: whole(z.length_at, 'length_at'), lengthBytes: whole(z.length_bytes, 'length_bytes') };
        if (into.lengthBytes < 1 || into.lengthBytes > 6) fail(`${at}: into: length_bytes is not from 1 to 6`);
        if (into.lengthAt + into.lengthBytes > into.at) fail(`${at}: into: the length is not written before the offset at`);
      }
      if (y.made !== undefined && !(text(y.made, `${at}: made`) in made)) fail(`${at}: no made medium "${y.made}"`);
      if (y.served !== undefined && !(text(y.served, `${at}: served`) in served)) fail(`${at}: no served medium "${y.served}"`);
      if (y.folder !== undefined) text(y.folder, `${at}: folder`);
      if (y.with !== undefined && !(text(y.with, `${at}: with`) in (x.storages as Record<string, unknown>))) fail(`${at}: with names no storage of the setup`);
      if (y.with === name) fail(`${at}: with names the storage itself`);
      if (y.file !== undefined && !(text(y.file, `${at}: file`) in files)) fail(`${at}: no file "${y.file}"`);
      if (y.entry !== undefined && y.file === undefined) fail(`${at}: entry without file`);
      if (y.boot !== undefined && y.folder === undefined) fail(`${at}: boot without folder`);
      if (y.boot !== undefined && !(text(y.boot, `${at}: boot`) in served)) fail(`${at}: no served medium "${y.boot}"`);
      const write: Record<string, string> = {};
      for (const [path, t] of Object.entries(obj(y.write ?? {}, `${at}: write`, Object.keys(y.write ?? {})))) {
        if (!path.split('/').every(isDosName)) fail(`${at}: "${path}" is not a path of DOS names`);
        if (typeof t !== 'string') fail(`${at}: the text of ${path} is not a string`);
        write[path] = t as string;
      }
      const writeMedia: Record<string, string> = {};
      for (const [path, id] of Object.entries(obj(y.write_media ?? {}, `${at}: write_media`, Object.keys(y.write_media ?? {})))) {
        if (!path.split('/').every(isDosName)) fail(`${at}: "${path}" is not a path of DOS names`);
        if (path in write) fail(`${at}: ${path} is written twice`);
        if (!(text(id, `${at}: write_media ${path}`) in served) && !((id as string) in made)) fail(`${at}: no served or made medium "${id}"`);
        writeMedia[path] = id as string;
      }
      storages[name] = { file: (y.file as string) ?? null, made: (y.made as string) ?? null, served: (y.served as string) ?? null, given: ((y.given ?? y.set) as string) ?? null, ofSet: y.set !== undefined, into, optional: y.optional === true, sameForEveryGame: y.same_for_every_game === true, drive: y.drive === undefined ? null : text(y.drive, `${at}: drive`), knownBy, entry: y.entry === undefined ? null : text(y.entry, `${at}: entry`), folder: (y.folder as string) ?? null, with: (y.with as string) ?? null, boot: (y.boot as string) ?? null, write, writeMedia };
    }
    const command = x.command === undefined ? null : text(x.command, `setup ${i}: command`);
    const uses = Object.values(storages).some((st) => Object.values(st.write).some((t) => t.includes('{command}')));
    if ((command !== null) !== uses) fail(`setup ${i}: it has a command exactly when a text it writes holds {command}`);
    const folders = Object.values(storages).some((st) => st.folder !== null);
    if (!folders && Object.values(storages).some((st) => Object.values(st.write).some((t) => t.includes('{folder}')))) fail(`setup ${i}: a text it writes holds {folder}, and no storage takes a folder`);
    for (const [name, st] of Object.entries(storages)) if (st.with !== null && storages[st.with].with !== null) fail(`setup ${i}: storage ${name} is made with ${st.with}, which is itself made with another`);
    const givens = Object.values(storages).filter((st) => st.given !== null && !st.sameForEveryGame).length;
    if (x.root_by !== undefined && givens > 1) fail(`setup ${i}: root_by, and more than one storage is given for each game`);
    const rootBy = (x.root_by === undefined ? [] : Array.isArray(x.root_by) ? x.root_by : fail(`setup ${i}: root_by is not a list`)).map((r: unknown, k: number): RootRule => {
      const at = `setup ${i}: root_by ${k}`;
      const y = obj(r, at, ['root', ...CONDITIONS]);
      const root = text(y.root, `${at}: root`);
      if (!roots.includes(parseRoot(root).name)) fail(`${at}: ${root} is not one of the setup's roots`);
      return { root, ...conditions(y, at) };
    });
    if (rootBy.length > 0 && givens === 0) fail(`setup ${i}: root_by with no storage given for each game`);
    const parameters: Record<string, Parameter> = {};
    for (const [name, v] of Object.entries(obj(x.parameters ?? {}, `setup ${i}: parameters`, Object.keys(x.parameters ?? {})))) {
      const at = `setup ${i}: parameter ${name}`;
      if (!/^[A-Za-z_]\w*$/.test(name)) fail(`setup ${i}: "${name}" is not a parameter's name`);
      const y = obj(v, at, ['label', 'choices', 'lighter']);
      const choices = Array.isArray(y.choices) && y.choices.length > 0 ? y.choices.map((c: unknown, k: number): [string, number] => {
        if (!Array.isArray(c) || c.length !== 2) fail(`${at}: choice ${k} is not [words, value]`);
        return [text((c as unknown[])[0], `${at}: choice ${k}`), count((c as unknown[])[1], `${at}: choice ${k}'s value`)];
      }) : fail(`${at}: choices is not a non-empty list`);
      if (new Set(choices.map((c) => c[1])).size !== choices.length) fail(`${at}: two choices have the same value`);
      const lighter = (Array.isArray(y.lighter ?? []) ? (y.lighter ?? []) as unknown[] : fail(`${at}: lighter is not a list`)).map((n) => count(n, `${at}: lighter`));
      for (const n of lighter) if (n === choices[0][1] || !choices.some((c) => c[1] === n)) fail(`${at}: lighter: ${n} is not the value of a choice after the first`);
      parameters[name] = { label: text(y.label, `${at}: label`), choices, lighter };
    }
    if (x.told_in_words !== undefined && x.told_in_words !== true) fail(`setup ${i}: told_in_words is there and not true`);
    return { name: text(x.name, `setup ${i}: name`), about: text(x.about, `setup ${i}: about`), roots, command, storages, rootBy, parameters, toldInWords: x.told_in_words === true };
  });
  if (new Set(setups.map((x) => x.name)).size !== setups.length) fail('two setups have the same name');
  const games = Object.entries(obj(o.games ?? {}, 'games', Object.keys(o.games ?? {}))).map(([id, g]): ServedGame => {
    const at = `game ${id}`;
    if (!/^[a-z0-9_]+$/.test(id)) fail(`${at}: the id is not lowercase letters, digits and _`);
    const x = obj(g, at, ['served', 'name', 'setup', 'about', 'genres', 'players', 'command', 'values', 'picture', 'controls']);
    const medium = served[text(x.served, `${at}: served`)] ?? fail(`${at}: no served medium "${x.served}"`);
    const setup = setups.find((y) => y.name === x.setup) ?? fail(`${at}: no setup "${x.setup}"`);
    if (!takesFolder(setup) && filesForGame(setup).length === 0) fail(`${at}: the setup "${setup.name}" takes no game`);
    if (Object.values(setup.storages).some((st) => st.file !== null || st.ofSet || (st.sameForEveryGame && !st.optional))) fail(`${at}: the setup "${setup.name}" needs files that UGM does not serve`);
    if ((x.command !== undefined) !== (setup.command !== null)) fail(`${at}: it has a command exactly when its setup runs one`);
    const values = Object.fromEntries(Object.entries(obj(x.values ?? {}, `${at}: values`, Object.keys(setup.parameters))).map(([k, v]) =>
      [k, setup.parameters[k].choices.some((c) => c[1] === v) ? v as number : fail(`${at}: values: ${v} is not the value of a choice of ${k}`)]));
    return { id, served: x.served as string, name: x.name === undefined ? medium.name : text(x.name, `${at}: name`), setup: setup.name, about: text(x.about, `${at}: about`), ...parsePlayed(x, at, fail),
      command: x.command === undefined ? '' : text(x.command, `${at}: command`), values, picture: parseShot(x.picture, `${at}: picture`, fail),
      controls: x.controls === undefined ? null : parseLayout(x.controls, `${at}: controls`, fail) };
  });
  return { machine, yieldsTo, files, upstream, served, made, blank, offered, games, setups, sets };
}

// Whether the setup takes a folder of a game's files; and its storages that must be given a file for each game.
export const takesFolder = (setup: Setup): boolean => Object.values(setup.storages).some((st) => st.folder !== null);
export const filesForGame = (setup: Setup): string[] => Object.entries(setup.storages).filter(([, st]) => st.given !== null && !st.sameForEveryGame && !st.optional).map(([name]) => name);

// The root as the setup opens it: `root` with a value for each of the setup's parameters, from `values` where it gives
// one, else the first choice's, in place of any value `root` gives that parameter.
export function rootWith(setup: Setup, root: string, values: Record<string, number> = {}): string {
  const { name, params } = parseRoot(root);
  const chosen = Object.entries(setup.parameters).map(([k, v]): [string, bigint] => [k, BigInt(values[k] ?? v.choices[0][1])]);
  return formatRoot(name, [...params.filter(([k]) => !(k in setup.parameters)), ...chosen]);
}

// The values that `root` gives its parameters, by name.
export function rootValues(root: string): Record<string, number> {
  return Object.fromEntries(parseRoot(root).params.map(([k, v]) => [k, Number(v)]));
}

// The next lighter choice for the parameters that `root` has: the parameter's name and the choice, or null when there is none.
export function lighterChoice(setup: Setup, root: string): { name: string; words: string; value: number } | null {
  const values = rootValues(rootWith(setup, root, rootValues(root)));
  for (const [name, p] of Object.entries(setup.parameters)) {
    const value = p.lighter[p.lighter.indexOf(values[name]) + 1];
    if (value !== undefined && (values[name] === p.choices[0][1] || p.lighter.includes(values[name]))) return { name, words: p.choices.find((c) => c[1] === value)![0], value };
  }
  return null;
}

// The setup that opens `root`, of those that list its component, without values for its parameters or with values that
// `root` gives them too, and that offer, for each of the setup's parameters that `root` gives a value, that value among
// the parameter's choices: the one named `chosen` when it is one of them, else the first.
export function setupOfRoot(setups: Setups, root: string, chosen: string | null = null): Setup | null {
  const { name, params } = parseRoot(root);
  const offers = (x: Setup) => params.every(([k, v]) => !(k in x.parameters) || x.parameters[k].choices.some((c) => BigInt(c[1]) === v));
  const lists = (r: string) => {
    const listed = parseRoot(r);
    return listed.name === name && listed.params.every(([k, v]) => params.some(([l, w]) => l === k && w === v));
  };
  const fits = setups.setups.filter((x) => x.roots.some(lists) && offers(x));
  return fits.find((x) => x.name === chosen) ?? fits[0] ?? null;
}

// Whether a file's name, without its folders, is of the pattern, in which "*" stands for any characters.
const isNamed = (name: string, pattern: string): boolean =>
  new RegExp(`^${pattern.split('*').map((t) => t.replace(/[^A-Za-z0-9]/g, '\\$&')).join('.*')}$`, 'is').test(name.split(/[/\\]/).at(-1)!);

// Whether the file of this name and content meets all of the conditions.
// (Of a large file only its start is held (files.ts), so it meets no condition on all of its bytes.)
// held: of an archive, the files that it holds, without which it meets no condition on what is in one of them.
export function meets(c: Conditions, name: string, given: FileBytes, held: { name: string; bytes: FileBytes }[] = []): boolean {
  if (c.named && !c.named.some((n) => isNamed(name, n))) return false;
  if (c.bytes && !c.bytes.includes(given.length)) return false;
  if (c.atMost !== null && given.length > c.atMost) return false;
  if (isLarge(given) && (c.zipHolds !== null || c.holds.length > 0 || c.accesses || c.uniform)) return false;
  const file = startOf(given);
  const bytesOf = (hex: string) => hex.match(/../g)!.map((h) => parseInt(h, 16));
  const has = (at: number, hex: string[]): boolean => hex.some((h) => bytesOf(h).every((b, i) => file[at + i] === b));
  if (!c.at.every(({ offset, hex }) => has(offset, hex))) return false;
  if (c.onDisc.length > 0) {
    const sectorAt = firstData(file);
    if (!c.onDisc.every(({ sector, offset, hex }) => has(sectorAt(sector) + offset, hex))) return false;
  }
  if (c.discHolds !== null) {
    const sectorAt = firstData(file);
    // Nothing is known of what lies after the start of a large file: it is read as empty.
    try { isoPlace((n) => { const at = sectorAt(n); return at >= 0 ? file.subarray(at, at + 2048) : new Uint8Array(0); }, c.discHolds); } catch { return false; }
  }
  const inZip = c.zipHolds;
  if (typeof inZip === 'string' && !zipNames(file).some((n) => isNamed(n, inZip))) return false;
  if (inZip !== null && typeof inZip === 'object' && !held.some((f) => meets(inZip, f.name, f.bytes))) return false;
  for (const h of c.holds) {
    const pattern = bytesOf(h.hex);
    const [from, length] = h.range ?? [0, file.length];
    const part = file.subarray(from, from + length);
    let n = 0;
    for (let i = part.indexOf(pattern[0]); i >= 0; i = part.indexOf(pattern[0], i + 1)) if (pattern.every((b, k) => part[i + k] === b)) n++;
    if (n < h.atLeast) return false;
  }
  if (c.accesses) {
    const a = c.accesses;
    let n = 0;
    for (let i = 0; i + 2 < file.length; i++) {
      if (!a.opcodes.includes(file[i])) continue;
      const address = (file[i + 1] | (file[i + 2] << 8)) & a.mask;
      if (address >= a.from && address <= a.to) n++;
    }
    if (n < a.atLeast) return false;
  }
  if (c.uniform) {
    const { every, first } = c.uniform;
    if (file.length === 0) return false;
    for (let b = 0; b < file.length; b += every) for (let k = 1; k < first; k++) if (file[b + k] !== file[b]) return false;
  }
  return true;
}

// The root that a setup's root_by chooses for the given file: the root of the first rule whose conditions it meets, or
// null when none does (or the setup has no rules).
export const chooseRoot = (setup: Setup, name: string, file: FileBytes): string | null => setup.rootBy.find((r) => meets(r, name, file))?.root ?? null;

// Whether `bytes` is the file `f`, exactly.
export const isFile = (f: SetupFile, bytes: FileBytes): boolean => bytes.length === f.bytes && (isLarge(bytes) ? bytes.sha256 : sha256(bytes)) === f.sha256;

// The folder's files that a FAT disk holds (each name of the path a DOS name), in the order of their paths, and the
// paths of the others.
export function folderFiles(folder: FolderFile[]): { kept: FolderFile[]; left: string[] } {
  const key = (f: FolderFile) => f.path.toUpperCase();
  const sorted = [...folder].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return {
    kept: sorted.filter((f) => f.path.split('/').every(isDosName)),
    left: sorted.filter((f) => !f.path.split('/').every(isDosName)).map((f) => f.path),
  };
}

// The folder that a .zip archive of a game's files stands for, from the archive's name and its entries (zip.ts
// unzip): its files, by their paths in the archive; when every entry is in one directory at the archive's top, by
// their paths in that directory, which names the folder, as a folder that a person opens names its files from itself.
// Otherwise the folder is named by the archive's name.
export function zipFolder(name: string, entries: { name: string; bytes: Uint8Array }[]): { folder: string; files: FolderFile[] } {
  const tops = new Set(entries.map((e) => (e.name.includes('/') ? e.name.split('/')[0] : '')));
  const top = tops.size === 1 && !tops.has('') ? [...tops][0] : '';
  return {
    folder: top || name,
    files: entries.map((e) => ({ path: top ? e.name.slice(top.length + 1) : e.name, bytes: e.bytes })),
  };
}

// The content of each storage of a setup. supplied(id): the bytes of a file of setups.json, as the person supplied
// it, or null when they have not; served(id): the bytes of a served medium, as UGM serves it; sizes: each storage's
// size in bytes (HostInfo.media); given: the files the person gave for the storages with `given`, by storage. The storages that the setup does not make this time (a folder's storage that the
// folder does not go to, and the storages made with it) are absent. left: the folder's disk as the machine left it when
// the setup was last started with this folder, by storage: it is what the folder's files are then. Throws, naming what is missing or does not fit,
// when the content cannot be made.
export async function makeStorages(setups: Setups, setup: Setup, supplied: (id: string) => Uint8Array | null, served: (id: string) => Promise<Uint8Array>, folder: FolderFile[] | null, command: string, sizes: Record<string, number>, given?: Record<string, Uint8Array>, left?: Record<string, Uint8Array>): Promise<Record<string, Uint8Array>>;
export async function makeStorages(setups: Setups, setup: Setup, supplied: (id: string) => FileBytes | null, served: (id: string) => Promise<Uint8Array>, folder: FolderFile[] | null, command: string, sizes: Record<string, number>, given?: Record<string, FileBytes>, left?: Record<string, Uint8Array>): Promise<Record<string, FileBytes>>;
export async function makeStorages(setups: Setups, setup: Setup, supplied: (id: string) => FileBytes | null, served: (id: string) => Promise<Uint8Array>, folder: FolderFile[] | null, command: string, sizes: Record<string, number>, given: Record<string, FileBytes> = {}, left: Record<string, Uint8Array> = {}): Promise<Record<string, FileBytes>> {
  const out: Record<string, FileBytes> = {};
  const enc = new TextEncoder();
  for (const name of Object.keys(setup.storages)) if (sizes[name] === undefined) throw new Error(`the machine has no storage "${name}"`);
  // The folder's disk: the first storage with `folder` whose blank disk holds the folder's files.
  const folderAt = Object.entries(setup.storages).filter(([, src]) => src.folder !== null);
  let disk: { name: string; bytes: Uint8Array } | null = null;
  if (folderAt.length > 0) {
    if (!folder) throw new Error('no folder is opened');
    const kept = folderFiles(folder).kept;
    let why: Error | null = null;
    for (const [name] of folderAt) {
      try {
        disk = { name, bytes: left[name] ?? writeFiles(blankDisk(sizes[name]), kept) };
        break;
      } catch (e) {
        why = e as Error;
      }
    }
    if (!disk) throw why!;
  }
  const made = (name: string) => setup.storages[name].folder === null || disk?.name === name;
  const servedMedium = async (id: string) => {
    const f = setups.served[id].file;
    const bytes = await served(id);
    if (bytes.length !== f.bytes || sha256(bytes) !== f.sha256) throw new Error(`the bytes served as ${setups.served[id].name} are not the file pinned (${f.bytes} bytes, SHA-256 ${f.sha256})`);
    return bytes;
  };
  for (const [name, src] of Object.entries(setup.storages)) {
    if (!made(name) || (src.with !== null && !made(src.with))) continue;
    const size = sizes[name];
    let bytes: FileBytes;
    if (src.file !== null) {
      const f = setups.files[src.file];
      const given = supplied(src.file);
      if (!given) throw new Error(`${f.name} is not supplied`);
      if (!isFile(f, given)) throw new Error(`the file supplied as ${f.name} is not the one this setup names (${f.bytes} bytes, SHA-256 ${f.sha256})`);
      if (src.entry === null) bytes = given;
      else {
        const e = (await unzipFile(given)).files.find((x) => x.name === src.entry);
        if (!e) throw new Error(`${f.name} holds no ${src.entry}`);
        bytes = await whole(e.bytes);
      }
    } else if (src.given !== null) {
      const file = given[name];
      if (!file && src.optional) continue;
      if (!file) throw new Error(`${src.given} is not given`);
      bytes = await placed(setups, file, src.into);
    } else if (src.served !== null) {
      bytes = await placed(setups, await servedMedium(src.served), src.into);
    } else if (src.made !== null) {
      bytes = await madeBytes(setups, src.made);
    } else {
      bytes = src.boot === null ? disk!.bytes : withBootSector(disk!.bytes, await servedMedium(src.boot));
    }
    const texts: { path: string; bytes: Uint8Array }[] = Object.entries(src.write).map(([path, text]) => ({ path, bytes: enc.encode(text.replaceAll('{command}', commandLines(command)).replaceAll('{folder}', disk === null ? '' : setup.storages[disk.name].folder!)) }));
    for (const [path, id] of Object.entries(src.writeMedia)) texts.push({ path, bytes: id in setups.served ? await servedMedium(id) : await madeBytes(setups, id) });
    if (bytes.length > size) throw new Error(`${name} holds ${size} bytes; its content is ${bytes.length}`);
    if (texts.length > 0) {
      const image = await whole(bytes);
      const same = (f: { path: string; bytes: Uint8Array }) => { const was = readFile(image, f.path); return was !== null && sameBytes(was, f.bytes); };
      bytes = writeFiles(image, texts.filter((f) => !same(f)));
    }
    out[name] = bytes;
  }
  return out;
}

// A command as DOS runs it from the drive and the folder that its program is in, where a game looks for its files.
export function commandLines(command: string): string {
  const [, drive, folder, program] = /^(?:([A-Za-z]:)\\?)?\\?((?:[^\\\s:]+\\)*)([^\\\s:]+.*)$/s.exec(command) ?? [];
  if (!drive && !folder) return command;
  return `${drive ? `${drive}\r\n` : ''}CD \\${folder.slice(0, -1)}\r\n${program}`;
}

// A new disk with nothing on it (setups.json, `blank`).
export function blankBytes(b: Blank): Uint8Array {
  const out = new Uint8Array(b.bytes);
  for (const { offset, hex } of b.at) out.set(hex.match(/../g)!.map((h) => parseInt(h, 16)), offset);
  return out;
}

async function madeBytes(setups: Setups, id: string): Promise<Uint8Array> {
  const { bytes } = setups.made[id];
  return bytes instanceof Uint8Array ? bytes : bytes();
}

// The file as a storage of a setup takes it: placed in a made medium, where the setup says so.
export const placed = async (setups: Setups, file: FileBytes, into: Into | null): Promise<FileBytes> =>
  (into === null ? file : placeGiven(await madeBytes(setups, into.made), await whole(file), into));

// A made medium's bytes with a given or served file placed in them, as `into` says (setups.json, `given`).
export function placeGiven(medium: Uint8Array, given: Uint8Array, into: Into): Uint8Array {
  if (given.length >= 2 ** (8 * into.lengthBytes)) throw new Error(`the file has ${given.length} bytes, more than ${into.lengthBytes} bytes can count`);
  const out = new Uint8Array(into.at + given.length);
  out.set(medium.subarray(0, into.at));
  out.set(given, into.at);
  for (let i = 0, n = given.length; i < into.lengthBytes; i++, n = Math.floor(n / 256)) out[into.lengthAt + i] = n % 256;
  return out;
}

// What a disk made by makeStorages holds, for showing a person: its number of files and their bytes.
export function diskSummary(img: Uint8Array): { files: number; bytes: number } {
  const all = allFiles(img);
  return { files: all.length, bytes: all.reduce((s, f) => s + f.size, 0) };
}
