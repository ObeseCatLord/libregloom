import { chromium } from 'playwright-core';
const [role, base, inviteArg] = process.argv.slice(2);
const extraIce = process.env.PROBE_ICE;
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const ctx = await b.newContext();
await ctx.addInitScript(() => {
  const O = window.RTCPeerConnection; const cfg = x => JSON.stringify((x||{}).iceServers||[]).replace(/credential":"[^"]*"/g,'credential":"***"').slice(0,200);
  window.RTCPeerConnection = function (c, ...r) {
    const pc = new O(c, ...r); const id = Math.random().toString(36).slice(2,6);
    console.log('webrtc new ' + id + ' ice=' + cfg(c));
    pc.addEventListener('icecandidate', e => { if (e.candidate) { const m = e.candidate.candidate.split(' '); console.log('webrtc ' + id + ' cand ' + m[7] + ' ' + (m[4].includes('.') && !m[4].endsWith('.local') ? m[4].replace(/^(\d+\.\d+)\..*/, '$1.x.x') : m[4])); } else console.log('webrtc ' + id + ' gathering done'); });
    pc.addEventListener('iceconnectionstatechange', () => console.log('webrtc ' + id + ' ice ' + pc.iceConnectionState));
    pc.addEventListener('connectionstatechange', () => console.log('webrtc ' + id + ' conn ' + pc.connectionState));
    return pc;
  }; window.RTCPeerConnection.prototype = O.prototype; Object.assign(window.RTCPeerConnection, O);
});
const page = await ctx.newPage();
const log = [];
page.on('pageerror', e => log.push('pageerror: ' + e.message.slice(0,120)));
page.on('websocket', ws => { log.push('ws open ' + new URL(ws.url()).host); ws.on('close', () => log.push('ws close ' + new URL(ws.url()).host)); });
page.on('console', m => { const t = m.text(); if (/webrtc/.test(t)) log.push('console: ' + t.slice(0,200)); });
const stat = async () => (await page.innerText('body').catch(()=>'')).replace(/\s+/g,' ');
const uuid = () => crypto.randomUUID();
if (role === 'host') {
  await page.goto(`${base}/camp`, { waitUntil: 'load' });
  await page.fill('input[type=text]', 'Host');
  await page.check('#bundled'); await page.check('#online');
  await Promise.all([page.waitForLoadState('load'), page.click('button.primary')]);
  await page.waitForTimeout(2000);
  await page.waitForFunction(() => window.campHost && window.campHost.invites().every(i => i.url), null, { timeout: 90000 }).catch(async e => { console.log('no invites', (await stat()).slice(0,300)); });
  const invites = await page.evaluate(() => window.campHost?.invites());
  console.log('INVITE ' + JSON.stringify(invites?.[0]?.url));
  const t0 = Date.now();
  while (Date.now() - t0 < (+process.env.WAIT || 150000)) {
    await page.waitForTimeout(3000);
    const s = await stat();
    console.log(Math.round((Date.now()-t0)/1000)+'s host:', s.slice(0,250));
  }
} else {
  await page.goto(inviteArg, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  const nm = page.locator('dialog input, input[type=text]').first();
  if (await nm.count()) { await nm.fill('Guest'); await page.keyboard.press('Enter'); }
  const t0 = Date.now();
  while (Date.now() - t0 < (+process.env.WAIT || 90000)) {
    await page.waitForTimeout(3000);
    const s = await stat();
    console.log(Math.round((Date.now()-t0)/1000)+'s guest:', s.slice(0,250));
  }
}
console.log(log.join('\n'));
await b.close();
