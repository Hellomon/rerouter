import '../index';
import { rerouter } from '../src/rerouter';
import { Icon } from '../src/struct';
import { overrideConsole } from '../src/overrides';

// findIcon / findIcons with a device that is made up: an image is { w, h, hits }, findImages gives the corners in `hits` that are in it.
// The things that otto does not have are taken away (see otto.test.ts).
// FIXME: should use a test framework. Run: npx ts-node --transpile-only test/icon.test.ts
let failed = 0;
function check(name: string, actual: any, expected: any) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  process.stdout.write((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' got ' + JSON.stringify(actual) + ', expected ' + JSON.stringify(expected)) + '\n');
  if (!ok) {
    failed++;
  }
}

type Corner = { x: number; y: number; score: number };
const g = global as any;
let corners: Corner[] = [];
let alive: any[] = []; // the images that were made and not released
let loads = 0;
let searches: any[] = [];
let badRelease = 0;
const make = (image: any) => { alive.push(image); return image; };

g.getImageFromBase64 = () => { loads++; return make({ kind: 'icon', w: 20, h: 10 }); };
g.getImageSize = (i: any) => ({ width: i.w, height: i.h });
g.getScreenshotModify = () => make({ kind: 'shot', w: 360, h: 640, ox: 0, oy: 0 });
g.cropImage = (i: any, x: number, y: number, w: number, h: number) => make({ kind: 'crop', w, h, ox: x, oy: y });
g.releaseImage = (i: any) => {
  if (alive.indexOf(i) === -1) { badRelease++; }
  alive = alive.filter(a => a !== i);
};
const inside = (s: any) => corners
  .filter(c => c.x >= s.ox && c.y >= s.oy && c.x + 20 <= s.ox + s.w && c.y + 10 <= s.oy + s.h)
  .map(c => ({ x: c.x - s.ox, y: c.y - s.oy, score: c.score }));
g.findImages = (s: any, t: any, thres: number, max: number) => {
  searches.push({ w: s.w, h: s.h, thres, max });
  if (alive.indexOf(t) === -1) { throw new Error('search with a released picture'); }
  const out: any = {};
  inside(s).filter(c => c.score >= thres).slice(0, max).forEach((c, i) => { out[i] = c; });
  return out;
};
g.findImage = (s: any) => inside(s).sort((a, b) => b.score - a.score)[0] || { x: 0, y: 0, score: 0 };
g.getScreenSize = () => ({ width: 360, height: 640 });
g.sleep = () => undefined;
g.execute = () => '';

