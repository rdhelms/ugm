// Runs the programs of checks/android-programs on Android 4.4.4 and writes what they print to results.txt there, beside the programs in
// Android's form (cases.dex.txt, in base64), for the check checks/android-recorded.ts. `git diff` then shows whether Android gives what
// was recorded.
//
//   node test/android-original.ts 127.0.0.1:5555
//
// needs `java`, `javac`, `adb` and a device that runs Android 4.4.4 and that adb reaches by that name. The recording was made with
// Android-x86 4.4-r5, which android-x86.org built from Android's published source: android-x86-4.4-r5.iso, SHA-256
// d481150d8de1161e1a1d6f270e535b55fc2ecd94c43d9459c9cfe913e000f7c1, in QEMU, with its kernel and initrd.img
// taken out of it:
//
//   qemu-system-x86_64 -cpu max -m 2048 -smp 3 -cdrom android-x86-4.4-r5.iso -kernel kernel -initrd initrd.img \
//     -append "root=/dev/ram0 androidboot.hardware=android_x86 nomodeset vga=788 DPI=240 SRC= DATA=" -display none -vga std \
//     -netdev user,id=n,hostfwd=tcp:127.0.0.1:5555-:5555 -device e1000,netdev=n

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEX, FOLDER, hashes, PROGRAMS, startable } from '../checks/android-recorded.ts';
import { upstreams } from '../checks/android-library.ts';
import { sha256 } from '../src/sha256.ts';
import { nodeEnv } from './corpus.ts';
import { fileURLToPath } from 'node:url';

// Google's compiler from Java's class files to Android's form (BSD 3-Clause), run here and never stored.
const D8 = 'https://dl.google.com/android/maven2/com/android/tools/r8/8.3.37/r8-8.3.37.jar';
const D8_SHA256 = '59753e70a74f918389cc87f1b7d66b5c0862932559167425708ded159e3de439';

const [device] = process.argv.slice(2);
if (!device) throw new Error('which device? (as `adb devices` names it)');
const folder = fileURLToPath(new URL(`../${FOLDER}`, import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'ugm-android-'));
const env = { ...process.env };
delete env.JAVA_TOOL_OPTIONS;
delete env._JAVA_OPTIONS;
const run = (command: string, ...args: string[]): string => execFileSync(command, args, { env, encoding: 'latin1', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 26 });
const adb = (...args: string[]): string => run('adb', '-s', device, ...args);
try {
  const d8 = await nodeEnv.fetch(D8);
  if (sha256(d8) !== D8_SHA256) throw new Error('another D8 than the pinned one');
  writeFileSync(join(dir, 'd8.jar'), d8);
  // Android's own classes, for the compiler to know them by.
  const [framework, core] = await Promise.all((await upstreams(nodeEnv)).slice(0, 2).map((u) => nodeEnv.fetch(u.url)));
  writeFileSync(join(dir, 'framework.jar'), framework);
  writeFileSync(join(dir, 'core.jar'), core);
  mkdirSync(join(dir, 'classes'));
  const sources = readdirSync(folder).filter((f) => f.endsWith('.java')).sort().map((f) => join(folder, f));
  run('javac', '-nowarn', '-Xlint:none', '-source', '8', '-target', '8', '-bootclasspath', `${join(dir, 'core.jar')}:${join(dir, 'framework.jar')}`, '-d', join(dir, 'classes'), ...sources);
  const classes = readdirSync(join(dir, 'classes')).sort().map((f) => join(dir, 'classes', f));
  run('java', '-cp', join(dir, 'd8.jar'), 'com.android.tools.r8.D8', '--release', '--min-api', '19', '--no-desugaring', '--output', dir, ...classes);
  const dex = readFileSync(join(dir, 'classes.dex'));
  const there = '/data/local/tmp/ugm';
  if (adb('shell', 'getprop', 'ro.build.version.release').trim() !== '4.4.4') throw new Error('this device does not run Android 4.4.4');
  adb('shell', `mkdir -p ${there}/dalvik-cache`);
  let printed = '';
  for (const name of PROGRAMS) {
    writeFileSync(join(dir, 'cases.jar'), startable(dex, name));
    adb('push', join(dir, 'cases.jar'), `${there}/cases.jar`);
    const some = adb('shell', `ANDROID_DATA=${there} CLASSPATH=${there}/cases.jar app_process /system/bin ${name}`).replaceAll('\r', '');
    if (!some.endsWith('\nEND\n')) throw new Error(`${name} did not end:\n${some.slice(-2000)}`);
    printed += some;
  }
  adb('shell', `rm -r ${there}`);
  const cases = [...hashes(printed)];
  if (cases.length !== printed.split('\n').filter((l) => / [0-9a-f]{1,8}$/.test(l)).length) throw new Error('two cases have one name');
  writeFileSync(join(folder, 'results.txt'), cases.map(([name, hash]) => `${name} ${hash}\n`).join(''));
  writeFileSync(join(folder, `${DEX}.txt`), `${dex.toString('base64').replace(/.{1,160}/g, '$&\n')}`);
  console.log(`${cases.length} cases`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
