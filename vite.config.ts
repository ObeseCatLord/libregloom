import { defineConfig } from 'vite';

export default defineConfig({
  build: { rollupOptions: { input: { table: 'index.html', audition: 'audition.html' } } },
});
