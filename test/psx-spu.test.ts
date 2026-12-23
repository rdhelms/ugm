// Checks of the PlayStation's sound unit (machines/psx-spu) that the evidence check checks/psx-spu-ares.ts rests on and
// does not itself make: the PlayStation of ares, built at test time (test/ares.ts, test/psx-spu-ares-oracle.cpp), gives
// for each of the check's runs exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { sha256 } from '../src/index.ts';
import { ARES_HEARD, ARES_REVISION, oracleInput, RUNS } from '../checks/psx-spu-ares.ts';
import { aresOracle, type AresConsole } from './ares.ts';

const PSX_SPU: AresConsole = {
  name: 'psx-spu',
  revision: ARES_REVISION,
  folders: ['ares/ps1', 'ares/component', 'thirdparty'],
  units: [
    ...['memory', 'system', 'expansion', 'disc', 'cpu', 'gpu', 'spu', 'mdec', 'interrupt', 'peripheral', 'dma', 'timer'].map((d) => `ares/ps1/${d}/${d}.cpp`),
    // The parts of the arcade boards that ares's PlayStation also describes.
    ...['processor/m68hc05/m68hc05', 'eeprom/parallel-flash/parallel-flash', 'eeprom/m93lcx6/m93lcx6', 'scsi/scsi', 'scsi/ncr53cf96/ncr53cf96',
      'scsi/cdrom/cdrom', 'io/upd4701/upd4701', 'flash/lh28f400/lh28f400', 'flash/mbm29f016a/mbm29f016a'].map((f) => `ares/component/${f}.cpp`),
  ],
  apart: false,
  resource: 'namespace Resource::Sprite::SuperFamicom { inline const unsigned char CrosshairGreen[1] = {}, CrosshairRed[1] = {}; }',
};

partsOnlyTest('ares\'s sound unit gives, for each run of checks/psx-spu-ares.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle(PSX_SPU);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  const got = RUNS.map(([, commands]) => sha256(new Uint8Array(execFileSync(exe, { input: oracleInput(commands), maxBuffer: 1 << 28 }))));
  assert.deepEqual(got, ARES_HEARD);
});
