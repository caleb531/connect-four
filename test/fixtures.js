import { test as baseTest, expect } from '@playwright/test';
import inspector from 'node:inspector/promises';
import { fileURLToPath } from 'node:url';
import { addCoverageReport } from 'monocart-reporter';

// Whether or not to measure code coverage during this test run
const collectCoverage = Boolean(process.env.COVERAGE);

// The file URL of this project's root directory (with a trailing slash)
const SOURCE_ROOT_URL = new URL('../', import.meta.url).href;

// Return true if the given script URL belongs to our own source code that runs
// in Node (i.e. not a dependency or test file); the test files and the
// dependencies of our code are excluded because we only want to measure the
// project's own code
function isNodeSourceUrl(url) {
  return (
    url.startsWith(`${SOURCE_ROOT_URL}scripts/`) || url.startsWith(`${SOURCE_ROOT_URL}server/`)
  );
}

// A pattern that matches the inline source map which Playwright appends to the
// files it transforms (and captures the Base64-encoded source map itself)
const INLINE_SOURCE_MAP_PATTERN =
  /\/\/# sourceMappingURL=data:application\/json;(?:charset=utf-8;)?base64,(.*)$/;

// Set the source code of the given coverage entry, replacing the inline source
// map's list of sources with the absolute path of the entry's file; the source
// map that Playwright generates names the file by its base name only (e.g.
// "grid.js"), which would prevent the reporter from recognizing it as
// "server/grid.js"
function useOriginalSourcePath(entry, scriptSource) {
  const match = scriptSource.match(INLINE_SOURCE_MAP_PATTERN);
  if (match) {
    const sourceMap = JSON.parse(Buffer.from(match[1], 'base64').toString());
    sourceMap.sources = [fileURLToPath(entry.url)];
    entry.sourceMap = sourceMap;
    entry.source = scriptSource.slice(0, match.index);
  } else {
    entry.source = scriptSource;
  }
}

// Start measuring which code runs in Node.js and return a function that stops
// measuring and returns everything that ran since this function was called
async function startNodeCoverage() {
  const session = new inspector.Session();
  session.connect();
  // Debugger is needed so we can retrieve the source code that V8 executed
  // (which may differ from the file on disk if Playwright transformed it)
  await session.post('Debugger.enable');
  await session.post('Profiler.enable');
  await session.post('Profiler.startPreciseCoverage', {
    callCount: true,
    detailed: true
  });
  return async function stopNodeCoverage() {
    const { result } = await session.post('Profiler.takePreciseCoverage');
    const entries = result.filter((entry) => isNodeSourceUrl(entry.url));
    for (const entry of entries) {
      const { scriptSource } = await session.post('Debugger.getScriptSource', {
        scriptId: entry.scriptId
      });
      useOriginalSourcePath(entry, scriptSource);
    }
    await session.post('Profiler.stopPreciseCoverage');
    await session.post('Profiler.disable');
    await session.post('Debugger.disable');
    session.disconnect();
    return entries;
  };
}

// The test function that every spec file should use
const test = baseTest.extend({
  // Measure the code that runs in the browser for any test that uses a page;
  // overriding the built-in page fixture (instead of using an auto fixture)
  // means tests that never use a page won't needlessly launch a browser
  page: async ({ page }, use, testInfo) => {
    if (collectCoverage) {
      await page.coverage.startJSCoverage({ resetOnNavigation: false });
    }
    await use(page);
    if (collectCoverage) {
      await addCoverageReport(await page.coverage.stopJSCoverage(), testInfo);
    }
  },
  // Measure the code that runs in Node (i.e. the models and server modules
  // that the non-UI tests import directly) for every test
  nodeCoverage: [
    // Playwright requires the first argument to be a destructuring pattern, even
    // when the fixture depends on no other fixtures
    // eslint-disable-next-line no-empty-pattern
    async ({}, use, testInfo) => {
      if (!collectCoverage) {
        await use();
        return;
      }
      const stopNodeCoverage = await startNodeCoverage();
      await use();
      const entries = await stopNodeCoverage();
      // Adding an empty list of entries would make the reporter error
      if (entries.length > 0) {
        await addCoverageReport(entries, testInfo);
      }
    },
    { auto: true }
  ]
});

export { expect, test };
