// jest.config.js
export default {
  testEnvironment: 'node',
  transform: {},
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1'
  },
  globalSetup: './tests/setup.js',
  globalTeardown: './tests/setup.js',
  testTimeout: 30000
};