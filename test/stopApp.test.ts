// stopApp must close the game even when it is alive but not on top (a background or launching game kept the old account logged in).
// FIXME: should use a test framework. Run: npx ts-node --transpile-only test/stopApp.test.ts
let failed = 0;
function check(name: string, ok: boolean, detail: string = '') {
  process.stdout.write((ok ? 'ok   ' : 'FAIL ') + name + ' ' + detail + '\n');
  if (!ok) {
    failed++;
  }
}

const printed: string[] = [];
console.log = (...args: any[]) => { printed.push(args.join(' ')); };
const g = global as any;
const pkg = 'com.example.game';
let alive = false;
let onTop = false;
let stops = 0;
let ignoredStops = 0; // this many force-stops have no effect
let slept = 0;
let hasPidof = true;
let hideOnStop = false; // a force-stop that fails only sends the app to the background
g.sleep = (ms: number) => { slept += ms; };
g.execute = (cmd: string) => {
  if (cmd.indexOf('dumpsys window') === 0) {
    return 'mCurrentFocus=Window{1 u0 ' + (onTop ? pkg + '/.Main}' : 'com.launcher/.Home}');
  }
  if (cmd === 'pidof ' + pkg) {
    return !hasPidof ? 'sh: pidof: not found: exit status 127' : alive ? '20701 20725 20733\n' : 'exit status 1';
  }
  // Utils.stopApp runs two force-stop commands (old and new android), count it once
  if (cmd.indexOf('am force-stop ' + pkg) !== -1 && cmd.indexOf('ANDROID_DATA') === 0) {
    stops++;
    if (stops > ignoredStops) {
      alive = false;
      onTop = false;
    } else if (hideOnStop) {
      onTop = false;
    }
  }
  return '';
};
const { rerouter } = require('../src/rerouter');
const r = rerouter as any;
r.rerouterConfig.packageName = pkg;

function run(isAlive: boolean, isOnTop: boolean, ignored: number, maxRetries?: number) {
  alive = isAlive;
  onTop = isOnTop;
  ignoredStops = ignored;
  stops = 0;
  slept = 0;
  printed.length = 0;
  r.stopApp(maxRetries);
}

run(true, false, 0);
check('alive in the background: it is closed', !alive && stops === 1, `stops ${stops}`);
run(true, false, 0, -1);
check('alive in the background, infinite retry: it is closed', !alive && stops === 1, `stops ${stops}`);
run(true, true, 0);
check('on top: closed with one force-stop', !alive && stops === 1 && slept === 3000, `stops ${stops} slept ${slept}`);
run(true, true, 2, -1);
check('infinite retry goes on until it is closed', !alive && stops === 3, `stops ${stops}`);
run(true, true, 99);
check('gives up after maxRetries', alive && stops === 3, `stops ${stops}`);
run(false, false, 0);
check('not running: one harmless force-stop', stops === 1 && slept === 3000, `stops ${stops} slept ${slept}`);

hideOnStop = true;
run(true, true, 1);
check('the first force-stop fails and the app goes to the background: stopped again', !alive && stops === 2, `stops ${stops}`);
run(true, true, 6, -1);
check('the same with infinite retry', !alive && stops === 7, `stops ${stops}`);
run(true, false, 99);
const says = (text: string) => printed.some(l => l.indexOf(text) !== -1);
check('cannot be closed: a warning, not done', alive && stops === 3 && says('still running after 3 attempts') && !says('stopApp: done'), printed.join(' | '));
run(true, true, 0);
check('closed: done', says('stopApp: done') && !says('still running'), printed.join(' | '));

hideOnStop = false;
hasPidof = false;
run(true, true, 2, -1);
check('no pidof on the device: falls back to the app on top', !alive && stops === 3, `stops ${stops}`);

process.exit(failed ? 1 : 0);
