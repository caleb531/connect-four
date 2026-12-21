import './test/custom-matchers.js';

// The port that serves the built app during tests
const PORT = 8080;

// The reporter that writes the code coverage report (and an HTML test report);
// it's only used when the COVERAGE environment variable is set
const coverageReporter = [
  'monocart-reporter',
  {
    name: 'Connect Four',
    outputFile: './test-results/report.html',
    logging: 'error',
    coverage: {
      // Only measure our own code: the app's bundles in the browser, and the
      // models and server modules that tests import directly in Node
      entryFilter: (entry) => entry.url.includes('/assets/') || entry.url.startsWith('file://'),
      sourceFilter: (sourcePath) => /^(scripts|server)\//.test(sourcePath),
      // Also report files that no test loaded, as 0% covered, so that the
      // totals aren't inflated by only counting the files that were tested
      all: {
        dir: ['./scripts', './server'],
        filter: { '**/*.js': true }
      },
      outputDir: './coverage',
      // Keep the HTML report's script inside the coverage directory
      assetsPath: './assets',
      reports: ['v8', 'text', 'text-summary', ['lcovonly', { file: 'lcov.info' }]]
    }
  }
];

export default {
  reporter: process.env.COVERAGE ? [['list'], coverageReporter] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/`,
    // The tests don't need to verify the content security policy, and the
    // policy would otherwise block the inline styles that the UI tests inject
    // to speed up transitions
    bypassCSP: true
  },
  // Test a production build (so that bundling, minification, and the service
  // worker behave as they do for users), with source maps so that coverage can
  // be mapped back to our source files
  webServer: {
    command: `vite build --sourcemap && NODE_ENV=production DISABLE_SSL=1 PORT=${PORT} node server/index.js`,
    url: `http://localhost:${PORT}/`,
    timeout: 120 * 1000,
    // Never reuse a server that's already running on this port, because it
    // could be a development server rather than the production build
    reuseExistingServer: false
  }
};
