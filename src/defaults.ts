import type { ConfigValue, RerouterConfig, ScreenConfig, RouteConfig, Page, ConflictRoutesHandler } from './struct';
import { rerouterLog } from './overrides';

// NOTE: we should not use this config, but use rerouter.rerouterConfig instead
export const DEFAULT_REROUTER_CONFIG: RerouterConfig = {
  packageName: '',
  taskDelay: 2000,
  startAppDelay: 6000,
  autoLaunchApp: true,
  inAppExtraPackageNames: [],
  instanceId: '',
  deviceId: '',
  strictMode: false,
  checkFrozenScreen: true,
  debugSlackUrl: '',
  oddRules: { unknownSec: 15, frozenSec: 60, noEffectActions: 10, noEffectStillSec: 15, loopCount: 3, unknownStillSec: 10, movingUnknownSec: 600 },
  eventLog: false,
  logger: {
    overrideGlobalConsole: false,
    timezoneOffsetHour: 8,
    logLevel: 'INFO',
  },
  conflictRoutesHandler: undefined,
  saveImageRoot: '/data/media/0/Downloads/', // redroid default download folder
  saveMatchedScreen: false,
};

// NOTE: we should not use this config, but use rerouter.screenConfig instead
export const DEFAULT_SCREEN_CONFIG: ScreenConfig = {
  devWidth: 640,
  devHeight: 360,
  deviceWidth: 0,
  deviceHeight: 0,
  screenWidth: 0,
  screenHeight: 0,
  screenOffsetX: 0,
  screenOffsetY: 0,
  actionDuring: 100,
  rotation: 'horizontal',
  logScreenshotLastTime: 0,
  logScreenshotMinIntervalInSec: 10,
  logScreenshotMaxFiles: 100,
  logScreenshotLastCleanupTime: 0,
  logScreenshotCleanupIntervalInSec: 600,
  logScreenshotMaxDays: -1, // -1 to disable date-based cleanup and folder organization
  logScreenshotFolder: '',
  logScreenshotThumbnail: true,
  logScreenshotThumbnailSize: 160, // the long side in pixels: 160 is 160x90 of a 16:9 screen (about 3 KB), 240 is 240x135 (about 5 to 7 KB, the text on the screen is nearly readable)
  logScreenshotThumbnailQuality: 60,
  trackStillScreen: false,
  stillScreenScore: 0.999, // what checkScreenFrozen uses
  stuckScreenshot: false,
  stuckAfterSec: 15,
  stuckScreenshotMaxFiles: 300,
  stuckScreenshotMaxDays: 14,
  stuckStayAfterSec: 60,
  stuckRepeatEntries: 3,
  stuckRepeatAfterSec: 5,
  stuckSameScore: 0.99,
};

// NOTE: we should not use this config, but use rerouter.configValue instead
export const DEFAULT_CONFIG_VALUE: ConfigValue = {
  PageThres: 0.9,
  GroupPageThres: 0.9,
  RouteConfigShouldMatchTimes: 1,
  RouteConfigShouldMatchDuring: 0,
  RouteConfigBeforeActionDelay: 250,
  RouteConfigAfterActionDelay: 250,
  RouteConfigPriority: 1,
  RouteConfigDebug: false,
  TaskConfigMaxTaskRunTimes: 1,
  TaskConfigMaxTaskDuring: 0,
  TaskConfigMinRoundInterval: 0,
  TaskConfigAutoStop: false,
  TaskConfigFindRouteDelay: 2000,
};

// NOTE: we should not use this function, but use rerouter.rerouterConfig.conflictRoutesHandler instead
export const defaultHandleConflictRoutes: ConflictRoutesHandler = ({ isStrictMode, taskName, finishRound }): Error | undefined => {
  if (isStrictMode) {
    return new Error(`conflict detected, task: ${taskName}`);
  }
  rerouterLog.info(`try handle conflict`);
  finishRound(true);
  keycode('BACK', DEFAULT_SCREEN_CONFIG.actionDuring);
};
