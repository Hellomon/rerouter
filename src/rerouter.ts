import {
  RerouterConfig,
  RouteConfig,
  ScreenConfig,
  TaskConfig,
  Task,
  RouteContext,
  Page,
  GroupPage,
  ConfigValue,
  GameStatus,
  EventName,
  XY,
  Icon,
  IconHit,
  FindIconOptions,
} from './struct';
import { findIconsInImage, releaseLoadedIcons } from './icon';
import { Screen } from './screen';
import { Utils } from './utils';
import { updateGameStatus as xrUpdateGameStatus, sendActivityLog as xrSendActivityLog, sendLog as xrSendLog } from './xr';

import { overrideConsole, isEnable } from './overrides';
import { console } from './console';
import { setEventRouteProvider, setEventTaskProvider, writeEvent } from './eventLog';
import { DEFAULT_REROUTER_CONFIG, DEFAULT_SCREEN_CONFIG, DEFAULT_CONFIG_VALUE, defaultHandleConflictRoutes } from './defaults';

import 'core-js/es/object/assign';
import 'core-js/es/array/find-index';

// singleton class
export class Rerouter {
  public defaultConfig: ConfigValue = DEFAULT_CONFIG_VALUE;
  public rerouterConfig: RerouterConfig = DEFAULT_REROUTER_CONFIG;
  public screenConfig: ScreenConfig = DEFAULT_SCREEN_CONFIG;
  public screen: Screen = new Screen(this.screenConfig);

  private running: boolean = false;
  private routeConflictRecord: number[] = [];
  private routes: Required<RouteConfig>[] = [];
  private tasks: Required<Task>[] = [];
  private routeContext: RouteContext | null = null;
  /** The name of the task that runs now, for the `SCR` lines of the still-screen log; with none, the task of the last route loop. */
  public taskNameProvider: (() => string) | undefined = undefined;
  private unknownEntries: { [route: string]: number } = {}; // in this round of the task: how many times the unknown screen was entered from each route
  private stayActions = 0; // while the same route stays: how many times its action was called, and how long they took (script code)
  private stayActionMs = 0;
  private transitions: { [way: string]: number } = {}; // in this round of the task: how many times each way from a route to another was walked
  private unknownStillMax = 0; // in the unknown stretch that is going on: the longest the screen has not changed (needs trackStillScreen)
  private unknownTracked = false;
  private oddUnknownTold = false; // the stretch of unknown screen that is going on was told as odd already
  private oddMovingTold = false; // and as a screen that keeps changing for a long time
  private stayStage = 0; // the same for a route that matches and stays (checkStay)
  private pinStage = 0; // how many of the moments of an unknown stretch (stuckAfterSec and 4, 20, 60, 240 times that) have kept the screen; a route that matches starts again
  private lastRealPath = ''; // the last route that matched, kept over the unknown steps after it (context.lastMatchedPath is '' from the second of them)
  private unknownRouteAction: ((context: RouteContext, image: Image, finishRound: (exitTask?: boolean) => void) => void) | null = null;
  private beforeStartAppRouteAction: ((context: RouteContext, finishRound: (exitTask?: boolean) => void) => void) | null = null;
  private afterStartAppRouteAction: ((context: RouteContext, finishRound: (exitTask?: boolean) => void) => void) | null = null;
  private globalBeforeRouteAction: ((context: RouteContext, image: Image, matched: Page[]) => void) | null = null;
  private globalAfterRouteAction: ((context: RouteContext, image: Image, matched: Page[]) => void) | null = null;
  private globalBeforeTaskAction: ((task: Task) => void | 'skipRouteLoop') | null = null;
  private globalAfterTaskAction: ((task: Task) => void) | null = null;

  /** Current route match context, set while handling a matched route action. */
  private activeMatch: Page | GroupPage | null = null;
  private activeMatchedPages: Page[] = [];

  private localGameStatus: GameStatus | null = null;
  private cloudGameStatus: GameStatus | null = null;

  // for screen frozen detection
  private lastScreenshotImage: any | null = null;
  private lastCheckScreenFrozenTime: number = 0;
  private screenFrozenTimes: number = 0;

  private static instance: Rerouter | undefined;

  private constructor() {}

  public static getInstance(): Rerouter {
    if (Rerouter.instance === undefined) {
      Rerouter.instance = new Rerouter();
    }
    return Rerouter.instance;
  }

  public reset(): void {
    // NOTE: this is an another way that resets Rerouter, just leaving here for memory
    // rerouterContainer.instance = new Rerouter();
    // @ts-ignore included 'core-js/es/object/assign'
    Object.assign(this, new Rerouter());
    this.debug = true; // not a field, Object.assign does not reset it
  }

  /** false hides the DEBUG lines of the rerouter whatever logger.logLevel is */
  public get debug(): boolean {
    return console.debugEnabled;
  }
  public set debug(enabled: boolean) {
    console.debugEnabled = enabled;
  }

  /**
   * Recalculate some value like device width or height in screenConfig
   */
  private init(): void {
    overrideConsole.setLogLevel(this.rerouterConfig.logger.logLevel);
    overrideConsole.setTimezoneOffsetHour(this.rerouterConfig.logger.timezoneOffsetHour);
    overrideConsole.doOverrideGlobalConsole(this.rerouterConfig.logger.overrideGlobalConsole);

    // sort routes by priority
    this.routes.sort((a, b) => b.priority - a.priority);
    // check and calculate screen config
    const deviceWH = getScreenSize();
    const max = Math.max(deviceWH.width, deviceWH.height);
    const min = Math.min(deviceWH.width, deviceWH.height);
    const dWidth = this.screenConfig.rotation === 'horizontal' ? max : min;
    const dHeight = this.screenConfig.rotation === 'vertical' ? max : min;
    this.screenConfig.deviceWidth = this.screenConfig.deviceWidth || dWidth;
    this.screenConfig.deviceHeight = this.screenConfig.deviceHeight || dHeight;
    this.screenConfig.screenWidth = this.screenConfig.screenWidth || dWidth;
    this.screenConfig.screenHeight = this.screenConfig.screenHeight || dHeight;
    console.debug(`screenWidth: ${this.screenConfig.screenWidth}, screenHeight: ${this.screenConfig.screenHeight}`);
    (this.screenConfig as any).logScreenshotFolder = this.rerouterConfig.deviceId; // Type assertion to bypass readonly restriction

    // new screen if screen config changed
    this.screen = new Screen(this.screenConfig);
    this.screen.taskNameProvider = () => (this.taskNameProvider ? this.taskNameProvider() : this.routeContext ? this.routeContext.task.name : '-');
    setEventTaskProvider(this.screen.taskNameProvider);
    setEventRouteProvider(() => (this.routeContext ? this.routeContext.path : ''));
  }

