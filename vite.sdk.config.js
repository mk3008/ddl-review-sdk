import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist-sdk',
    lib: { entry: 'src/viewer.js', formats: ['es'], fileName: 'index', cssFileName: 'style' },
    rolldownOptions: { output: { minify: true } },
  },
});
