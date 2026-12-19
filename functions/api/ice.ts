// Cloudflare Pages Function: short-lived TURN credentials for the table's WebRTC links.
// Needs three Pages variables (any missing: 503, and the client falls back to STUN only):
//   TURN_URLS    comma-separated turn:/turns: URLs
//   TURN_SECRET  the TURN server's static-auth-secret (an encrypted variable; never in the bundle)
//   TURN_TTL     optional lifetime in seconds (default 6 hours)
// Credentials are coturn "REST" style (use-auth-secret): username "<expiry>:<random>", password base64(HMAC-SHA1(secret, username)).
interface Env { TURN_URLS?: string; TURN_SECRET?: string; TURN_TTL?: string }

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  const urls = (env.TURN_URLS ?? '').split(',').map(u => u.trim()).filter(Boolean);
  if (!urls.length || !env.TURN_SECRET) return new Response('no TURN configured', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  const ttl = Math.min(Math.max(Number(env.TURN_TTL) || 21_600, 300), 86_400);
  const username = `${Math.floor(Date.now() / 1000) + ttl}:${crypto.randomUUID().slice(0, 8)}`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.TURN_SECRET), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(username)));
  const credential = btoa(String.fromCharCode(...mac));
  return Response.json({ iceServers: [{ urls, username, credential }] }, { headers: { 'Cache-Control': 'no-store' } });
};