  /**
   * Add RouteConfig to Rerouter routes, after starting Rerouter will run over all RouteConfigs to match screen and do action
   * @param config information about how route match and route action
   */
  public addRoute(config: RouteConfig): void {
    // @ts-ignore included 'core-js/es/array/find-index'
    const existingRouteIndex = this.routes.findIndex(route => route.path === config.path);

    // If it exists, log a warning and decide what to do next
    if (existingRouteIndex !== -1) {
      console.warn(`A route with the path '${config.path}' already exists. Duplicate route will not be added.`);

      // Option 1: Update the existing route with the new configuration
      // this.routes[existingRouteIndex] = this.wrapRouteConfigWithDefault(config);

      // Option 2: Simply return and don't add the new route
      return;
    }

    // If it doesn't exist, push the new route
    this.routes.push(this.wrapRouteConfigWithDefault(config));
  }

  /**
   * Gets a copy of all route configurations to prevent external modifications.
   * @returns an array of RouteConfig
   */
  public getRoutes(): RouteConfig[] {
    return this.routes.slice(); // Return a copy of the routes array to prevent modifications
  }

  /**
   * Tell Rerouter what to do if not matching any route
   * @param action function to do if not matching
   */
  public addUnknownAction(action: ((context: RouteContext, image: Image, finishRound: (exitTask?: boolean) => void) => void) | null): void {
    this.unknownRouteAction = action;
  }

  public addBeforeStartAppAction(action: ((context: RouteContext, finishRound: (exitTask?: boolean) => void) => void) | null): void {
    this.beforeStartAppRouteAction = action;
  }

  public addAfterStartAppAction(action: ((context: RouteContext, finishRound: (exitTask?: boolean) => void) => void) | null): void {
    this.afterStartAppRouteAction = action;
  }

  /**
   * Set global beforeRoute callback that executes before every route action
   * @param action function to execute before any route action
   */
  public addGlobalBeforeRoute(action: ((context: RouteContext, image: Image, matched: Page[]) => void) | null): void {
    this.globalBeforeRouteAction = action;
  }

  /**
   * Set global afterRoute callback that executes after every route action
   * @param action function to execute after any route action
   */
  public addGlobalAfterRoute(action: ((context: RouteContext, image: Image, matched: Page[]) => void) | null): void {
    this.globalAfterRouteAction = action;
  }

  /**
   * Set global beforeTask callback that executes before every task
   * @param action function to execute before any task starts. Can return 'skipRouteLoop' to skip route matching for that task
   */
  public addGlobalBeforeTask(action: ((task: Task) => void | 'skipRouteLoop') | null): void {
    this.globalBeforeTaskAction = action;
  }

  /**
   * Set global afterTask callback that executes after every task
   * @param action function to execute after any task completes
   */
  public addGlobalAfterTask(action: ((task: Task) => void) | null): void {
    this.globalAfterTaskAction = action;
  }

  /**
   * Add TaskConfig to Rerouter tasks, after starting Rerouter will run over all Tasks by task condition
   * @param config information about how task works
   */
  public addTask(config: TaskConfig): void {
    // Check if a task with the same name already exists
    for (let i = 0; i < this.tasks.length; i++) {
      if (this.tasks[i].name === config.name) {
        console.warn(`A task with the name '${config.name}' already exists. Duplicate task will not be added.`);
        return;
      }
    }

    this.tasks.push({
      name: config.name,
      config: this.wrapTaskConfigWithDefault(config),
      startTime: 0,
      lastRunTime: 0,
      runTimes: 0,
    });
  }

  /**
   * start Rerouter to run over tasks and routes
   * @param packageName
   */
  public start(packageName: string): void {
    this.rerouterConfig.packageName = packageName;
    // check tasks
    if (this.tasks.length === 0) {
      console.warn(`Rerouter start failed, no tasks ...`);
      return;
    }

    this.init();
    console.log(`Rerouter started ...`);
    // task controller
    this.running = true;
    try {
      this.startTaskLoop();
    } finally {
      // here and not in stop(): stop() can be called while an action is still using a picture
      releaseLoadedIcons();
    }
    console.log(`Rerouter stopped ...`);
  }

  /**
   * stop Rerouter
   */
  public stop(): void {
    console.log(`Rerouter stop called, trying to stop task loop`);
    this.running = false;
    if (this.routeContext !== null) {
      this.routeContext.scriptRunning = false;
    }
    overrideConsole.doOverrideGlobalConsole(false);
  }

  public checkInApp(): boolean {
    const allPackageNames = [this.rerouterConfig.packageName, ...this.rerouterConfig.inAppExtraPackageNames];
    const [packageName] = Utils.getCurrentApp();
    if (allPackageNames.indexOf(packageName) !== -1) {
      return true;
    }
    return Utils.isAppOnTop(allPackageNames);
  }

  public startApp(maxRetries: number = 3, retryDelay: number = 3000): void {
    console.log('startApp: start');

    if (!this.rerouterConfig.packageName) {
      console.warn(`Rerouter start app failed, no packageName ...`);
      return;
    }

    let isInApp = this.checkInApp();
    let attempts = 0;
    const infiniteRetry = maxRetries === -1;

    while (!isInApp && (infiniteRetry || attempts < maxRetries)) {
      Utils.startApp(this.rerouterConfig.packageName);
      Utils.sleep(this.rerouterConfig.startAppDelay || retryDelay);
      isInApp = this.checkInApp();
      attempts++;

      if (infiniteRetry && attempts > 0 && attempts % 5 === 0) {
        console.debug(`startApp: still trying after ${attempts} attempts...`);
      }
    }

    console.log('startApp: done');
  }
  /** `reason` (new, optional): with it the monitor gets a `restart` event that says why; without it nothing changes for a caller that does not give one. */
  public stopApp(maxRetries: number = 3, retryDelay: number = 3000, reason?: string): void {
    if (reason !== undefined) {
      this.restartEvent(reason, 'stop');
    }
    this.doStopApp(maxRetries, retryDelay);
  }

  private doStopApp(maxRetries: number, retryDelay: number): void {
    console.log('stopApp: start');

    if (!this.rerouterConfig.packageName) {
      console.warn(`Rerouter stop app failed, no packageName ...`);
      return;
    }

    let isStopped = false;
    let attempts = 0;
    const infiniteRetry = maxRetries === -1;

    // Always force-stop at least once, and look at the process and not only at the screen:
    // an app that is not on top can still be alive in the background (or just launching)
    do {
      Utils.stopApp(this.rerouterConfig.packageName);
      Utils.sleep(retryDelay);
      isStopped = !Utils.isAppRunning(this.rerouterConfig.packageName) && !this.checkInApp();
      attempts++;

      if (infiniteRetry && !isStopped && attempts % 5 === 0) {
        console.debug(`stopApp: still trying after ${attempts} attempts...`);
      }
    } while (!isStopped && (infiniteRetry || attempts < maxRetries));

    if (!isStopped) {
      console.warn(`stopApp: app is still running after ${attempts} attempts`);
      return;
    }

    console.log('stopApp: done');
  }

