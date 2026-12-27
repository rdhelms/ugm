// The test cartridges of FAKE-08 (https://github.com/jtothebell/fake-08, MIT), another open-source player of PICO-8's cartridges, on
// machines/pico8. FAKE-08 keeps beside each a picture of what it is to show. Cartridge and picture are fetched when the check runs and
// never stored here. The unit of the result is one cartridge: it passes when each pixel of what UGM shows after 4 frames has the colour of
// the picture's; the pictures were saved with colours of which each part differs from PICO-8's by up to NEAR.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { decodePng } from './formats.ts';
import { design, play } from './pico8-zepto8.ts';

const TESTS = 'https://raw.githubusercontent.com/jtothebell/fake-08/814991a2571ad3970e386cef48f3b148aa1c27b9/test/carts';
const FRAMES = 4;
const NEAR = 24;
// Each cartridge has the picture NAME_f01.png but for one.
const NAMES = [
  'boldtexttest', 'cartdatatest', 'chr_large_args', 'cliptest', 'count_val_test', 'e_next_to_digit', 'fillptest', 'includetest',
  'invert_circfill_static', 'loop_max_val', 'memorytest', 'neg_scrn_pal_test', 'nested_env_test', 'nilpairstest', 'one_off_chars', 'ord_multiple',
  'ord_nil_arg', 'p8scii_bg_custom_font_test', 'pal_args_test', 'paltabletest', 'peek4test', 'peek_high_addr', 'peek_large_count',
  'peek_poke_extraargs', 'per_char_width_test', 'ppwr-big-digit-test', 'print_mem_poke', 'print_scroll_test', 'pset00-test', 'pset3pix', 'psetall',
  'return_assign_shortprint_test', 'short_print_test', 'split_noargs_test', 'splittest', 'str_index_sub_test', 'subtest', 'tilde_bxor_test',
  'tline_test', 'tonumtest2',
];
const pictureOf = (name: string): string => `${name}_${name === 'peek4test' ? 'f02' : 'f01'}.png`;

export const pico8Fake08: Check = {
  id: 'pico8-fake08',
  machine: 'pico8',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const console = await design(env);
    const items: ItemResult[] = [];
    for (const name of NAMES) {
      if (units && !units.includes(name)) continue;
      const wanted = await decodePng(await env.fetch(`${TESTS}/screenshots/${pictureOf(name)}`));
      const got = play(console, await env.fetch(`${TESTS}/${name}.p8`), FRAMES, () => [0, 0]).at(-1)!.subarray(65536);
      let different = 0;
      for (let i = 0; i < 128 * 128; i++) {
        if ([0, 1, 2].some((k) => Math.abs(got[i * 3 + k] - (wanted.samples[i * wanted.channels + k])) > NEAR)) different++;
      }
      items.push({ id: name, passed: different === 0 ? 1 : 0, total: 1, failures: different === 0 ? [] : [`${different} pixels have another colour`] });
    }
    return { check: this.id, unit: 'cartridge', items };
  },
};
