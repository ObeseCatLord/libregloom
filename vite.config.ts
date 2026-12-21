import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, normalize, sep } from 'node:path';
import { checkoutLabel, commitLabel, labelScript } from './tools/lib/build-label';
import { defineConfig, type Plugin, type PreviewServer, type ViteDevServer } from 'vite';

// Serves the private imports to the local dev server: the Digital import
// (tools/import-digital.ts) at /private/digital/ and each Gloomhaven
// Secretariat edition (tools/import-ghs.ts) at /private/<edition>/. They are
// never copied into a build.
function privateImport(): Plugin {
  const caches = normalize(process.env.LIBREGLOOM_CACHE ?? join(homedir(), '.cache/libregloom'));
  const sheets = join(caches, 'gh2e-art', 'directional');
  const digital = normalize(process.env.LIBREGLOOM_DIGITAL_CACHE ?? join(caches, 'digital'));
  const serve = (server: ViteDevServer | PreviewServer) => {
    server.middlewares.use('/private/', (req, res, next) => {
      const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
      const m = url.match(/^\/([a-z0-9-]+)(\/.*)$/);
      if (!m || m[1] === 'src') { res.statusCode = 404; res.end(); return; }
      const root = m[1] === 'digital' ? digital : join(caches, m[1]);
      const path = normalize(join(root, m[2]));
      // The GH2E art is compiled JSON plus the owner's optional model pack, a ZIP.
      const zip = m[1] === 'gh2e-art' && m[2] === '/standees.zip';
      const sheet = m[1] === 'gh2e-art' && /^\/directional\/[a-z0-9-]+\.png$/.test(m[2]);
      if (!path.startsWith(root + sep) || !(path.endsWith('.json') || zip || sheet) || !existsSync(path) || !statSync(path).isFile()) {
        res.statusCode = 404; res.end(); return;
      }
      res.setHeader('Content-Type', sheet ? 'image/png' : zip ? 'application/zip' : 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      createReadStream(path).on('error', next).pipe(res);
    });
  };
  // Book page images you own (scenario, section and solo pages), by edition: /private-books/<edition>/<book>/<page>.webp
  const books = (server: ViteDevServer | PreviewServer) => {
    server.middlewares.use('/private-books/', (req, res, next) => {
      const m = decodeURIComponent((req.url ?? '/').split('?')[0]).match(/^\/([a-z0-9-]+)\/(scenario|section|solo)\/([\w.-]+\.(webp|png))$/);
      if (!m) { res.statusCode = 404; res.end(); return; }
      const root = join(caches, 'tts', `${m[1]}-books`);
      const path = normalize(join(root, m[2], m[3]));
      if (!path.startsWith(root + sep) || !existsSync(path)) { res.statusCode = 404; res.end(); return; }
      res.setHeader('Content-Type', m[4] === 'png' ? 'image/png' : 'image/webp');
      res.setHeader('Cache-Control', 'no-store');
      createReadStream(path).on('error', next).pipe(res);
    });
  };
  // What /private/ can serve, as a flat list (path under the cache, size), so the camp's "Pull from this dev server" can copy it
  // into the browser's store. Only .json and .zip files, and never the source clones or the book images.
  const list = (server: ViteDevServer | PreviewServer) => {
    server.middlewares.use('/private-list/', (_req, res) => {
      const files: { path: string; size: number }[] = [];
      const walk = (dir: string, prefix: string, depth: number) => {
        if (depth > 5) return;
        for (const e of readdirSync(dir, { withFileTypes: true })) {
          if (e.name.startsWith('.')) continue;
          if (e.isDirectory()) { if (depth > 0 || !['src', 'tts', 'standees'].includes(e.name)) walk(join(dir, e.name), `${prefix}${e.name}/`, depth + 1); continue; }
          if (!e.isFile() || !(e.name.endsWith('.json') || e.name.endsWith('.zip'))) continue;
          files.push({ path: `${prefix}${e.name}`, size: statSync(join(dir, e.name)).size });
        }
      };
      try { if (existsSync(caches)) walk(caches, '', 0); } catch { /* an unreadable cache lists nothing */ }
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ files }));
    });
  };
  const both = (server: ViteDevServer | PreviewServer) => { serve(server); books(server); list(server); };
  return {
    name: 'libregloom-private-import', configureServer: both, configurePreviewServer: both,
    config(_, { command }) {
      const available = command === 'serve' && existsSync(sheets)
        ? readdirSync(sheets).filter(f => /^[a-z0-9-]+\.png$/.test(f)) : [];
      return { define: { __LOCAL_STANDEES__: JSON.stringify(available) } };
    },
  };
}

// The commit the engine was built at, for flight results (src/version.ts). A production build keeps this one; the dev
// server answers each page load with the checkout as it is then (tools/lib/build-label.ts).
const build = commitLabel();
function liveBuildLabel(): Plugin {
  return { name: 'libregloom-build-label', apply: 'serve', transformIndexHtml: () => [{ tag: 'script', children: labelScript(checkoutLabel()), injectTo: 'head-prepend' }] };
}

export default defineConfig({
  define: { __LIBREGLOOM_BUILD__: JSON.stringify(build) },
  plugins: [privateImport(), liveBuildLabel()],
  build: { rollupOptions: { input: { table: 'index.html', audition: 'audition.html', zoo: 'zoo.html', party: 'party.html', play: 'play.html', bench: 'bench.html', camp: 'camp.html' } } },
});
