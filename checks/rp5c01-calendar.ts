// The RP5C01 (machines/rp5c01) against the calendar as the ECMAScript language defines it (Date, in UTC): from each start
// below, the registers of the time hold the date that the host gave, and after the chip's crystal has run they hold the date
// that many seconds later, in the 24-hour form and in the 12-hour form (hours 0 to 11, and 2 in the tens for the afternoon). A
// start by the chip's registers, rather than by the host, is the form that a program sets it in. The unit of the result is one
// start.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const FILES = ['machines/rp5c01/rp5c01.ugm'];
const OSC = 32768;
const EPOCH = 1980;

const STARTS: [string, number][] = [
  '1999-12-31T23:59:58', '2000-02-28T23:59:59', '2000-02-29T23:59:58', '2001-02-28T23:59:59', '2024-02-28T11:59:59', '2025-04-30T23:59:57',
  '2026-12-24T09:59:59', '2027-01-09T12:09:59', '2027-07-31T23:59:59', '2028-08-31T23:59:59', '2028-10-09T19:59:59', '2079-12-31T23:59:59',
].map((t) => [t, Date.parse(`${t}Z`) / 1000]);

// The registers of block 0 at a time.
function registers(seconds: number, whole: boolean): number[] {
  const d = new Date(seconds * 1000);
  const two = (n: number): number[] => [n % 10, Math.floor(n / 10)];
  const hour = d.getUTCHours();
  const hours = whole ? two(hour) : two(hour % 12);
  if (!whole && hour >= 12) hours[1] |= 2;
  return [...two(d.getUTCSeconds()), ...two(d.getUTCMinutes()), ...hours, d.getUTCDay(), ...two(d.getUTCDate()), ...two(d.getUTCMonth() + 1), ...two((d.getUTCFullYear() - EPOCH + 100) % 100)];
}

export const rp5c01Calendar: Check = {
  id: 'rp5c01-calendar',
  machine: 'rp5c01',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'rp5c01');
    const start = (now: number): Session => {
      const s = new Session(design, wasm);
      s.setInput('now', BigInt(now));
      s.run(1);
      return s;
    };
    const write = (s: Session, a: number, v: number): void => {
      s.setInput('a', BigInt(a));
      s.setInput('din', BigInt(v));
      s.setInput('wr', 1n);
      s.run(1);
      s.setInput('wr', 0n);
    };
    const read = (s: Session): number[] => Array.from({ length: 13 }, (_, a) => {
      s.setInput('a', BigInt(a));
      s.machine.settle();
      return Number(s.machine.signal('dout'));
    });
    const pass = (s: Session, seconds: number): void => {
      s.setInput('osc', 1n);
      s.run(seconds * OSC);
      s.setInput('osc', 0n);
    };
    const items = STARTS.map(([name, now]): ItemResult => {
      const failures: string[] = [];
      const compare = (what: string, got: number[], want: number[]): void => {
        if (got.join() !== want.join()) failures.push(`${what}: ${got.join()} instead of ${want.join()}`);
      };
      const s = start(now);
      compare('at the start', read(s), registers(now, true));
      for (let k = 1; k <= 4; k++) {
        pass(s, 1);
        compare(`${k} s later`, read(s), registers(now + k, true));
      }
      // The same start set by a program, in the 12-hour form.
      const t = start(0);
      write(t, 13, 1);
      write(t, 10, 0);
      write(t, 11, new Date(now * 1000).getUTCFullYear() % 4);
      write(t, 13, 0);
      registers(now, false).forEach((v, a) => write(t, a, v));
      write(t, 13, 8);
      for (let k = 1; k <= 4; k++) {
        pass(t, 1);
        compare(`in the 12-hour form, ${k} s later`, read(t), registers(now + k, false));
      }
      return { id: name, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
    });
    return { check: 'rp5c01-calendar', unit: 'start', items };
  },
};