  public stopEmulator(reason?: string): void {
    if (reason !== undefined) {
      this.restartEvent(reason, 'reboot');
    }
    execute('reboot -p');
  }

  /** `reason` (new, optional): the `restart` event says why (a caller that gives none has `unspecified`, and nothing else changes for it). */
  public restartApp(reason?: string): void {
    this.restartEvent(reason === undefined ? 'unspecified' : reason, 'restart');
    this.doStopApp(3, 3000);
    this.startApp();
  }

  /** the `restart` event: the game was stopped, started again, or the emulator was rebooted, and why (only with `eventLog`) */
  private restartEvent(reason: string, how: 'restart' | 'stop' | 'start' | 'reboot'): void {
    this.event('restart', this.screen ? this.screen.taskNameProvider() : '-', { reason: reason, how: how });
  }

  /**
   * Tap next. Prefer no-arg call inside route action (uses active match context).
   * - 1 matched page → that page's next; if missing, fall back to route match (GroupPage/Page) next
   * - 2+ matched pages → route match (GroupPage/Page) next
   * - With explicit page arg → that page's next (legacy / outside match context)
   */
  public goNext(page?: Page | GroupPage): void {
    const next = this.resolveActionXY('next', page);
    if (next !== undefined) {
      this.screen.tap(next);
    } else {
      const name = (page && page.name) || (this.activeMatch && this.activeMatch.name) || 'unknown';
      console.warn(`${name} action == goNext, but no next xy`);
    }
  }

  /**
   * Tap back. Same resolution rules as goNext.
   */
  public goBack(page?: Page | GroupPage): void {
    const back = this.resolveActionXY('back', page);
    if (back !== undefined) {
      this.screen.tap(back);
    } else {
      const name = (page && page.name) || (this.activeMatch && this.activeMatch.name) || 'unknown';
      console.warn(`${name} action == goBack, but no back xy`);
    }
  }

  private resolveActionXY(kind: 'next' | 'back', page?: Page | GroupPage): XY | undefined {
    if (page !== undefined) {
      return page[kind];
    }

    if (this.activeMatchedPages.length === 1) {
      return this.activeMatchedPages[0][kind] ?? this.activeMatch?.[kind];
    }
    if (this.activeMatchedPages.length >= 2 && this.activeMatch !== null) {
      return this.activeMatch[kind];
    }
    if (this.activeMatch !== null) {
      return this.activeMatch[kind];
    }
    return undefined;
  }

  public isPageMatch(page: Page | GroupPage | string): boolean {
    const image = this.screen.getCvtDevScreenshot();
    const isMatch = this.isPageMatchImage(page, image);
    releaseImage(image);
    return isMatch;
  }

  public isPageMatchImage(page: Page | GroupPage | string, image: Image): boolean {
    if (typeof page === 'string') {
      const p = this.getPageByName(page);
      if (p === null) {
        console.warn(`isPageMatchImage ${page} not exist`);
        return false;
      }
      page = p;
    }
    if (page instanceof Page) {
      return this.isMatchPageImpl(image, page, this.defaultConfig.PageThres, this.debug);
    } else {
      const pages = this.isMatchGroupPageImpl(image, page, this.defaultConfig.GroupPageThres, this.debug);
      return pages.length > 0;
    }
  }

  /** The best place of an icon on the screen, undefined when it is not there. See findIcons. */
  public findIcon(icon: Icon, options: FindIconOptions = {}): IconHit | undefined {
    return this.findIcons(icon, options)[0];
  }

  /**
   * Every place of an icon on the screen, the best first; empty when it is not there. For things that move or have no fixed place (a Page is for what has one).
   * The middle of the icon (x, y) and the place to tap (tap) are always the ones of the whole screen, in the development size.
   * With `debug` on and `logger.logLevel` at DEBUG, the best score is logged when nothing is found: a little under the threshold is a threshold that is too high.
   */
  public findIcons(icon: Icon, options: FindIconOptions = {}): IconHit[] {
    const image = options.image ?? this.screen.getCvtDevScreenshot();
    try {
      const thres = options.thres ?? icon.thres;
      const onMiss = this.debug && isEnable('DEBUG') ? (score: number) => console.debug(`findIcons: no ${icon.name}, best score ${score.toFixed(3)} (thres ${thres})`) : undefined;
      return findIconsInImage(image, icon, options, onMiss);
    } finally {
      if (options.image === undefined) {
        releaseImage(image);
      }
    }
  }

  public getPagesMatch(groupPage: GroupPage): Page[] {
    const image = this.screen.getCvtDevScreenshot();
    const match = this.getPagesMatchImage(groupPage, image, this.defaultConfig.GroupPageThres);
    releaseImage(image);
    return match;
  }

  public getPagesMatchImage(groupPage: GroupPage, image: Image, parentThres?: number): Page[] {
    let pages: Page[] = [];
    const thres = groupPage.thres ?? parentThres ?? this.defaultConfig.PageThres;

    for (let i = 0; i < groupPage.pages.length; i++) {
      const page = groupPage.pages[i];
      const isPageMatch = this.isMatchPageImpl(image, page, thres, this.debug);

      if (isPageMatch) {
        pages.push(page);
      }
    }
    return pages;
  }

  public waitScreenForMatchingPage(page: Page | GroupPage, timeout: number, matchTimes: number = 1, interval = 600): boolean {
    return Utils.waitForAction(() => this.isPageMatch(page), timeout, matchTimes, interval);
  }

  public isRouteMatch(route: RouteConfig | string): boolean {
    const image = this.screen.getCvtDevScreenshot();
    const isMatch = this.isRouteMatchImage(route, image);
    releaseImage(image);
    return isMatch;
  }

  public isRouteMatchImage(route: RouteConfig | string, image: Image): boolean {
    const routeConfig = this.getRouteConfig(route);
    if (routeConfig === null) {
      console.warn(`isRouteMatchImage ${route} not exist`);
      return false;
    }
    const filledRouteConfig = this.wrapRouteConfigWithDefault(routeConfig);
    const rotation = this.screen.getImageRotation(image);
    const { isMatched } = this.isMatchRouteImpl(image, rotation, filledRouteConfig, 'waitScreenForMatchingRoute');
    if (isMatched) {
      return true;
    }
    return false;
  }

  public waitScreenForMatchingRoute(route: RouteConfig | string, timeout: number, matchTimes: number = 1, interval = 600): boolean {
    return Utils.waitForAction(() => this.isRouteMatch(route), timeout, matchTimes, interval);
  }

  public getPageByName(name: string): Page | GroupPage | null {
    for (const route of this.routes) {
      if (name === route.match?.name) {
        return route.match;
      }
    }
    return null;
  }

  public getRouteConfigByPath(path: string): RouteConfig | null {
    for (const route of this.routes) {
      if (path === route.path) {
        return route;
      }
    }
    return null;
  }

