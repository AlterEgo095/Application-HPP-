import { defineConfig } from 'vitest/config'
import path from 'path'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests-unit/**/*.test.ts'],
    setupFiles: ['tests-unit/setup.ts'],
    testTimeout: 30000, // tests légaux Phase 3 : transactions SQLite + concurrence
    hookTimeout: 30000,
    coverage: {
      provider: 'v8',
      include: ['src/lib/hpp-*.ts', 'src/lib/hpp-*.tsx'],
      reporter: ['text', 'json-summary'],
    },
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
})
