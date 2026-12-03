import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => {
  const engine = mode === 'engine';
  return {
    build: {
      outDir: 'dist-sdk',
      emptyOutDir: !engine,
      lib: {
        entry: engine ? 'src/engine.js' : 'src/viewer.js',
        formats: ['es'], fileName: engine ? 'engine' : 'index', cssFileName: 'style',
      },
      rolldownOptions: { output: { minify: true } },
    },
  };
});
