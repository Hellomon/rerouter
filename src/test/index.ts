import { rerouter } from '../rerouter';
import { Page, RouteConfig, GroupPage, XYRGB } from '../struct';
import { Utils } from '../utils';

// Keep imports minimal to avoid pulling in test frameworks
// Use require to avoid needing Node types in the library build
declare var require: any;
// Allow referencing Node's global without pulling in @types/node
// eslint-disable-next-line @typescript-eslint/no-unused-vars
declare const global: any;
const fs = require('fs');
const path = require('path');
const Jimp = require('jimp');

/**
 * Install a Node/Jimp-compatible global.getImageColor for test usage.
 * Jimp always decodes as RGBA.
 */
function installJimpGetImageColor(): void {
  const g: any = (typeof global !== 'undefined' ? global : typeof window !== 'undefined' ? window : {}) as any;
  if (g) {
    g.getImageColor = (imageData: any, x: number, y: number): RGB => {
      if (x < 0 || y < 0 || x >= imageData.width || y >= imageData.height) {
        throw new Error('Coordinates are out of bounds.');
      }
      const idx = (imageData.width * y + x) * 4;
      const r = imageData.data[idx];
      const g = imageData.data[idx + 1];
      const b = imageData.data[idx + 2];
      return { r, g, b };
    };
  }
}

/**
 * Install mock Robotmon-specific global functions for test usage.
 * Only mocks the functions that are actually needed and not already provided.
 */
function installRobotmonGlobals(): void {
  const g: any = (typeof global !== 'undefined' ? global : typeof window !== 'undefined' ? window : {}) as any;
  if (g) {
    g.getStoragePath = (): string => '/tmp/test-storage';
  }
}

// Auto-install test globals when this module is imported
installJimpGetImageColor();
installRobotmonGlobals();

export type RouteImageFolderTestOptions = {
  // Caller should add all routes to the global rerouter instance inside this callback
  setupRoutes: () => void | Promise<void>;
  // Absolute path to a folder containing .png screenshots to validate
  screenshotsPath: string;
  // Screen rotation used for matching
  rotation?: 'horizontal' | 'vertical';
  // Print the DEBUG lines of the rerouter (how a page is matched: only of the routes with `debug: true`)
  debug?: boolean;
  // Where to write an aggregated error log; default /tmp/errorLog.txt, set null to disable writing
  writeErrorLogPath?: string | null;
  // Print per-image progress
  verbose?: boolean;
};

/**
 * Run a generic route-image folder test against current routes in rerouter.
 * Skips screenshots whose name ends with `.unrouted.png` when they have no corresponding route.
 * Throws when an unmarked screenshot has no route, when a named route exists
 * but does not match, when matches conflict, or when the filename doesn't match
 * the matched page/route.
 */
export function runRouteImageFolderTest(options: RouteImageFolderTestOptions): void {
  const { setupRoutes, screenshotsPath, rotation = 'horizontal', debug = false, writeErrorLogPath = '/tmp/errorLog.txt', verbose = true } = options;

  // Allow tests to re-run cleanly
  rerouter.reset();

  // Execute route setup (synchronously expected)
  setupRoutes();

  // after setupRoutes, which may set the logger of the script
  rerouter.rerouterConfig.logger.logLevel = debug ? 'DEBUG' : 'INFO';

  if (!fs.existsSync(screenshotsPath)) {
    throw new Error(`Screenshots directory does not exist: ${screenshotsPath}`);
  }

  const files = fs.readdirSync(screenshotsPath);
  const errorMessages: string[] = [];

  for (const file of files) {
    if (!file.endsWith('.png')) {
      if (verbose) {
        // original log style from legacy routeTest.ts
        console.log(`Skipping non-png file: ${file}`);
      }
      continue;
    }

    const imagePath = path.join(screenshotsPath, file);
    const type = 'image/png';
    const buffer = fs.readFileSync(imagePath);
    const imageData = (Jimp as any).decoders[type](buffer);

    // Access private method for testing purposes
    const matches: { matchedRoute: Required<RouteConfig>; matchedPages: Page[] }[] = (rerouter as any).findMatchedRouteImpl('', imageData, rotation);

    if (matches.length === 0) {
      handleNoMatches(file, errorMessages, imageData, verbose);
    } else if (matches.length === 1) {
      handleSingleMatch(file, matches[0], errorMessages, verbose);
    } else if (matches.length > 1) {
      handleMultipleMatches(file, matches, errorMessages, verbose);
    }
  }

  // Handle errors
  if (errorMessages.length > 0) {
    if (writeErrorLogPath) {
      try {
        fs.writeFileSync(writeErrorLogPath, errorMessages.join('\n'));
      } catch {}
    }
    throw new Error(`Errors encountered:\n${errorMessages.join('\n')}`);
  }
}

