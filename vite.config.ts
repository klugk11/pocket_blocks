import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the build works at https://<user>.github.io/pocket_blocks/
  base: './',
  build: {
    // Keep output compatible with older iPhones (iOS 13+).
    target: ['es2019', 'safari13'],
  },
});
