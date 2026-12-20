import { defineConfig } from 'vite';

/** Changes on every build; the app compares it with version.json to spot updates. */
const buildId = Date.now().toString(36);

export default defineConfig({
  // Relative base so the build works at https://<user>.github.io/pocket_blocks/
  base: './',
  define: {
    __BUILD_ID__: JSON.stringify(buildId),
  },
  build: {
    // Keep output compatible with older iPhones (iOS 13+).
    target: ['es2019', 'safari13'],
  },
  plugins: [
    {
      name: 'version-file',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: buildId }) });
      },
    },
  ],
});