function isUnroutedScreenshot(fileNameWithoutExtension: string): boolean {
  const parts = fileNameWithoutExtension.split('.');
  return parts.length >= 2 && parts[parts.length - 1] === 'unrouted';
}

function handleNoMatches(file: string, errorMessages: string[], imageData: Image, verbose: boolean) {
  const fileNameWithoutExtension = path.basename(file, '.png');
  const fileNameWithOnlyFirstName = fileNameWithoutExtension.split('.')[0];
  const markedUnrouted = isUnroutedScreenshot(fileNameWithoutExtension);

  // Get all available routes to find expected match
  const availableRoutes = rerouter.getRoutes();
  let expectedPage: Page | null = null;
  let expectedRoutePath: string | null = null;

  for (const route of availableRoutes) {
    const routePathWithoutHeadSlash = (route.path || '').split('/')[1];

    // Check if route path matches filename
    if (routePathWithoutHeadSlash === fileNameWithOnlyFirstName) {
      expectedRoutePath = route.path;
      // Find the page by name
      if (route.match instanceof Page) {
        expectedPage = route.match;
      } else if (route.match instanceof GroupPage) {
        expectedPage = route.match.pages.find(page => page.name === fileNameWithOnlyFirstName) || null;
      }
      break;
    }

    // Check if this route has a GroupPage with pages matching the filename
    if (route.match instanceof GroupPage) {
      const matchingPage = route.match.pages.find(page => page.name === fileNameWithOnlyFirstName);
      if (matchingPage) {
        expectedPage = matchingPage;
        expectedRoutePath = route.path;
        break;
      }
    }
  }

  let message = `No route matches image ${file} (expected: ${fileNameWithOnlyFirstName})`;
  if (expectedRoutePath) {
    message += ` - should match route ${expectedRoutePath}`;

    // In verbose mode, show pixel differences for the expected page
    if (verbose && expectedPage) {
      const pixelDiffs = checkPixelDifferences(expectedPage, imageData);
      if (pixelDiffs.length > 0) {
        message += `\n  Pixel differences:`;
        pixelDiffs.forEach(diff => {
          message +=
            `\n    Point[${diff.index}] mismatch: score: ${diff.score.toFixed(3)}, thres: ${diff.thres}` +
            `\n      expect: ${Utils.formatXYRGB(diff.expected)}` +
            `\n      got:    ${Utils.formatXYRGB(diff.actual)}`;
        });
      }
    }

    errorMessages.push(message);
    return;
  }

  if (markedUnrouted) {
    if (verbose) {
      console.log(`Skipping unrouted screenshot: ${file}`);
    }
    return;
  }

  errorMessages.push(message);
}

function checkPixelDifferences(page: Page, imageData: Image): Array<{ index: number; expected: XYRGB; actual: XYRGB; score: number; thres: number }> {
  const diffs: Array<{ index: number; expected: XYRGB; actual: XYRGB; score: number; thres: number }> = [];
  const defaultThres = (rerouter as any).defaultConfig.PageThres;
  const pageThres = page.thres;

  for (let i = 0; i < page.points.length; i++) {
    const point = page.points[i];
    const thres = point.thres ?? pageThres ?? defaultThres;
    const shouldMatch = point.match ?? true;
    const color = getImageColor(imageData, point.x, point.y);
    const score = Utils.identityColor(point, color);
    const isPointColorMatch = score >= thres === shouldMatch;

    if (!isPointColorMatch) {
      diffs.push({
        index: i,
        expected: point,
        actual: { ...color, x: point.x, y: point.y },
        score,
        thres,
      });
    }
  }

  return diffs;
}

