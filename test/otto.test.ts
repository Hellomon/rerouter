import { Utils } from '../src/utils';

// The scripts run in the otto interpreter: ES5 only, no Set, no Map, no Array.from. Node has them, so a test that runs in Node would never notice code that needs them
// (the cleanup of the image log used `new Set`, threw in otto at every call, only warned, and deleted nothing for 20 days: 130 000 files on a device).
// This test takes those things away before it runs the cleanup, the way otto is.
// FIXME: should use a test framework. Run: npx ts-node --transpile-only test/otto.test.ts
let failed = 0;
function check(name: string, ok: boolean, detail: string = '') {
  process.stdout.write((ok ? 'ok   ' : 'FAIL ') + name + ' ' + detail + '\n');
  if (!ok) {
    failed++;
  }
}

const g = global as any;
const shell: string[] = [];
let lsAnswer = '';
g.execute = (cmd: string) => { shell.push(cmd); return cmd.indexOf('ls -t1') === 0 ? lsAnswer : ''; };

const realSet = g.Set;
const realMap = g.Map;
const realArrayFrom = Array.from;
const warned: string[] = [];
const realLog = console.log;
const isWarning = (l: string): boolean => l.startsWith('[Rerouter][WARN] '); // the rerouter writes its warnings through console.log
console.log = (...args: any[]) => { const l = args.join(' '); if (isWarning(l)) { warned.push(l); } };
try {
  g.Set = undefined;
  g.Map = undefined;
  (Array as any).from = undefined;

  const pair = (t: string) => ['2026-10-31T' + t + '_log.png', '2026-10-31T' + t + '_log.jpg'];
  const names = pair('10.00.50').concat(pair('10.00.40'), pair('10.00.30'), pair('10.00.20'), pair('10.00.10'));
  shell.length = 0;
  warned.length = 0;
  lsAnswer = names.join('\n');
  Utils.removeOldestFilesIfExceedsLimit('dev1', 3, -1, '/data/media/0/Downloads/');
  const removal = shell.filter(c => c.indexOf('rm ') === 0).join(' ');
  check('without Set, Map and Array.from the cleanup does not fail', warned.length === 0, warned.join(' | '));
  check('and it deletes the 2 oldest pictures with their thumbnails', /10\.00\.20_log\.png/.test(removal) && /10\.00\.20_log\.jpg/.test(removal) && /10\.00\.10_log\.png/.test(removal) && /10\.00\.10_log\.jpg/.test(removal), removal);
  check('and keeps the 3 newest with their thumbnails', !/10\.00\.(50|40|30)_log/.test(removal), removal);
} finally {
  g.Set = realSet;
  g.Map = realMap;
  (Array as any).from = realArrayFrom;
  console.log = realLog;
}
if (failed > 0) {
  process.stdout.write(failed + ' failed\n');
  process.exit(1);
}
process.stdout.write('all ok\n');
