/**
 * Jest configuration.
 *
 * `npm test` previously ran `jest --passWithNoTests` with no test files at
 * all, so both CI pipelines gated deployment on a check that could not
 * fail. Coverage thresholds are scoped to the modules that carry
 * patient-safety and money logic rather than applied flatly, so the gate
 * means something instead of being diluted by boilerplate.
 */

module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/tests/**/*.test.js'],
  collectCoverageFrom: [
    'middleware/**/*.js',
    'autonomy/**/*.js',
    'config/**/*.js',
    'utils/**/*.js',
    'ai/sentiment.js',
    'routes/room_management.js',
  ],
  coveragePathIgnorePatterns: ['/node_modules/'],
  coverageThreshold: {
    // Components where a regression is a safety or security incident.
    './autonomy/confidence.js':  { statements: 90, branches: 80, functions: 100, lines: 90 },
    './middleware/auth.js':      { statements: 80, branches: 70, functions: 70, lines: 80 },
    './middleware/security.js':  { statements: 60, branches: 60, functions: 50, lines: 60 },
  },
  setupFiles: ['<rootDir>/tests/setup.js'],
  clearMocks: true,
  restoreMocks: true,
  testTimeout: 15000,
  // Winston writes to the console; keep test output readable.
  silent: true,
};