  public getCurrentMatchNames(): string[] {
    const image = this.screen.getCvtDevScreenshot();
    const matchedNames: string[] = [];
    this.routes.forEach(route => {
      const match = route.match;
      if (
        (match instanceof Page && this.isMatchPageImpl(image, match, this.defaultConfig.PageThres, this.debug)) ||
        (match instanceof GroupPage && this.isMatchGroupPageImpl(image, match, this.defaultConfig.PageThres, this.debug).length > 0)
      ) {
        matchedNames.push(match.name);
      }
    });
    console.debug(`current match: `, matchedNames);
    releaseImage(image);
    return matchedNames;
  }
  private getRouteConfig(r: RouteConfig | string): RouteConfig | null {
    let route: RouteConfig | null;
    if (typeof r === 'string') {
      route = this.getRouteConfigByPath(r);
    } else {
      route = r;
    }
    return route;
  }

  private wrapRouteConfigWithDefault(config: RouteConfig): Required<RouteConfig> {
    return {
      path: config.path,
      action: config.action,
      match: config.match ?? null,
      customMatch: config.customMatch ?? null,
      rotation: config.rotation ?? this.screenConfig.rotation,
      shouldMatchTimes: config.shouldMatchTimes ?? this.defaultConfig.RouteConfigShouldMatchTimes,
      shouldMatchDuring: config.shouldMatchDuring ?? this.defaultConfig.RouteConfigShouldMatchDuring,
      beforeActionDelay: config.beforeActionDelay ?? this.defaultConfig.RouteConfigBeforeActionDelay,
      afterActionDelay: config.afterActionDelay ?? this.defaultConfig.RouteConfigAfterActionDelay,
      priority: config.priority ?? this.defaultConfig.RouteConfigPriority,
      debug: config.debug ?? this.defaultConfig.RouteConfigDebug,
      beforeRoute: config.beforeRoute ?? null,
      afterRoute: config.afterRoute ?? null,
    };
  }

  private wrapTaskConfigWithDefault(config: TaskConfig): Required<TaskConfig> {
    return {
      name: config.name,
      maxTaskRunTimes: config.maxTaskRunTimes ?? this.defaultConfig.TaskConfigMaxTaskRunTimes,
      maxTaskDuring: config.maxTaskDuring ?? this.defaultConfig.TaskConfigMaxTaskDuring,
      minRoundInterval: config.minRoundInterval ?? this.defaultConfig.TaskConfigMinRoundInterval,
      forceStop: config.forceStop ?? this.defaultConfig.TaskConfigAutoStop,
      findRouteDelay: config.findRouteDelay ?? this.defaultConfig.TaskConfigFindRouteDelay,
      beforeTask: config.beforeTask ?? null,
      afterTask: config.afterTask ?? null,
    };
  }

  private startTaskLoop(): void {
    let taskIdx = 0;
    while (this.running) {
      const task = this.tasks[taskIdx % this.tasks.length];
      taskIdx++;
      const now = Date.now();
      const isTaskRunFirstTime = task.lastRunTime === 0;
      if (now - task.lastRunTime <= task.config.minRoundInterval && !isTaskRunFirstTime) {
        console.debug(`Task: ${task.name} during: ${now - task.lastRunTime} <= minRoundInterval, skip`);
        Utils.sleep(this.rerouterConfig.taskDelay);
        continue;
      }

      task.startTime = now;
      task.runTimes = 0;
      let exitTask = false;
      this.event('task_start', task.name, { max: task.config.maxTaskDuring > 0 ? Math.round(task.config.maxTaskDuring / 1000) : undefined });
      this.unknownEntries = {};
      this.transitions = {};

      // Execute global beforeTask callback if defined
      let globalSkipRoute = false;
      if (this.globalBeforeTaskAction !== null) {
        console.debug(`Global beforeTask executing for task: ${task.name}`);
        try {
          if (this.globalBeforeTaskAction(task) === 'skipRouteLoop') {
            globalSkipRoute = true;
          }
        } catch (error) {
          console.warn(`Global beforeTask callback error for task: ${task.name}`, error);
        }
      }

      for (let i = 0; i < task.config.maxTaskRunTimes && this.running && !exitTask; i++) {
        console.log(`Task: ${task.name} run ${task.runTimes}`);
        let skipRoute = globalSkipRoute;
        if (task.config.beforeTask !== null) {
          console.debug(`Task: ${task.name} run ${task.runTimes} do beforeTask()`);
          if (task.config.beforeTask(task) === 'skipRouteLoop') {
            skipRoute = true;
          }
        }

        if (skipRoute) {
          console.log(`Task: ${task.name} run ${task.runTimes} skipRouteLoop`);
        } else {
          exitTask = this.startRouteLoop(task);
        }

        if (task.config.afterTask !== null) {
          console.debug(`Task: ${task.name} run ${task.runTimes} do afterTask()`);
          task.config.afterTask(task);
        }

        task.runTimes++;
        task.lastRunTime = now;
        const during = now - task.startTime;
        if (task.config.maxTaskDuring > 0 && during >= task.config.maxTaskDuring) {
          console.log(`Task: ${task.name} taskDuring: ${during}/${task.config.maxTaskDuring} reached, stop`);
          break;
        }
      }

      // Execute global afterTask callback if defined
      if (this.globalAfterTaskAction !== null) {
        console.debug(`Global afterTask executing for task: ${task.name}`);
        try {
          this.globalAfterTaskAction(task);
        } catch (error) {
          console.warn(`Global afterTask callback error for task: ${task.name}`, error);
        }
      }

      // cut off at its time limit: by the time that really passed (the check in the loop above reads `now` of the start of the task, and the AutoStop of the route loop leaves no trace)
      const elapsed = Date.now() - now;
      this.event('task_end', task.name, { ms: elapsed, runs: task.runTimes, reason: task.config.maxTaskDuring > 0 && elapsed >= task.config.maxTaskDuring ? 'timeout' : 'done' });
      Utils.sleep(this.rerouterConfig.taskDelay);
    }
  }

