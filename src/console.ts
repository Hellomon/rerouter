import { overrideConsole, isEnable } from './overrides';

type Level = 'ERROR' | 'WARN' | 'INFO' | 'DEBUG';

/**
 * The console of the rerouter's own files. Import it at the top of every file of src, then write console.log as usual:
 *   import { console } from './console';
 * A line gets [Rerouter] before it, so that it is told apart from the lines of the script, and it follows logger.logLevel
 * whether the global console is overridden or not.
 */
const rerouterConsole = {
  debugEnabled: true, // rerouter.debug
  error: (...args: any[]) => write('ERROR', overrideConsole.error, args),
  warn: (...args: any[]) => write('WARN', overrideConsole.warn, args),
  log: (...args: any[]) => write('INFO', overrideConsole.log, args),
  debug: (...args: any[]) => {
    if (rerouterConsole.debugEnabled) {
      write('DEBUG', overrideConsole.debug, args);
    }
  },
};

function write(level: Level, overridden: (...args: any[]) => void, args: any[]): void {
  if (!isEnable(level)) return;
  // console is the global one here
  if ((console as any)._override) {
    overridden('[Rerouter]', ...args); // the time and the level are in the header
  } else {
    console.log(`[Rerouter][${level}]`, ...args);
  }
}

export { rerouterConsole as console };
