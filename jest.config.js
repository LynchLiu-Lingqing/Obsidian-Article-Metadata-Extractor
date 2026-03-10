module.exports = {
  collectCoverageFrom: [
    "src/**/*.ts",
    "!src/types/**/*.ts",
    "!src/test/**/*.ts"
  ],
  coverageDirectory: "coverage",
  coverageReporters: ["text", "lcov", "html"],
  testEnvironment: 'jsdom',
  transform: {
    "^.+\\.tsx?$": "ts-jest"
  },
  testMatch: [
    "**/__tests__/**/*.ts",
    "**/?(*.)+(spec|test).ts"
  ],
  moduleFileExtensions: ["ts", "tsx", "js", "jsx", "json", "node"]
};