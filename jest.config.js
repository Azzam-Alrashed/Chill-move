/** @type {import('jest').Config} */
module.exports = {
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
