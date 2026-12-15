import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The dev server runs on 5173: the origin the API's CORS allows (WEB_ORIGIN).
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  preview: { port: 5173, strictPort: true },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
    restoreMocks: true,
  },
});
