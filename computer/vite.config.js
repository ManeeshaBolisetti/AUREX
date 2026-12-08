import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// During development the website runs on port 5173 and passes /health to the backend.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/health': 'http://localhost:3000',
      '/api': 'http://localhost:3000',
    },
  },
  test: {
    environment: 'jsdom',
    // A busy PC can make the first test of a file slow; a longer limit avoids false failures.
    testTimeout: 30000,
    setupFiles: ['./src/test-setup.js'],
  },
})