  private startRouteLoop(task: Task): boolean {
    this.routeContext = {
      task: task,
      screen: this.screen,
      scriptRunning: this.running,
      path: '',
      lastMatchedPath: this.routeContext?.lastMatchedPath ?? '',
      matchTimes: 0,
      matchStartTS: 0,
      matchDuring: 0,
    };

    let routeLoop = true;
    let exitTaskResult = false;
    const finishRoundFunc = (exitTask: boolean = false) => {
      routeLoop = false;
      exitTaskResult = exitTask;
      console.log(`finish round: ${this.routeContext?.task.name}; exitTask: ${exitTask}`);
    };
    // pointer for short code
    const context = this.routeContext;
    while (routeLoop && this.running) {
      if (this.rerouterConfig.checkFrozenScreen) {
        this.checkScreenFrozen();
      }

      const now = Date.now();

      // check task.autoStop
      const taskRunDuring = now - task.startTime;
      if (task.config.forceStop && taskRunDuring > task.config.maxTaskDuring && task.config.maxTaskDuring > 0) {
        console.log(`Task ${task.name} AutoStop, exceed taskRunDuring`);
        break;
      }

      // check isAppOn or auto launch it
      if (this.rerouterConfig.autoLaunchApp) {
        if (!this.checkInApp()) {
          console.log(`AppIsNotStarted, startApp ${this.rerouterConfig.packageName}`);

          // Execute before start app action
          if (this.beforeStartAppRouteAction !== null) {
            this.beforeStartAppRouteAction(context, finishRoundFunc);
          }

          // Start the app
          this.restartEvent('app-not-running', 'start');
          this.startApp();

          // Execute after start app action
          if (this.afterStartAppRouteAction !== null) {
            this.afterStartAppRouteAction(context, finishRoundFunc);
          }

          continue;
        }
      }

      const rotation = this.screen.getRotation();
      const image = this.screen.getCvtDevScreenshot();

      const matches = this.findMatchedRouteImpl(task.name, image, rotation);
      const matchedRoute: Required<RouteConfig> = matches[0]?.matchedRoute;
      const matchedPages: Page[] = matches[0]?.matchedPages;

      // context.matchStartTS = 0 if init run
      context.matchStartTS = context.matchStartTS || now;
      context.path = matchedRoute?.path ?? '';

      // first match
      if (context.path !== context.lastMatchedPath) {
        if (context.path !== '') {
          // the route changed: how long the one before stayed (an unknown stretch is a stay of path '')
          this.event('route', task.name, {
            path: context.path,
            from: context.lastMatchedPath,
            prev_ms: now - context.matchStartTS,
            pages: (matchedPages || []).map(page => page.name).join(','),
            last: context.lastMatchedPath === '' ? this.lastRealPath || undefined : undefined, // the route before the unknown stretch that this one ends
          }, true);
          this.checkLoop(task.name, context.lastMatchedPath === '' ? this.lastRealPath : context.lastMatchedPath, context.path, context.lastMatchedPath === '' ? 'unknown' : 'route');
          this.lastRealPath = context.path;
          this.pinStage = 0;
          this.oddUnknownTold = false;
          this.oddMovingTold = false;
          this.unknownStillMax = 0;
          this.unknownTracked = false;
        }
        this.stayStage = 0;
        this.stayActions = 0;
        this.stayActionMs = 0;
        context.matchTimes = 0;
        context.matchStartTS = now;
      }
      context.matchDuring = now - context.matchStartTS;
      context.matchTimes++;

      if (matches.length === 0) {
        // no match
        if (context.matchTimes === 1) {
          this.unknownEntries[this.lastRealPath] = (this.unknownEntries[this.lastRealPath] || 0) + 1;
        }
        if (this.unknownRouteAction !== null) {
          this.unknownRouteAction(context, image, finishRoundFunc);
        }
        this.tellUnknown(task.name, context, image);
      } else if (matches.length === 1) {
        this.checkStay(task.name, context, image, matchedPages);
        // single match with highest priority
        if (this.rerouterConfig.saveMatchedScreen) {
          Utils.saveScreenshotToDisk('matched', `${matches[0].matchedRoute.path}`, false, image, this.rerouterConfig.saveImageRoot);
        }
        this.doActionForRoute(context, image, matchedRoute, matchedPages, finishRoundFunc);
      } else {
        // conflict: multiple matches with same highest priority
        const error = this.handleConflictRoutes(task.name, image, matches, finishRoundFunc);
        if (error) {
          releaseImage(image);
          throw error;
        }
      }

      // update lastMatchedPath after action done
      // otherwise the lastMatchedPath will be current path when doing action
      context.lastMatchedPath = context.path;

      releaseImage(image);
      Utils.sleep(task.config.findRouteDelay);
    }

    return exitTaskResult;
  }

  private doActionForRoute(context: RouteContext, image: Image, route: Required<RouteConfig>, matchedPages: Page[], finishRound: (exitTask?: boolean) => void) {
    const pageNames = matchedPages.map(page => page.name).join(', ');
    console.log(
      `handleMatchedRoute: ${route.path}, task: ${context.task.name}, pages: [${pageNames}], times: ${context.matchTimes}, during: ${context.matchDuring}`
    );
    if (context.matchTimes < route.shouldMatchTimes || context.matchDuring < route.shouldMatchDuring) {
      // should still wait for matching condition
      return;
    }

    this.activeMatch = route.match instanceof Page || route.match instanceof GroupPage ? route.match : null;
    this.activeMatchedPages = matchedPages;

    try {
      // Execute global beforeRoute callback if defined
      if (this.globalBeforeRouteAction !== null) {
        if (route.debug) {
          console.debug(`Global beforeRoute executing for route: ${route.path}`);
        }
        try {
          this.globalBeforeRouteAction(context, image, matchedPages);
        } catch (error) {
          console.warn(`Global beforeRoute callback error for route: ${route.path}`, error);
        }
      }

      // Execute beforeRoute callback if defined
      if (route.beforeRoute !== null) {
        if (route.debug) {
          console.debug(`Route: ${route.path} executing beforeRoute callback`);
        }
        try {
          route.beforeRoute(context, image, matchedPages);
        } catch (error) {
          console.warn(`Route: ${route.path} beforeRoute callback error:`, error);
        }
      }

      // matched and fit condition, do action
      Utils.sleep(route.beforeActionDelay);

      const startedAt = Date.now();
      try {
        if (route.action === 'goNext') {
          this.goNext();
        } else if (route.action === 'goBack') {
          this.goBack();
        } else if (route.action === 'keycodeBack') {
          keycode('BACK', this.screenConfig.actionDuring);
        } else {
          route.action(context, image, matchedPages, finishRound);
        }
      } catch (error) {
        console.warn(`Route: ${route.path} action execution error:`, error);
      }
      // how many times the action of the route that stays was done, and how long it took (see checkStay): measured here, nobody has to say it
      this.stayActions++;
      this.stayActionMs += Date.now() - startedAt;

      Utils.sleep(route.afterActionDelay);

      // Execute afterRoute callback if defined
      if (route.afterRoute !== null) {
        if (route.debug) {
          console.debug(`Route: ${route.path} executing afterRoute callback`);
        }
        try {
          route.afterRoute(context, image, matchedPages);
        } catch (error) {
          console.warn(`Route: ${route.path} afterRoute callback error:`, error);
        }
      }

      // Execute global afterRoute callback if defined
      if (this.globalAfterRouteAction !== null) {
        if (route.debug) {
          console.debug(`Global afterRoute executing for route: ${route.path}`);
        }
        try {
          this.globalAfterRouteAction(context, image, matchedPages);
        } catch (error) {
          console.warn(`Global afterRoute callback error for route: ${route.path}`, error);
        }
      }
    } finally {
      this.activeMatch = null;
      this.activeMatchedPages = [];
    }
  }

