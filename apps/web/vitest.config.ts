import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Separate test configuration, to avoid loading the PWA plugin during the tests.
export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    // CSS is processed, but never applied: jsdom lays nothing out. Every stylesheet is in
    // the include list because tests read them as text (`?raw`), and a stylesheet left out
    // comes back as an empty stub — `tokens.css` for `breakpoints.test.ts`, the shell's for
    // `safeAreas.test.ts` (#529), and since #683 every one of them for `motion.test.ts`, which
    // checks that each transition and animation is timed with the motion tokens.
    css: {
      include: [/\.css(\?|$)/],
    },
  },
});
