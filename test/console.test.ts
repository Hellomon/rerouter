// The log of the rerouter follows logger.logLevel, with the global console overridden or not.
// FIXME: should use a test framework. Run: npx ts-node --transpile-only test/console.test.ts
let failed = 0;
function check(name: string, ok: boolean, detail: string = '') {
  process.stdout.write((ok ? 'ok   ' : 'FAIL ') + name + ' ' + detail + '\n');
  if (!ok) {
    failed++;
  }
}

let printed: string[] = [];
const g = global as any;
// put the recorder there before the module is loaded: it keeps the console.log it finds. Every line has to come through console.log
console.log = (...args: any[]) => { printed.push(args.join(' ')); };
for (const name of ['error', 'warn', 'info', 'debug', 'trace']) {
  (console as any)[name] = (...args: any[]) => { printed.push('NOT console.log: ' + args.join(' ')); };
}
g.sleep = () => {};
g.execute = () => '';
g.getStoragePath = () => '/tmp';
g.getScreenSize = () => ({ width: 640, height: 360 });
g.getImageColor = () => ({ r: 1, g: 2, b: 3 });

const { rerouter } = require('../src/rerouter');
const { overrideConsole } = require('../src/overrides');
const { defaultHandleConflictRoutes, DEFAULT_REROUTER_CONFIG } = require('../src/defaults');
const { Page } = require('../src/struct');
const r = rerouter as any;

function lines(action: () => void): string[] {
  printed = [];
  action();
  return printed;
}
const page = (name: string) => new Page(name, [{ x: 1, y: 1, r: 1, g: 2, b: 3 }]);
const routeOf = (debug: boolean) => r.wrapRouteConfigWithDefault({ path: '/home', match: page('home'), action: 'goNext', debug, beforeActionDelay: 0, afterActionDelay: 0 });
const match = (debug: boolean) => lines(() => r.isMatchRouteImpl({}, 'horizontal', routeOf(debug), 'aTask'));
const step = () => lines(() => r.doActionForRoute({ task: { name: 'aTask' }, matchTimes: 1, matchDuring: 5 }, {}, { ...routeOf(false), action: () => {} }, [page('home')], () => {}));

check('the default level is INFO', DEFAULT_REROUTER_CONFIG.logger.logLevel === 'INFO');

// not overridden
r.rerouterConfig.logger.logLevel = 'INFO';
let got = step();
check('the line of a step has the route, the task and the pages', got[0] === '[Rerouter][INFO] handleMatchedRoute: /home, task: aTask, pages: [home], times: 1, during: 5', got[0]);
check('no DEBUG line at INFO, even of a route with debug', match(true).length === 0);
r.rerouterConfig.logger.logLevel = 'DEBUG';
check('a route with debug tells how it is matched at DEBUG', match(true).some(l => l.indexOf('[Rerouter][DEBUG] checkMatchPage[home]') === 0), printed.join(' | '));
check('a route without debug does not, at any level', match(false).length === 0);

r.rerouterConfig.logger.logLevel = 'ERROR';
check('nothing of a step at ERROR', step().length === 0, printed.join(' | '));
const conflict = () => lines(() => defaultHandleConflictRoutes({ isStrictMode: false, taskName: 'aTask', finishRound: () => {} } as any));
g.keycode = () => {};
check('the default conflict handler is quiet at ERROR', conflict().length === 0);
r.rerouterConfig.logger.logLevel = 'INFO';
check('and tells at INFO', conflict()[0] === '[Rerouter][INFO] try handle conflict', printed[0]);

// what is called before start() follows the level of the config
r.rerouterConfig.logger = { overrideGlobalConsole: true, timezoneOffsetHour: 8, logLevel: 'DEBUG' };
check('before start(): isPageMatchImage tells how it is matched at DEBUG', lines(() => rerouter.isPageMatchImage(page('home'), {} as any)).some(l => l.indexOf('[Rerouter][DEBUG] checkMatchPage[home]') === 0), printed.join(' | '));
r.rerouterConfig.logger.logLevel = 'INFO';
check('before start(): and does not at INFO', lines(() => rerouter.isPageMatchImage(page('home'), {} as any)).length === 0);
rerouter.reset();
r.rerouterConfig.logger.logLevel = 'ERROR';
check('start() without tasks is quiet at ERROR', lines(() => rerouter.start('com.example.game')).length === 0, printed.join(' | '));

// start() without tasks: the console of the script stays as it was
const scriptLog = console.log;
rerouter.reset();
r.rerouterConfig.logger = { overrideGlobalConsole: true, timezoneOffsetHour: 8, logLevel: 'INFO' };
got = lines(() => rerouter.start('com.example.game'));
check('start() without tasks warns', got.length === 1 && got[0].indexOf('[Rerouter][WARN] Rerouter start failed') === 0, got.join(' | '));
check('and does not leave the console overridden', console.log === scriptLog && !(console as any)._override);

// overridden
r.rerouterConfig.logger.logLevel = 'INFO';
overrideConsole.doOverrideGlobalConsole(true);
got = step();
check('overridden: the step has the time and the level', got.length === 1 && /^\[[^\]]+\]\[INFO\] \[Rerouter\] handleMatchedRoute: \/home, task: aTask, /.test(got[0]), got.join(' | '));
got = lines(() => { console.log('script'); console.debug('hidden'); console.warn('careful'); });
check('overridden: console.log is shown at INFO, console.debug is not', got.length === 2 && /\]\[INFO\] script$/.test(got[0]) && /\]\[WARN\] careful$/.test(got[1]), got.join(' | '));
const long = new Array(1500).join('x');
got = lines(() => r.handleConflictRoutes(long, {}, [], () => {}));
check('overridden: a warning is one [WARN] [Rerouter] line and is not cut', /\]\[WARN\] \[Rerouter\] a route conflict/.test(got[0]) && got[0].length > 1500, got[0].substring(0, 80));
overrideConsole.doOverrideGlobalConsole(false);

if (failed > 0) {
  process.stdout.write(failed + ' failed\n');
  process.exit(1);
}
process.stdout.write('all ok\n');
