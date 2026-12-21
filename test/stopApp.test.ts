// stopApp must close the game even when it is alive but not on top (a background or launching game kept the old account logged in).
// FIXME: should use a test framework. Run: npx ts-node --transpile-only test/stopApp.test.ts
let failed = 0;
function check(name: string, ok: boolean, detail: string = '') {
  process.stdout.write((ok ? 'ok   ' : 'FAIL ') + name + ' ' + detail + '\n');
  if (!ok) {
    failed++;
  }
}

console.log = () => { /* quiet */ };
const g = global as any;
const pkg = 'com.example.game';
let alive = false;
let onTop = false;
let stops = 0;
let ignoredStops = 0; // this many force-stops have no effect
let slept = 0;
g.sleep = (ms: number) => { slept += ms; };
g.execute = (cmd: string) => {
  if (cmd.indexOf('dumpsys window') === 0) {
    return 'mCurrentFocus=Window{1 u0 ' + (onTop ? pkg + '/.Main}' : 'com.launcher/.Home}');
  }
  // Utils.stopApp runs two force-stop commands (old and new android), count it once
  if (cmd.indexOf('am force-stop ' + pkg) !== -1 && cmd.indexOf('ANDROID_DATA') === 0) {
    stops++;
    if (stops > ignoredStops) {
      alive = false;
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

process.exit(failed ? 1 : 0);
