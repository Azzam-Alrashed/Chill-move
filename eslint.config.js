// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const globals = require('globals');

module.exports = defineConfig([
  expoConfig,
  {
    // Pin the React version: eslint-plugin-react's auto-detection uses an API removed in ESLint 10.
    settings: { react: { version: '19.3' } },
  },
  {
    ignores: ['dist/*', '.expo/*', 'coverage/*', 'ios/*', 'android/*'],
  },
  {
    // TypeScript already checks that imported names exist; this rule cannot follow `export *`
    // through .d.ts files and reports false positives (e.g. Notifications.AndroidImportance).
    files: ['**/*.{ts,tsx}'],
    rules: { 'import/namespace': 'off' },
  },
  {
    // Node-side code: the mock bridge and tool configs.
    files: ['mock-bridge/**/*.js', '*.config.js', 'jest.setup.js'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['**/*.test.{js,ts,tsx}', 'jest.setup.js'],
    languageOptions: { globals: { ...globals.jest } },
  },
]);
