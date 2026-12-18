/** @type {import('jest').Config} */
module.exports = {
  // `npm run test:coverage` reports how much of the app code the tests exercise.
  // The mock bridge runs as a child process in tests, so it is not measured.
  collectCoverageFrom: ['src/**/*.{ts,tsx}', 'app/**/*.{ts,tsx}', '!**/__tests__/**', '!**/*.test.*', '!**/*.helpers.*'],
  coverageDirectory: 'coverage',
  projects: [
    {
      // App code (TypeScript, React Native). Tests live next to the code in src/.
      displayName: 'app',
      preset: 'jest-expo',
      testMatch: ['<rootDir>/src/**/*.test.{ts,tsx}'],
      setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
    },
    {
      // Mock bridge (plain Node, CommonJS). No transform needed.
      displayName: 'bridge',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/mock-bridge/**/*.test.js'],
      transform: {},
    },
  ],
};
