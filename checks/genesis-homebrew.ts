// Games that people have published for the Genesis, played on UGM (machines/genesis) and on ares's Mega Drive.
//
// The games are those of which a search of GitHub, on December 23 2026, found a cartridge's file in the public
// repository of its source with a licence that lets anyone copy and change them, chosen by nothing else. They are
// fetched at test time from those repositories at the revisions in GAMES, each held to its SHA-256, and never stored
// here.
//
// Each run powers the console on and presses the buttons of checks/homebrew.ts (its B as B, its Select as C) for FRAMES
// frames. It is compared by the second, 60 pictures: `seen` has for each the SHA-256 of the SHA-256 of its pictures, one
// after another, as ares gives them, driven by test/genesis-ares-oracle.cpp; test/genesis-homebrew.test.ts builds it and
// requires that it gives exactly these results. A picture is its columns and its rows (two bytes each, low byte first)
// and each pixel's red, green and blue, but one of a single colour is that colour alone: until a game sets the video
// chip's mode 5, UGM shows the 192 black lines of mode 4, which ares does not have. The check runs each game on the
// WebAssembly tier; a second passes when all its pictures are the same. The unit of the result is one second.
//
// Where a second is not the same, a game's 68000 has reached something some clocks earlier or later than on ares: a
// colour is written at another pixel of a line, or a game that takes its random numbers from the HV counter goes on
// otherwise from there.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { FILES } from './genesis-wiring.ts';
import { BUTTONS, FRAMES } from './homebrew.ts';

const SECOND = 60;

export type Game = { name: string; url: string; licence: string; sha256: string; seen: string[] };
export const GAMES: Game[] = [
  { name: '2048', url: 'https://raw.githubusercontent.com/atamurad/sega-2048/931008f890292afec936699821ed0d5de705b2df/out/rom.bin', licence: 'MIT', sha256: '01b8970a6c997d492815cd39d96985c9dbefe020e6ca59872ffbde9b98e8e654',
    seen: [
      'e0d9386f62c86dc8938f10809de721502bd97cd0f4fbffd40da46d079375a7a9',
      'b0d2bd8f96ff556aba7dcab7aee0c07efc366b33b12627ee3936feb85ff1649e',
      '3f655fd0976edb10088b15d5b923c8884a524f7cb033c50a9e5fe55c3bec3ca8',
      'fc7bf9515f66e54167eeed2866bbf0ac7f5a2b8600933ae538e6247c59317d32',
      '995b78f3365bc2316a1d0d0e035cb64282a51c4d4f457a1ee1c97cb2ae63c626',
      '8ec3884d1cd11aa4f0f1abeb2de98d2021e983947cdaacb1c9399228c260b287',
      '17e80e389b9f87ffd262e00b8f965ce2d752b9881709b603f66fd2468da022ff',
      'fab42cfabbdd9344ff02908458a8e333ab1bcb2e9d127166e640fba20569d5f4',
      '62392fb1b20fcc25c747c3840200192a1bdfb062dbca7f03f4294c9420236a4e',
      '7790813f561a66874619f6c95cb4ceb7c69599f06dd6866d677372a7ce60c006',
    ] },
  { name: 'Deflection', url: 'https://raw.githubusercontent.com/FlavioFS/JMP-Deflection/ac15f746005a87b114a58ced007f7e315254cea7/Deflection/out/rom.bin', licence: 'LGPL-3.0', sha256: '9adc662b4b1db216f0b0b97aeeb236a1e6ebdfdd994d4b583a640ba3c00dbd9d',
    seen: [
      '59520775a80b6c69a424bc0d6ff70e4d026a3c6e098defebedfc1b2a8c221a81',
      '814ce1b95820c6a0b2bf5958c265a01e9a3143f71959fd103b934fd8b58104ed',
      'bf3339b8bb85e62fc798c22b2bbda311f518793babe271425c22e95e74f6172f',
      'edc1172473819ec4fd0d97df509c0381260e5b4ee3f41dbd775ef96c4ebc6d36',
      'f1bea419f56f50587bd3876ef1498305d6ef47b0bc284b803e264860b0fa056c',
      '37206ea000f703764bb1b26937c0b14b9dd5c65238e401a3d4d698f87b3307f9',
      'ba899a5bf09338e163c44cc112c0dd893410f2b541876afdf2bc581a1ad17205',
      'd25538b1d03dde5262d3c99df320ef1f354905f84a4ea3bbbb773cc491593df8',
      'e9682f050215cdd0017d951b8390ebb54bdfaa03f9ecbf3db87e5bcb44e0c46b',
      '1fcb9be1889ceae8b282ae94a733bb3bbcd192fc57e48a99cc300d7939f7dd75',
    ] },
  { name: 'FireBrawl', url: 'https://raw.githubusercontent.com/jerellsworth/FIREBRAWL/fb97490ad59ca4b7b3f3327468038c3e62c6e525/out/rom.bin', licence: 'Apache-2.0', sha256: '08e09ba381b11e4f7ac966c439394e0d994c9f958050244a491146d01679d216',
    seen: [
      'b03d1aaf12a6eb6a6e4d30ed8006f59f87d8bf023c3f0ac75cd8e90a3ed42307',
      '0540a54f6df2d95a97e89c74dcd9c7517e2560e43ed226751f0d7fb9d219a111',
      '695f75a29e8baa1507b1b1a7f21824d3633fed5a0229599d5d9f54d9da33c7ed',
      'e95f4f0e4d98a2fe60b41d9e7b92efcbbee16eab5462ec7c3a534ee2e49a41f5',
      '51e31c68ab02241295f824221ee266f1e20a46c1e1562cee632eea9b86fa612f',
      '7feb04bb3434b5703d18e2a5b21b71717bc722f4d740b081f089db7a45a36df7',
      '8d760c6009224025e51082d0eaa49958c3bfe0941dc3eee321bfeb2506a6f11b',
      'bd0a8258228f223d773a9da8172116baf4471294c7a8355ee042b9bc99784e60',
      '6d165449f2941418a8703187a327846bbafa40939c38fff4a0eef0e9b2405f59',
      'dfea3ee60f5684718f9dfe5b196781faaf6acccf3d173d0041d6b7509f8d3e82',
    ] },
  { name: 'Willow\'s Dream', url: 'https://raw.githubusercontent.com/marcellodash/willows-dream/9ff80c7ef5f7b31e178b57fd4542f8ceee27eca4/out/rom.bin', licence: 'LGPL-3.0', sha256: '4200bfebc7a15d5cac1bdc1f5aa5e61c3d7b02f2b68af913275720436c2645b0',
    seen: [
      'eef1602eab57c495755085cb387e74ba3af46ece03c9d271193ca4fc53f4bb4c',
      '4da23d82aea01213c1f6fc944a0ff491211f170754a5318a4d9732d51004071f',
      '23b76712b6305cfcc03a746743b73e7aaa955ca0cc8a3c65fe6c3f9009df144e',
      'a587b5f9f20c42570f4640b24d87b520d213d426db3f4acda1f4818c8ed1b134',
      '8c5c71c212794c848ff1654785715939e87c78f41eaa1949d0551dbc44c1a283',
      '8f992f826b1eec1da23c8e3b8db55396186f4fabd2f7288e7633537c98692426',
      'e9ed49531a07f365214b7fa4c9f7461920e7e05628c641c2d961268527e29422',
      '34b05aa1f9a0f4615e1ef0c28992bc895408fbb761cf287532317b05a8b7a441',
      '33aba6af1d5dd8fd81403f4224ab9a32286443083ba6ad9feebdc8b0cd4a0b85',
      '0800889abdd6c4f15a6e5966926114bc74aa31c5e7f181443ad822d658ca37ad',
    ] },
];