function validateFileNameMatch(file: string, matchedRoute: RouteConfig, matchedPages: Page[]): { isValid: boolean; fileNameWithOnlyFirstName: string } {
  const fileNameWithoutExtension = path.basename(file, '.png');
  const fileNameWithOnlyFirstName = fileNameWithoutExtension.split('.')[0];
  const routePathWithoutHeadSlash = (matchedRoute.path || '').split('/')[1];
  const isExactMatchPageName = matchedPages.some(page => page.name === fileNameWithOnlyFirstName);
  const isExactMatchRoutePath = routePathWithoutHeadSlash === fileNameWithOnlyFirstName;

  return {
    isValid: isExactMatchPageName || isExactMatchRoutePath,
    fileNameWithOnlyFirstName,
  };
}

function handleSingleMatch(file: string, match: { matchedRoute: RouteConfig; matchedPages: Page[] }, errorMessages: string[], verbose: boolean) {
  const matchedRoute: RouteConfig = match.matchedRoute;
  const matchedPages: Page[] = match.matchedPages;

  const validation = validateFileNameMatch(file, matchedRoute, matchedPages);

  if (validation.isValid) {
    if (verbose) {
      console.log(
        `Exact match found for file: ${file} with the pages [${matchedPages
          .map(function (p) {
            return p.name;
          })
          .join(', ')}] in route ${matchedRoute.path}`
      );
    }
    return;
  }

  const totalPages = matchedRoute.match && 'pages' in matchedRoute.match ? matchedRoute.match.pages.length : 1;
  errorMessages.push(
    `Mismatch: Image file ${file} (expected: ${validation.fileNameWithOnlyFirstName}) matched route ${matchedRoute.path} but only found pages [${matchedPages
      .map(page => page.name)
      .join(', ')}]. Route has ${totalPages} total pages.`
  );
}

function handleMultipleMatches(
  file: string,
  matches: { matchedRoute: Required<RouteConfig>; matchedPages: Page[] }[],
  errorMessages: string[],
  verbose: boolean
) {
  const highToLow = matches.sort((a, b) => b.matchedRoute.priority - a.matchedRoute.priority);
  if (highToLow[0].matchedRoute.priority > highToLow[1].matchedRoute.priority) {
    // Apply the same naming check as handleSingleMatch
    const matchedRoute: RouteConfig = highToLow[0].matchedRoute;
    const matchedPages: Page[] = highToLow[0].matchedPages;

    const validation = validateFileNameMatch(file, matchedRoute, matchedPages);

    if (validation.isValid) {
      if (verbose) {
        console.log(
          `Priority match found for file: ${file} with the highest route ${matchedRoute.path} and pages [${matchedPages
            .map(function (p) {
              return p.name;
            })
            .join(', ')}]`
        );
      }
      return;
    }

    const totalPages = matchedRoute.match && 'pages' in matchedRoute.match ? matchedRoute.match.pages.length : 1;
    errorMessages.push(
      `Mismatch: Image file ${file} (expected: ${validation.fileNameWithOnlyFirstName}) matched highest priority route ${
        matchedRoute.path
      } but only found pages [${matchedPages.map(page => page.name).join(', ')}]. Route has ${totalPages} total pages.`
    );
    return;
  }

  const conflictingMatches: string[] = [];

  for (let i = 0; i < highToLow.length; i++) {
    if (highToLow[i].matchedRoute.priority === highToLow[0].matchedRoute.priority) {
      const route = highToLow[i].matchedRoute;
      const pages = highToLow[i].matchedPages;
      conflictingMatches.push(`${route.path} [${pages.map(p => p.name).join(', ')}]`);
    } else {
      break;
    }
  }
  errorMessages.push(`Multiple routes match image ${file}: ${conflictingMatches.join(' vs ')} (all priority ${highToLow[0].matchedRoute.priority})`);
}
