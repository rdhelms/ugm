// Whether two machines use one component, by the SHA-256 of its source (checks/shared-component.ts).

import { test } from './part.ts';
import assert from 'node:assert/strict';
import type { CheckEnv } from '../src/evidence.ts';
import { componentSource, sameComponent } from '../checks/shared-component.ts';

test('a machine uses another machine\'s component only when it takes it from a source of the same SHA-256', async () => {
  const v1 = 'component cpu { reg a: u8; tick { a = a + 1; } }';
  const files = new Map<string, string>([
    ['machines/one/cpu.ugm', v1],
    ['machines/one/one.ugm', 'component one { inst c: cpu; }'],
    ['machines/two/cpu.ugm', v1],
    ['machines/two/two.ugm', 'component two { inst c: cpu; }'],
    ['machines/own/own.ugm', 'component own { inst c: cpu; }\ncomponent cpu { reg a: u8; tick { a = a + 2; } }'],
    ['machines/user/user.ugm', 'component user { inst o: one; }'],
  ]);
  const env: CheckEnv = {
    text: async (p) => files.get(p) ?? Promise.reject(new Error(`no ${p}`)),
    list: async (p) => [...new Set([...files.keys()].filter((k) => k.startsWith(`${p}/`)).map((k) => k.slice(p.length + 1).split('/')[0]))].sort(),
    fetch: async (u) => Promise.reject(new Error(`no ${u}`)),
    own: async () => null,
  };
  assert.equal((await componentSource(env, 'one', 'cpu'))?.file, 'machines/one/cpu.ugm');
  assert.equal((await componentSource(env, 'user', 'cpu'))?.file, 'machines/one/cpu.ugm', 'a component taken from another directory');
  assert.equal(await componentSource(env, 'one', 'gpu'), null);
  assert.equal((await sameComponent(env, 'two', 'one', 'cpu')).passed, 1, 'two copies of one text');
  const own = await sameComponent(env, 'own', 'one', 'cpu');
  assert.equal(own.passed, 0);
  assert.match(own.failures[0], /machines\/own\/own\.ugm has SHA-256/);
  assert.equal((await sameComponent(env, 'one', 'two', 'gpu')).passed, 0);
});
