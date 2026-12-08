import { createReadStream, existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, normalize, sep } from 'node:path';
import { defineConfig, type Plugin, type PreviewServer, type ViteDevServer } from 'vite';

// Serves the private imports to the local dev server: the Digital import
// (tools/import-digital.ts) at /private/digital/ and each Gloomhaven
// Secretariat edition (tools/import-ghs.ts) at /private/<edition>/. They are
// never copied into a build.
function privateImport(): Plugin {
  const caches = normalize(process.env.LIBREGLOOM_CACHE ?? join(homedir(), '.cache/libregloom'));
  const digital = normalize(process.env.LIBREGLOOM_DIGITAL_CACHE ?? join(caches, 'digital'));
  const serve = (server: ViteDevServer | PreviewServer) => {
    server.middlewares.use('/private/', (req, res, next) => {
      const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
      const m = url.match(/^\/([a-z0-9-]+)(\/.*)$/);
      if (!m || m[1] === 'src') { res.statusCode = 404; res.end(); return; }
      const root = m[1] === 'digital' ? digital : join(caches, m[1]);
      const path = normalize(join(root, m[2]));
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
