/* eslint-disable no-undef */
process.env.DISCORD_TOKEN = 'dummy-token';
process.env.DISCORD_CLIENT_ID = '1234567890';
process.env.DATABASE_URL = 'postgresql://localhost:5432/dummy';

export default {
  preset: 'ts-jest',
  testEnvironment: 'node',
  extensionsToTreatAsEsm: ['.ts'],
  moduleNameMapper: {
    '^@commands/(.*)\\.js$': '<rootDir>/src/commands/$1',
    '^@events/(.*)\\.js$': '<rootDir>/src/events/$1',
    '^@services/(.*)\\.js$': '<rootDir>/src/services/$1',
    '^@repositories/(.*)\\.js$': '<rootDir>/src/repositories/$1',
    '^@domain/(.*)\\.js$': '<rootDir>/src/domain/$1',
    '^@infrastructure/(.*)\\.js$': '<rootDir>/src/infrastructure/$1',
    '^@handlers/(.*)\\.js$': '<rootDir>/src/handlers/$1',
    '^@container/(.*)\\.js$': '<rootDir>/src/container/$1',
    '^@config/(.*)\\.js$': '<rootDir>/src/config/$1',
    '^@middleware/(.*)\\.js$': '<rootDir>/src/middleware/$1',
    '^@utils/(.*)\\.js$': '<rootDir>/src/utils/$1',
    '^@bot-types/(.*)\\.js$': '<rootDir>/src/bot-types/$1',
    '^@music/(.*)\\.js$': '<rootDir>/src/music/$1',
  },
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { useESM: true }],
  },
  testMatch: ['**/tests/**/*.test.ts'],
};