const saved = { Set: g.Set, Map: g.Map, from: Array.from };
const realLog = console.log;
let lines: string[] = [];
try {
  g.Set = undefined;
  g.Map = undefined;
  (Array as any).from = undefined;
  console.log = (...args: any[]) => { lines.push(args.join(' ')); };

  rerouter.debug = false;
  rerouter.screenConfig.devWidth = 360;
  rerouter.screenConfig.devHeight = 640;
  const screen = { kind: 'route', w: 360, h: 640, ox: 0, oy: 0 };
  const xy = (h: any) => h && [h.x, h.y, h.score];
  const icon = new Icon('gift', 'abc');

  corners = [{ x: 100, y: 200, score: 0.92 }, { x: 50, y: 60, score: 0.99 }, { x: 10, y: 10, score: 0.5 }];
  check('the best one, its middle', xy(rerouter.findIcon(icon, { image: screen })), [60, 65, 0.99]);
  check('all of them, the best first, not the one under the threshold', rerouter.findIcons(icon, { image: screen }).map(xy), [[60, 65, 0.99], [110, 205, 0.92]]);
  check('the picture is loaded once', loads, 1);
  check('tap is the middle without a tapOffset', rerouter.findIcon(icon, { image: screen })!.tap, { x: 60, y: 65 });
  check('the hit says which icon it is', rerouter.findIcon(icon, { image: screen })!.icon === icon, true);

  const board = new Icon('board', 'abc');
  board.tapOffset = { x: 28, y: -10 };
  const hit = rerouter.findIcon(board, { image: screen })!;
  check('tapOffset moves the tap and not the middle', [hit.x, hit.y, hit.tap], [60, 65, { x: 88, y: 55 }]);

  check('a rect: only what is in it, in the coordinates of the screen', rerouter.findIcons(icon, { image: screen, rect: { x: 90, y: 190, w: 60, h: 40 } }).map(xy), [[110, 205, 0.92]]);
  searches = [];
  check('a rect over the edge is cut', rerouter.findIcons(icon, { image: screen, rect: { x: -20, y: 150, w: 500, h: 900 } }).map(xy), [[110, 205, 0.92]]);
  check('and that is what is searched', [searches[0].w, searches[0].h], [360, 490]);
  searches = [];
  check('a rect outside the screen has nothing', rerouter.findIcons(icon, { image: screen, rect: { x: 400, y: 0, w: 50, h: 50 } }), []);
  check('nor one that the picture does not fit into', rerouter.findIcons(icon, { image: screen, rect: { x: 100, y: 200, w: 15, h: 40 } }), []);
  check('and neither asks the device', searches.length, 0);

  check('thres of the call', rerouter.findIcons(icon, { image: screen, thres: 0.95 }).map(xy), [[60, 65, 0.99]]);
  rerouter.findIcons(icon, { image: screen, max: 3 });
  check('max of the call', searches[searches.length - 1].max, 3);

  corners = [{ x: 100, y: 200, score: 0.91 }, { x: 102, y: 201, score: 0.97 }, { x: 125, y: 200, score: 0.93 }];
  check('neighbours are one hit, the next icon in the row is another', rerouter.findIcons(icon, { image: screen }).map(xy), [[112, 206, 0.97], [135, 205, 0.93]]);

  check('the image that was given is not released, the crops are', [badRelease, alive.map(a => a.kind)], [0, ['icon', 'icon']]);
  rerouter.findIcon(icon);
  check('the screenshot that was taken is released', alive.map(a => a.kind), ['icon', 'icon']);
  const realFind = g.findImages;
  g.findImages = () => { throw new Error('device'); };
  let threw = false;
  try { rerouter.findIcon(icon, { rect: { x: 0, y: 0, w: 100, h: 100 } }); } catch (e) { threw = true; }
  g.findImages = realFind;
  check('also when the search fails', [threw, alive.map(a => a.kind)], [true, ['icon', 'icon']]);

  corners = [{ x: 100, y: 200, score: 0.88 }];
  lines = [];
  check('not found is undefined', rerouter.findIcon(icon, { image: screen }) === undefined, true);
  check('and says nothing', lines.length, 0);
  rerouter.debug = true;
  rerouter.findIcon(icon, { image: screen });
  check('nor with debug, when the level is INFO', lines.length, 0);
  overrideConsole.setLogLevel('DEBUG');
  rerouter.findIcon(icon, { image: screen });
  overrideConsole.setLogLevel('INFO');
  rerouter.debug = false;
  check('with debug it says the best score', lines.length === 1 && /no gift, best score 0\.880 \(thres 0\.9\)/.test(lines[0]), true);

  check('an icon without a picture is nowhere', rerouter.findIcons(new Icon('empty', ''), { image: screen }), []);

  // the pictures are released when the script stops, also after a reset, and loaded again after it
  corners = [{ x: 50, y: 60, score: 0.99 }];
  rerouter.reset();
  rerouter.debug = false;
  rerouter.rerouterConfig.logger.overrideGlobalConsole = false;
  let during: any;
  rerouter.addTask({
    name: 't',
    maxTaskRunTimes: 1,
    beforeTask: () => {
      const before = loads;
      rerouter.stop();
      during = [xy(rerouter.findIcon(icon, { image: screen })), loads - before];
      return 'skipRouteLoop';
    },
  });
  rerouter.start('com.example');
  check('an icon can still be searched after stop() in the action', during, [[60, 65, 0.99], 0]);
  check('nothing is left when the loop has ended', [alive.length, badRelease, icon.image === undefined], [0, 0, true]);
  const before = loads;
  check('the next search loads the picture again', [xy(rerouter.findIcon(icon, { image: screen })), loads - before], [[60, 65, 0.99], 1]);
  icon.releaseImage();
  icon.releaseImage();
  check('releasing twice releases once', badRelease, 0);

  g.findImages = undefined;
  delete g.findImages;
  check('on a computer without the device nothing is found', rerouter.findIcons(icon, { image: screen }), []);
} finally {
  g.Set = saved.Set;
  g.Map = saved.Map;
  (Array as any).from = saved.from;
  console.log = realLog;
}
if (failed > 0) {
  process.stdout.write(failed + ' failed\n');
  process.exit(1);
}
process.stdout.write('all ok\n');