  private findMatchedRouteImpl(
    taskName: string,
    image: Image,
    rotation: 'vertical' | 'horizontal'
  ): {
    matchedRoute: Required<RouteConfig>;
    matchedPages: Page[];
  }[] {
    const matches: {
      matchedRoute: Required<RouteConfig>;
      matchedPages: Page[];
    }[] = [];
    let currentHighestPriority: number | null = null;

    // routes are already sorted by priority (high to low) in init()
    for (const route of this.routes) {
      // If we already found matches with higher priority, skip lower priority routes
      if (currentHighestPriority !== null && route.priority < currentHighestPriority) {
        break;
      }

      const { isMatched, matchedPages } = this.isMatchRouteImpl(image, rotation, route, taskName);
      if (isMatched) {
        if (route.debug) {
          console.debug(
            'current match:',
            matchedPages.map(p => p.name)
          );
        }

        // First match found - set as current highest priority
        if (currentHighestPriority === null) {
          currentHighestPriority = route.priority;
        }

        // Add match (either first match or same priority as existing matches)
        // Note: route.priority < currentHighestPriority is impossible here due to early break above
        matches.push({ matchedRoute: route, matchedPages });
      }
    }
    return matches;
  }

  private handleConflictRoutes(
    taskName: string,
    image: Image,
    matches: { matchedRoute: Required<RouteConfig> | null; matchedPages: Page[] }[],
    finishRound: (exitTask?: boolean) => void
  ): Error | undefined {
    // BACKLOG: all below parts cannot be handled by user defined handler
    const matchDetails = matches
      .map(item => {
        const path = item.matchedRoute?.path || 'emptyRoutePath';
        const pages = item.matchedPages.map(p => p.name);
        return `${path}: (${pages.join(', ')})`;
      })
      .join('\n');

    const warningMsg = `a route conflict when in Task: "${taskName}", details: \n${matchDetails}`;
    console.warn(warningMsg);

    if (this.rerouterConfig.debugSlackUrl !== '') {
      Utils.sendSlackMessage(this.rerouterConfig.debugSlackUrl, 'Conflict Routes Report', `${DEFAULT_REROUTER_CONFIG.deviceId} just logged ${warningMsg}`);
    }

    const now = Date.now();
    this.routeConflictRecord.push(now);
    const duringLimit = 60 * 1_000;
    const countsLimit = 5;
    while (this.routeConflictRecord.length > 0 && now - this.routeConflictRecord[0] > duringLimit) {
      this.routeConflictRecord.shift();
    }
    if (this.routeConflictRecord.length >= countsLimit) {
      this.routeConflictRecord = [now];
      this.restartApp('route-conflict');
      return;
    }

    if (this.rerouterConfig.strictMode) {
      Utils.saveScreenshotToDisk('', `${this.rerouterConfig.deviceId}_conflictedRoutes`, true, image, this.rerouterConfig.saveImageRoot);
    }

    const handler = this.rerouterConfig.conflictRoutesHandler || defaultHandleConflictRoutes;
    handler({
      isStrictMode: this.rerouterConfig.strictMode,
      taskName,
      image,
      matches,
      finishRound,
      screen: this.screen,
    });
  }

  private isMatchRouteImpl(
    image: Image,
    rotation: 'vertical' | 'horizontal',
    route: Required<RouteConfig>,
    taskName: string
  ): {
    isMatched: boolean;
    matchedPages: Page[];
  } {
    // check rotation
    if (route.rotation !== rotation) {
      if (route.debug) {
        console.debug(`findMatchedRoute ${route.path} not match rotation, skip`);
      }
      return { isMatched: false, matchedPages: [] };
    }
    let isMatched = false;
    const matchedPages: Page[] = [];
    // check route.match
    if (route.match !== null) {
      if (route.match instanceof Page) {
        const match = this.isMatchPageImpl(image, route.match, this.defaultConfig.PageThres, route.debug);
        if (match) {
          isMatched = true;
          matchedPages.push(route.match);
        }
      } else if (route.match instanceof GroupPage) {
        const match = this.isMatchGroupPageImpl(image, route.match, this.defaultConfig.GroupPageThres, route.debug);
        if (match.length !== 0) {
          isMatched = true;
          matchedPages.push(...match);
        }
      }
    }
    // check route.isMatch function
    if (!isMatched && route.customMatch !== null) {
      isMatched = route.customMatch(taskName, image);
      if (route.debug) {
        console.debug(`findMatchedRoute ${route.path} isMatch() => ${isMatched}`);
      }
    }
    if (route.debug) {
      console.debug(`findMatchedRoute ${route.path} match: ${isMatched}, firstPage: ${matchedPages[0]?.name}`);
    }

    return {
      isMatched,
      matchedPages,
    };
  }

  private isMatchPageImpl(image: Image, page: Page, parentThres: number, debug: boolean): boolean {
    const pageThres = page.thres;
    let isSame = true;
    if (debug) {
      console.debug(`checkMatchPage[${page.name}]`);
    }

    for (let i = 0; isSame && i < page.points.length; i++) {
      const point = page.points[i];
      const thres = point.thres ?? pageThres ?? parentThres;
      const shouldMatch = point.match ?? true;
      const color = getImageColor(image, point.x, point.y);
      const score = Utils.identityColor(point, color);
      const isPointColorMatch = score >= thres === shouldMatch;
      if (!isPointColorMatch) {
        isSame = false;
        if (debug) {
          console.debug(
            `point[${i}] match false: score: ${score}, thres: ${thres}\n`,
            `expect: ${Utils.formatXYRGB(point)}\n`,
            `   get: ${Utils.formatXYRGB({ ...color, x: point.x, y: point.y })}`
          );
        }
      }
    }

    if (debug) {
      console.debug(`checkMatchPage[${page.name}][match: ${isSame}]`);
    }
    return isSame;
  }

  private isMatchGroupPageImpl(image: Image, groupPage: GroupPage, parentThres: number, debug: boolean): Page[] {
    const thres = groupPage.thres ?? parentThres;
    const matchedPages: Page[] = [];

    // First, collect all actually matched pages
    for (let i = 0; i < groupPage.pages.length; i++) {
      const page = groupPage.pages[i];
      const isPageMatch = this.isMatchPageImpl(image, page, thres, debug);
      if (debug) {
        console.debug(`checkMatchGroupPage: ${groupPage.name}, page[${i}]: ${page.name} match: ${isPageMatch}`);
      }

      if (isPageMatch) {
        matchedPages.push(page);
      }
    }

    // Then decide what to return based on matchOP
    if (groupPage.matchOP === '||') {
      // OR: return all matched pages if any match
      return matchedPages.length > 0 ? matchedPages : [];
    } else if (groupPage.matchOP === '&&') {
      // AND: return all matched pages only if ALL pages match
      return matchedPages.length === groupPage.pages.length ? matchedPages : [];
    }

    return matchedPages;
  }

