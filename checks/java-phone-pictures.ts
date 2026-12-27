// The phone's pictures (machines/java-phone) against those of MicroEmulator (https://microemu.org, LGPL-2.1 or Apache-2.0), another program that plays
// phone games: checks/java-phone-programs/Pictures.java draws 200 pictures and prints a hash of each. RESULTS has the hashes that MicroEmulator's
// pictures have; test/java-original.test.ts requires exactly these. The unit of the result is one picture.

import type { Check, CheckEnv, CheckResult } from '../src/evidence.ts';
import { archive, compiled, library, librarySource, programSource } from './java-library.ts';
import { javaDesign, printedBy } from './java-programs.ts';

export const PHONE = ['png/png', 'jpeg/jpeg', 'java-phone/phone', 'java-phone/draw', 'java-phone/letters', 'java-phone/sound'];
export const manifest = (name: string): string => `MIDlet-Name: ${name}\nMIDlet-Version: 1.0\nMIDlet-Vendor: UGM\nMIDlet-1: ${name}, , ${name}\n`;
export const KINDS = ['boxes', 'clips', 'pictures', 'parts', 'dots'];

// By the kind of picture, each line that MicroEmulator prints of it.
export const RESULTS: Record<string, string[]> = {
  boxes: [
    'boxes 0 312dc48d', 'boxes 1 c7766a7e', 'boxes 2 7a570f21', 'boxes 3 2d89214d', 'boxes 4 d6c85b12', 'boxes 5 9a808e88', 'boxes 6 5743f435',
    'boxes 7 77e001cf', 'boxes 8 2796abab', 'boxes 9 c261d98f', 'boxes 10 129a6176', 'boxes 11 81249b4', 'boxes 12 b4df2e07', 'boxes 13 d8f93913',
    'boxes 14 33cb1d4e', 'boxes 15 d85b0e0e', 'boxes 16 4278c218', 'boxes 17 7da84bc2', 'boxes 18 ae85fde8', 'boxes 19 f392ba3d', 'boxes 20 ff65bd37',
    'boxes 21 bbaeb084', 'boxes 22 80733e33', 'boxes 23 d0690c0d', 'boxes 24 72ead509', 'boxes 25 5d55a7b2', 'boxes 26 f7ec3ee2', 'boxes 27 c992304a',
    'boxes 28 6e4081a7', 'boxes 29 5fd6fd48', 'boxes 30 5040b7a9', 'boxes 31 d55b96e', 'boxes 32 160183c0', 'boxes 33 ae779b96', 'boxes 34 ae611918',
    'boxes 35 a501c345', 'boxes 36 73363c74', 'boxes 37 e24eda2d', 'boxes 38 b1aafbf1', 'boxes 39 8c3a0aa0',
  ],
  clips: [
    'clips 0 at 10,-2 35642523', 'clips 1 at 9,8 52e44b6f', 'clips 2 at -9,-4 bef2f16e', 'clips 3 at -11,-6 6b393522', 'clips 4 at 8,-12 97a72215',
    'clips 5 at -3,-6 6e1b0716', 'clips 6 at 14,-3 e094c1c7', 'clips 7 at -5,2 530d0c36', 'clips 8 at 7,2 19c5c6c3', 'clips 9 at 11,-2 70155154',
    'clips 10 at -9,7 e149ca51', 'clips 11 at -4,0 1cba1650', 'clips 12 at 1,2 79489f34', 'clips 13 at -3,3 4809be09', 'clips 14 at -1,2 e3080680',
    'clips 15 at 4,-2 57d04b33', 'clips 16 at 10,3 c407d37d', 'clips 17 at 5,-12 e11588e4', 'clips 18 at 2,2 a30f41be', 'clips 19 at 1,-1 8a854422',
    'clips 20 at -10,-4 de5324e4', 'clips 21 at 5,-2 e72b65c0', 'clips 22 at 3,2 c23e1215', 'clips 23 at -5,6 cc96ed24', 'clips 24 at 6,8 5aa9fe13',
    'clips 25 at 5,0 18431200', 'clips 26 at -8,3 5f4a6de8', 'clips 27 at 12,-15 6ad8439c', 'clips 28 at -2,0 893ff02a', 'clips 29 at 1,10 4e2c4062',
    'clips 30 at 6,-6 241cc28a', 'clips 31 at -1,12 1c619174', 'clips 32 at -3,-5 15088b28', 'clips 33 at -4,-8 5cab6e04',
    'clips 34 at 4,-12 a769b224', 'clips 35 at 10,2 a374bc24', 'clips 36 at -4,-8 f58fa15c', 'clips 37 at -9,-12 49e90972',
    'clips 38 at 1,-10 78f4e044', 'clips 39 at -1,-8 edbc97f5',
  ],
  pictures: [
    'pictures 0 5027ff3a', 'pictures 1 50a0d759', 'pictures 2 3bad7749', 'pictures 3 f9c5dc59', 'pictures 4 3ad8ce47', 'pictures 5 1a648d12',
    'pictures 6 f959adb2', 'pictures 7 6e9cc7e4', 'pictures 8 7e8107d5', 'pictures 9 ebc31c21', 'pictures 10 16a67ea5', 'pictures 11 a793abae',
    'pictures 12 e3c684ba', 'pictures 13 bd90a3c4', 'pictures 14 f98f4c5c', 'pictures 15 d4828922', 'pictures 16 8bbe605', 'pictures 17 85273cd6',
    'pictures 18 5964eab1', 'pictures 19 68c6eb7c', 'pictures 20 dd1e164', 'pictures 21 91e76131', 'pictures 22 128f1914', 'pictures 23 7f04e53f',
    'pictures 24 b33565cf', 'pictures 25 5fa9014b', 'pictures 26 4ad0b373', 'pictures 27 8c4b7b4e', 'pictures 28 8448fac9', 'pictures 29 45e0e549',
    'pictures 30 a33c3fab', 'pictures 31 de3955d6', 'pictures 32 86e4c377', 'pictures 33 7fd2dd74', 'pictures 34 6c30c38b', 'pictures 35 5e3c8dfd',
    'pictures 36 ba47b66a', 'pictures 37 a9e2c413', 'pictures 38 16c77e9e', 'pictures 39 dba11699',
  ],
  parts: [
    'parts 0 50bfa61a', 'parts 1 e5cec3c', 'parts 2 bca7b0a5', 'parts 3 fdb462ec', 'parts 4 20af2303', 'parts 5 28666443', 'parts 6 69d9e983',
    'parts 7 f817c577', 'parts 8 c53cdd1f', 'parts 9 db7c7d1d', 'parts 10 bf004feb', 'parts 11 63622ef', 'parts 12 6761d479', 'parts 13 a451aa9a',
    'parts 14 c6a1e39e', 'parts 15 40ee7a80', 'parts 16 3e4dffee', 'parts 17 4800c0b1', 'parts 18 1add96c1', 'parts 19 d1d4521d', 'parts 20 87c1875c',
    'parts 21 858a9420', 'parts 22 c713c2d', 'parts 23 1521578e', 'parts 24 e109dd42', 'parts 25 d7ba1d32', 'parts 26 95f4d96b', 'parts 27 e2f2c3ea',
    'parts 28 b392c1bf', 'parts 29 af100f5e', 'parts 30 8b4267f5', 'parts 31 555eb4da', 'parts 32 4ad1c58b', 'parts 33 77206fea', 'parts 34 f674ab68',
    'parts 35 d8de7281', 'parts 36 c012e84b', 'parts 37 ee76164b', 'parts 38 aaac081f', 'parts 39 db295e4',
  ],
  dots: [
    'dots 0 17x13 64d8255c', 'dots 1 17x13 467d8e56', 'dots 2 17x13 8de9ae59', 'dots 3 17x13 e89d622b', 'dots 4 13x17 e69e45e',
    'dots 5 13x17 9d062e43', 'dots 6 13x17 e5e94f90', 'dots 7 13x17 439cb8d7', 'dots 8 17x13 419ccfd9', 'dots 9 17x13 f5230c57',
    'dots 10 17x13 2efcf866', 'dots 11 17x13 4e1ec133', 'dots 12 13x17 17702761', 'dots 13 13x17 a8ed29f0', 'dots 14 13x17 92d6d62',
    'dots 15 13x17 4974549a', 'dots 16 17x13 bc2fc34e', 'dots 17 17x13 80778270', 'dots 18 17x13 e5303102', 'dots 19 17x13 6f9321ab',
    'dots 20 13x17 22cc1a0', 'dots 21 13x17 5fdc1076', 'dots 22 13x17 49b8e1a5', 'dots 23 13x17 9aa08800', 'dots 24 17x13 fbd1c40c',
    'dots 25 17x13 dd03851c', 'dots 26 17x13 51e4baf', 'dots 27 17x13 79ae5df', 'dots 28 13x17 cbabe8ee', 'dots 29 13x17 726ca373',
    'dots 30 13x17 79e99552', 'dots 31 13x17 523681f9', 'dots 32 17x13 70ff6147', 'dots 33 17x13 1abbf430', 'dots 34 17x13 84c24b2a',
    'dots 35 17x13 9ef21e69', 'dots 36 13x17 de3b5f45', 'dots 37 13x17 edc80f0a', 'dots 38 13x17 a7e29e14', 'dots 39 13x17 a3d0b1f0',
  ],
};

export const javaPhonePictures: Check = {
  id: 'java-phone-pictures',
  machine: 'java-phone',
  async run(env: CheckEnv): Promise<CheckResult> {
    const source = await librarySource(env);
    const set = {
      archive: archive(compiled(source, await programSource(env, 'checks/java-phone-programs', 'Pictures')), manifest('Pictures')),
      library: library(source),
      lengths: (name: string, n: bigint): ['reg', string, bigint] => ['reg', name, n],
    };
    const printed = (printedBy(await javaDesign(env, 'java_phone', PHONE), set, 20_000) ?? '').split('\n');
    const items = KINDS.map((id) => {
      const got = printed.filter((l) => l.startsWith(`${id} `));
      const failures = RESULTS[id].flatMap((l, i) => (l === got[i] ? [] : [`picture ${i}: ${got[i] ?? 'none'}, not ${l}`]));
      return { id, passed: RESULTS[id].length - failures.length, total: RESULTS[id].length, failures };
    });
    return { check: this.id, unit: 'picture', items };
  },
};
