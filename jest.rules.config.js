// Jest config for the RTDB security rules tests. They need the Firebase database
// emulator, so they only run through `npm run test:rules` (firebase emulators:exec),
// never in the main suite, which ignores `*.rules.test.ts` (jest.config.js).
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/*.rules.test.ts'],
  testTimeout: 20000,
};
