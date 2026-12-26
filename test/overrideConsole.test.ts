import { overrideConsole } from '../src/overrides';
import { DEFAULT_REROUTER_CONFIG } from '../src/defaults';

// FIXME: should use a test framework
function testErrorLevel() {
  DEFAULT_REROUTER_CONFIG.logger.logLevel = 'ERROR';

  overrideConsole.error('error');
  // no output below
  overrideConsole.warn('warn');
  overrideConsole.info('info');
  overrideConsole.debug('debug');
  overrideConsole.trace('trace');
  overrideConsole.log('log');
}

function testInfoLevel() {
  DEFAULT_REROUTER_CONFIG.logger.logLevel = 'INFO';

  overrideConsole.error('error');
  overrideConsole.warn('warn');
  overrideConsole.info('info');
  overrideConsole.log('log');

  // no output below
  overrideConsole.debug('debug');
  overrideConsole.trace('trace');
}

function testAllLevel() {
  DEFAULT_REROUTER_CONFIG.logger.logLevel = 'ALL';

  // all output below
  overrideConsole.error('error');
  overrideConsole.warn('warn');
  overrideConsole.info('info');
  overrideConsole.debug('debug');
  overrideConsole.trace('trace');
  overrideConsole.log('log');
}

function testOverrideConsole() {
  DEFAULT_REROUTER_CONFIG.logger.logLevel = 'ALL';
  overrideConsole.doOverrideGlobalConsole(false);
  console.error('error');
  overrideConsole.doOverrideGlobalConsole(true);
  console.error('error');
  console.table({ a: 1, b: 2 });
  overrideConsole.doOverrideGlobalConsole(false);
  console.error('error');
  console.table({ a: 1, b: 2 });
}

// testErrorLevel();
// testInfoLevel();
// testAllLevel();
// testOverrideConsole();