  /** the `unknown` event of a step, the screen kept at the moments of a long stretch, and the odd of it. A screen that keeps changing (a fight) is told as it is and not kept. */
  private tellUnknown(task: string, context: RouteContext, image: Image): void {
    const rules = this.rerouterConfig.oddRules;
    // a screen that stays unknown goes on for hours: the first steps are told one by one, then every tenth (the next route says how long it was)
    const thinned = context.matchTimes <= 5 || context.matchTimes % 10 === 0;
    const base: { [key: string]: string | number | boolean | undefined } = { n: context.matchTimes, ms: context.matchDuring, last: this.lastRealPath };
    let moving = false;
    if (this.screen.isTrackingStill()) {
      const still = Math.round(this.screen.getFrozenSeconds());
      base.still = still;
      this.unknownTracked = true;
      this.unknownStillMax = Math.max(this.unknownStillMax, still);
      moving = rules.unknownStillSec > 0 && still < rules.unknownStillSec;
    }
    if (moving) {
      // a screen that keeps changing (a fight, a loading screen) is not a page that is stuck. Told as it is, not kept; odd only when it goes on for very long, so that it cannot hide a real problem.
      if (thinned) {
        this.event('unknown', task, base, true);
      }
      if (rules.movingUnknownSec > 0 && !this.oddMovingTold && context.matchDuring >= rules.movingUnknownSec * 1000) {
        this.oddMovingTold = true;
        this.odd('unknown-moving', task, { ms: context.matchDuring, n: context.matchTimes, last: this.lastRealPath, still: base.still });
      }
      return;
    }
    const pinned = this.pinStuck(context.matchDuring, image, this.unknownEntries[this.lastRealPath] || 0);
    if (rules.unknownSec > 0 && !this.oddUnknownTold && context.matchDuring >= rules.unknownSec * 1000) {
      this.oddUnknownTold = true;
      this.odd('unknown-long', task, { ms: context.matchDuring, n: context.matchTimes, last: this.lastRealPath, still: base.still }, pinned);
    }
    if (pinned) {
      // the picture to look at is the one that was kept at this moment, not the nearest of the image log
      this.event('unknown', task, Object.assign({}, base, { img: pinned.name, pin: pinned.same ? 'same' : 'new' }), true);
    } else if (thinned) {
      this.event('unknown', task, base, true);
    }
  }

  /**
   * A route that matches and stays the route (the script does the action and the screen does not change to another route) is no progress either, and no unknown screen tells it.
   * At stuckStayAfterSec and 4, 20, 60, 240 times that: a `stay` event, and the screen is kept (pinStuckScreenshot) when stuckScreenshot is on. Nothing is done when neither
   * the event line nor the kept screen is wanted. Some routes stay long on purpose (a fight): the monitor knows which, Rerouter does not.
   */
  private checkStay(task: string, context: RouteContext, image: Image, pages: Page[]): void {
    const config = this.screenConfig;
    if (config.stuckStayAfterSec <= 0 || (!config.stuckScreenshot && !this.rerouterConfig.eventLog)) {
      return;
    }
    const moments = [1, 4, 20, 60, 240];
    if (this.stayStage >= moments.length || context.matchDuring < config.stuckStayAfterSec * moments[this.stayStage] * 1000) {
      return;
    }
    while (this.stayStage < moments.length && context.matchDuring >= config.stuckStayAfterSec * moments[this.stayStage] * 1000) {
      this.stayStage++;
    }
    const pinned = config.stuckScreenshot ? this.screen.pinStuckScreenshot(image) : null;
    const fields: { [key: string]: string | number | boolean | undefined } = {
      path: context.path,
      ms: context.matchDuring,
      times: context.matchTimes,
      pages: (pages || []).map(page => page.name).join(','),
    };
    fields.actions = this.stayActions;
    fields.action_ms = this.stayActionMs;
    if (this.screen.isTrackingStill()) {
      fields.still = Math.round(this.screen.getFrozenSeconds()); // seconds the screen has not changed: 0 is a screen that is changing (the script is working), as long as the stay is a screen that is frozen
    }
    if (pinned) {
      fields.img = pinned.name;
      fields.pin = pinned.same ? 'same' : 'new';
    }
    this.event('stay', task, fields, true);
    // odd: the screen is frozen while a route matches, or the action is called again and again, each one short, and the route does not change
    const rules = this.rerouterConfig.oddRules;
    const frozen = typeof fields.still === 'number' ? fields.still : 0;
    if (rules.frozenSec > 0 && frozen >= rules.frozenSec) {
      this.odd('frozen', task, { path: context.path, ms: context.matchDuring, still: frozen, actions: this.stayActions, action_ms: this.stayActionMs }, pinned);
    } else if (
      rules.noEffectActions > 0 &&
      this.stayActions >= rules.noEffectActions &&
      this.stayActionMs < context.matchDuring / 2 &&
      (typeof fields.still !== 'number' || frozen >= rules.noEffectStillSec) // the screen is tracked: it has to be standing still, as it does when an action has no effect
    ) {
      this.odd('no-effect', task, { path: context.path, ms: context.matchDuring, actions: this.stayActions, action_ms: this.stayActionMs }, pinned);
    }
  }

  /** Rerouter finds this odd: an `odd` event, level yellow, why (a short word), what it saw, and the screen that was kept when there is one. Only with `eventLog`. */
  private odd(why: string, task: string, fields: { [key: string]: string | number | boolean | undefined }, pinned: { name: string; same: boolean } | null = null): void {
    const all: { [key: string]: string | number | boolean | undefined } = { level: 'yellow', why: why };
    Object.keys(fields).forEach(function (k) {
      all[k] = fields[k];
    });
    if (pinned) {
      all.img = pinned.name;
      all.pin = pinned.same ? 'same' : 'new';
    }
    this.event('odd', task, all, true);
  }

  /** the same way round (from a route, through a page that is not known or not, back to) in one round of a task: odd at loopCount, and again at twice that, four times ... */
  private checkLoop(task: string, from: string, to: string, via: string): void {
    const rules = this.rerouterConfig.oddRules;
    if (!from || rules.loopCount <= 0 || (via === 'unknown' && this.unknownTracked && this.unknownStillMax < rules.unknownStillSec)) {
      // (a way round through an unknown screen that kept changing all the time was a fight, not a page that changed)
      return;
    }
    const way = from + '>' + to + '>' + via;
    const count = (this.transitions[way] = (this.transitions[way] || 0) + 1);
    let step = rules.loopCount;
    while (step < count) {
      step *= 2;
    }
    if (count === step) {
      this.odd('loop', task, { from: from, to: to, via: via, count: count });
    }
  }

