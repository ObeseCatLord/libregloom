import { createReadStream, existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, normalize, sep } from 'node:path';
import { defineConfig, type Plugin, type PreviewServer, type ViteDevServer } from 'vite';

// Serves the private Digital import (see tools/import-digital.ts) to the local
// dev server at /private/digital/. It is never copied into a build.
function privateImport(): Plugin {
  const root = normalize(process.env.LIBREGLOOM_DIGITAL_CACHE ?? join(homedir(), '.cache/libregloom/digital'));
  const serve = (server: ViteDevServer | PreviewServer) => {
    server.middlewares.use('/private/digital/', (req, res, next) => {
      const path = normalize(join(root, decodeURIComponent((req.url ?? '/').split('?')[0])));
      if (!path.startsWith(root + sep) || !path.endsWith('.json') || !existsSync(path) || !statSync(path).isFile()) {
        res.statusCode = 404; res.end(); return;
      }
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      createReadStream(path).on('error', next).pipe(res);
    });
  };
  return { name: 'libregloom-private-import', configureServer: serve, configurePreviewServer: serve };
}

export default defineConfig({
  plugins: [privateImport()],
  build: { rollupOptions: { input: { table: 'index.html', audition: 'audition.html', campaign: 'campaign.html', zoo: 'zoo.html', party: 'party.html', play: 'play.html' } } },
});