// The buttons held in each frame, as the pad's bits: up, down, left, right, B, C, A, Start.
export const PAD = BUTTONS.map((held) => [6, 4, 5, 7, 3, 2, 0, 1].reduce((pad, bit, k) => pad | (((held >> k) & 1) << bit), 0));

export async function cartridge(env: CheckEnv, game: Game): Promise<Uint8Array> {
  const bytes = await env.fetch(game.url);
  if (sha256(bytes) !== game.sha256) throw new Error(`${game.url} is not the file this check was written for`);
  return bytes;
}

// The results of the seconds of a run whose pictures have these SHA-256s.
export function secondsOf(pictures: string[]): string[] {
  return Array.from({ length: FRAMES / SECOND }, (_, k) => sha256(new TextEncoder().encode(pictures.slice(k * SECOND, (k + 1) * SECOND).join(''))));
}

export function pictures(session: Session, rom: Uint8Array): string[] {
  session.load('cartridge', rom);
  return PAD.map((held, frame) => {
    // The buttons change in the vertical blanking, ten lines after the picture's end.
    if (frame) session.run(4880);
    session.setInput('pad1', BigInt(held));
    const { rgba, width, height } = session.run(400000, { untilFrame: true }).frames[0];
    const picture = new Uint8Array(4 + width * height * 3);
    picture.set([width & 0xff, width >> 8, height & 0xff, height >> 8]);
    let same = true;
    for (let p = 0, to = 4; p < rgba.length; p += 4) {
      for (let c = 0; c < 3; c++) picture[to++] = rgba[p + c];
      same &&= rgba[p] === rgba[0] && rgba[p + 1] === rgba[1] && rgba[p + 2] === rgba[2];
    }
    return sha256(same ? picture.subarray(4, 7) : picture);
  });
}

export const genesisHomebrew: Check = {
  id: 'genesis-homebrew',
  machine: 'genesis',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'genesis');
    const items: ItemResult[] = [];
    for (const game of GAMES) {
      const got = secondsOf(pictures(new Session(design, wasm), await cartridge(env, game)));
      const other = got.flatMap((x, k) => (x === game.seen[k] ? [] : [k + 1]));
      items.push({ id: game.name, passed: got.length - other.length, total: got.length, failures: other.map((k) => `second ${k} has a picture that ares's has not`) });
    }
    return { check: this.id, unit: 'second', items };
  },
};