  /** Keep the unknown screen at the moments of a stretch that goes on (see pinStage); the kept picture, or null when it is not the time or nothing is kept */
  private pinStuck(unknownMs: number, image: Image, entries: number): { name: string; same: boolean } | null {
    const config = this.screenConfig;
    if (!config.stuckScreenshot || config.stuckAfterSec <= 0) {
      return null;
    }
    // going round in a circle (the same route led into the unknown screen again and again): the screen is kept sooner, the script does not wait that long before BACK
    const base = entries >= config.stuckRepeatEntries && config.stuckRepeatAfterSec > 0 ? Math.min(config.stuckAfterSec, config.stuckRepeatAfterSec) : config.stuckAfterSec;
    const moments = [1, 4, 20, 60, 240];
    if (this.pinStage >= moments.length || unknownMs < base * moments[this.pinStage] * 1000) {
      return null;
    }
    // a stretch that was long when it was first looked at (a slow step) has passed more than one moment: they are all spent, the screen is kept once
    while (this.pinStage < moments.length && unknownMs >= base * moments[this.pinStage] * 1000) {
      this.pinStage++;
    }
    return this.screen.pinStuckScreenshot(image);
  }

  /** an event line of Rerouter itself, only when `eventLog` is on (a script that wants a line calls logEvent) */
  private event(name: string, task: string, fields: { [key: string]: string | number | boolean | undefined }, withImage: boolean = false): void {
    if (!this.rerouterConfig.eventLog) {
      return;
    }
    const all: { [key: string]: string | number | boolean | undefined } = { task: task };
    Object.keys(fields).forEach(function (k) {
      all[k] = fields[k];
    });
    if (withImage) {
      // the picture of the image log that is nearest in the past: the event is found with it, with no guess from the clock
      const image = this.screen.getLastLogImage();
      if (image && all.img === undefined) {
        all.img = image.name;
        all.img_ms = image.ageMs;
      }
    }
    writeEvent(name, all);
  }

  public updateGameStatus(status: GameStatus): boolean {
    this.localGameStatus = status; // Update local status first

    if (status === GameStatus.NEW_ACCOUNT) {
      sendEvent(EventName.RUNNING, '');
    }

    // If instanceId or deviceId is empty, skip updating cloud status
    if (!this.rerouterConfig.instanceId || !this.rerouterConfig.deviceId) {
      console.warn('Instance ID or Device ID is empty. Skipping cloud status update.');
      return true; // Local update is considered successful
    }

    if (this.cloudGameStatus === status) {
      return false; // No update is needed if the cloud status hasn't changed
    }

    if (this.rerouterConfig.deviceId === '' || this.rerouterConfig.instanceId === '') {
      console.warn(`deviceId or instanceId is empty, cannot update game status`);
      return false;
    }

    const maxRetries = 3;
    let attempts = 0;

    while (true) {
      const result = xrUpdateGameStatus(this.rerouterConfig.deviceId, this.rerouterConfig.instanceId, status);

      if (result === true) {
        this.cloudGameStatus = status; // Update cloud status on success
        return true; // Operation successful, return true
      }

      attempts++;

      if (attempts >= maxRetries) {
        break; // Exit the loop after maxRetries attempts
      }

      Utils.sleep(3000); // Sleep between attempts
    }

    return false; // Return false after all attempts failed
  }

  public getGameStatus(): GameStatus | null {
    return this.localGameStatus;
  }

  public sendActivityLog(category: string, base64Image: string, msg: string): boolean {
    // If instanceId is empty, skip sending activity log
    if (!this.rerouterConfig.instanceId) {
      console.warn('Instance ID is empty. Skipping activity log sending.');
      return false;
    }

    try {
      xrSendActivityLog(this.rerouterConfig.instanceId, category, base64Image, msg);
      return true;
    } catch (error) {
      console.error('Failed to send activity log:', error);
      return false;
    }
  }

  public sendLog(channel: string, level: string, title: string, message: string): boolean {
    try {
      const userInfo = `deviceId: ${this.rerouterConfig.deviceId}\nlicenseId: ${this.rerouterConfig.instanceId || 'DEBUG'}\n`;
      message = userInfo + message;
      xrSendLog(channel, level, title, message);
      return true;
    } catch (error) {
      console.error('Failed to send log:', error);
      return false;
    }
  }

  /**
   * Watches for a screen that does not change, and restarts after 10 minutes of it.
   * With screenConfig.trackStillScreen off, which is how it is unless a script turns it on, it does what it always did: once a minute
   * a screenshot of its own, compared with the one of the minute before. With it on, no screenshot of its own: the screenshots the script takes are
   * compared with each other (Screen.trackStill), and this reads how long the screen has been the same.
   */
  public checkScreenFrozen(): void {
    if (this.screen.isTrackingStill()) {
      this.checkScreenFrozenByTracker();
      return;
    }
    const now = Date.now();
    if (now - this.lastCheckScreenFrozenTime < 60 * 1000) {
      return;
    }
    this.lastCheckScreenFrozenTime = now;

    if (this.lastScreenshotImage === null) {
      this.lastScreenshotImage = this.screen.getCvtDevScreenshot();
      return;
    }

    const currentImage = this.screen.getCvtDevScreenshot();
    const score = getIdentityScore(currentImage, this.lastScreenshotImage);
    console.debug(`checkScreenFrozen: score: ${score}`);
    if (score > 0.999) {
      this.screenFrozenTimes++;
      console.log(`Screen is frozen, times ${this.screenFrozenTimes}`);
    } else {
      this.screenFrozenTimes = 0;
    }
    releaseImage(this.lastScreenshotImage);
    this.lastScreenshotImage = currentImage;

    if (this.screenFrozenTimes >= 10) {
      console.warn(`Screen is frozen for more than 10 times (minutes), restarting emulator... ${this.screenFrozenTimes}`);
      releaseImage(this.lastScreenshotImage);
      this.sendLog('Rerouter', 'info', 'ScreenFrozen', 'Screen is frozen for more than 10 times (minutes), restarting emulator...');
      this.stopEmulator('screen-frozen');
    }
  }

  private checkScreenFrozenByTracker(): void {
    const minutes = Math.floor(this.screen.getFrozenSeconds() / 60);
    if (minutes > this.screenFrozenTimes) {
      this.screenFrozenTimes = minutes;
      console.log(`Screen is frozen, times ${this.screenFrozenTimes}`);
    } else if (minutes === 0) {
      this.screenFrozenTimes = 0;
    }

    if (this.screenFrozenTimes >= 10) {
      console.warn(`Screen is frozen for more than 10 times (minutes), restarting emulator... ${this.screenFrozenTimes}`);
      this.sendLog('Rerouter', 'info', 'ScreenFrozen', 'Screen is frozen for more than 10 times (minutes), restarting emulator...');
      this.stopEmulator('screen-frozen');
    }
  }
}

// NOTE: this is an another way that resets Rerouter, just leaving here for memory
// const rerouterContainer = {
//   instance: new Rerouter(),
// };
// import 'proxy-polyfill';
// export const rerouter: Rerouter = new Proxy(rerouterContainer, {
//   get: (target, prop: keyof Rerouter) => {
//     return target.instance[prop];
//   },
//   set: (target, prop: keyof Rerouter, value: any) => {
//     target.instance[prop] = value;
//     return true;
//   },
// }) as any as Rerouter;
export const rerouter = Rerouter.getInstance();
