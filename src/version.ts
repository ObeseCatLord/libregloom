// Which build of the engine and table a result came from: the commit a vite build was made at ("headless"
// under node). Flight results and saved bench states carry it, so a vote can be read against the engine
// that earned it. The dev server injects the checkout as it is at each page load (so a server left running
// across commits and edits still labels results truthfully, "+dirty" when files differ from the commit);
// a production build keeps its build-time commit.
declare const __LIBREGLOOM_BUILD__: string | undefined;
const live = typeof window !== 'undefined' ? (window as unknown as { __LIBREGLOOM_BUILD_LIVE__?: string }).__LIBREGLOOM_BUILD_LIVE__ : undefined;
export const ENGINE_VERSION = live ?? (typeof __LIBREGLOOM_BUILD__ === 'string' ? __LIBREGLOOM_BUILD__ : 'headless');
