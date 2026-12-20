// Fallback pieces are keyed by class, never by seat. Coordinates use the same
// 48-unit pitch as the model pack so all pieces fit the same brass foot.
import * as T from 'three';
import { heroCrestSvg } from '../../ui/crests';

// Bold silhouettes stay distinct at the board's smallest zoom.
function emblem(id: string, foe: boolean) {
  if (!foe) return heroCrestSvg(id === 'bruiser' ? 'brute' : id === 'silent-knife' ? 'scoundrel' : id);
  const mark = /hound|wolf|jackal|beast/.test(id)
    ? '<path d="M7 5 18 13 30 13 41 5 38 25 24 43 10 25Z"/><path fill="#311b24" d="m12 18 9 4-1 3-5-2zm24 0-9 4 1 3 5-2zM20 31h8l-4 5z"/>'
    : /archer|ranger/.test(id)
    ? '<path d="M7 8Q41 2 40 41L36 39Q36 11 9 12Z"/><path d="m6 41 24-24-6-1 13-5-5 13-1-5L8 43Z"/><path stroke="#f8cf80" d="M7 9 39 41"/>'
    : /bones|skeleton|corpse/.test(id)
    ? '<path d="M9 15Q24-2 39 15V29L33 32V40H15V32L9 29Z"/><g fill="#311b24"><circle cx="17" cy="22" r="5"/><circle cx="31" cy="22" r="5"/><path d="M22 31 24 26 26 31ZM19 35H22V40H19ZM26 35H29V40H26Z"/></g>'
    : '<path d="M5 7 14 10 38 34 34 38 10 14ZM43 7 34 10 10 34 14 38 38 14Z"/><path stroke="#fff4cd" stroke-width="3" d="m7 27 14 14m6 0 14-14"/>';
  return `<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="24" fill="#311b24"/><g fill="#f8cf80">${mark}</g></svg>`;
}

const ready = new Map<string, Promise<void>>();
export const crestReady = (id: string) => ready.get('hero:' + id);
const inks = new Map<string, T.SpriteMaterial>();
function plaque(id: string, foe: boolean) {
  const key = (foe ? 'foe:' : 'hero:') + id;
  let ink = inks.get(key);
  if (!ink) {
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 384;
    const ctx = canvas.getContext('2d')!;
    const hue = Array.from(id).reduce((n, c) => (31 * n + c.charCodeAt(0)) % 360, 0);
    const gradient = ctx.createLinearGradient(0, 0, 90, 380);
    gradient.addColorStop(0, foe ? '#9c453a' : `hsl(${hue},42%,39%)`);
    gradient.addColorStop(1, '#101621');
    ctx.fillStyle = gradient; ctx.strokeStyle = '#ebcf8a'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(18,378); ctx.lineTo(18,120);
    ctx.arc(128,120,110,Math.PI,2*Math.PI); ctx.lineTo(238,378); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff1ce'; ctx.textAlign = 'center';
    const words = id.replace(/^.*:/, '').split(/[-_ ]/);
    ctx.font = 'bold 34px Georgia';
    words.slice(0,3).forEach((word,i) => ctx.fillText(word.toUpperCase(),128,271+i*39,196));
    ctx.font = 'bold 88px Georgia'; ctx.fillText(id.slice(0, 2).toUpperCase(),128,152);
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace;
    const crest = new Image();
    ready.set(key, new Promise<void>(resolve => {
      crest.onload = () => {
        ctx.save();
        ctx.beginPath(); ctx.arc(128,122,98,0,Math.PI*2); ctx.clip();
        ctx.drawImage(crest,28,22,200,200);
        ctx.restore(); texture.needsUpdate = true; resolve();
      };
      crest.onerror = () => resolve();
    }));
    crest.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(emblem(id, foe).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" '));
    ink = new T.SpriteMaterial({ map: texture, alphaTest: .45 });
    inks.set(key, ink);
  }
  const card = new T.Sprite(ink);
  card.scale.set(27,40.5,1); card.center.set(.5,0);
  card.name = 'standee:' + id;
  const root = new T.Group(); root.add(card);
  return root;
}

const stone = new T.IcosahedronGeometry(1, 0);
const color = (n: number) => new T.MeshStandardMaterial({ color: n, flatShading: true, roughness: .84 });
const fur = color(0x665154), rose = color(0xe19383), eye = color(0xffc452), dark = color(0x302c36);
function lobe(g: T.Group, mat: T.Material, x: number,y: number,z: number,w: number,h: number,d: number) {
  const mesh = new T.Mesh(stone, mat);
  mesh.position.set(x,y,z); mesh.scale.set(w,h,d); g.add(mesh); return mesh;
}
const tail = new T.TubeGeometry(new T.CatmullRomCurve3([
  new T.Vector3(0,3,-4), new T.Vector3(1,1,-8), new T.Vector3(5,1,-9), new T.Vector3(6,2,-12),
]), 7, .56, 5, false);
function swarm() {
  const pack = new T.Group();
  for (const [x,z,yaw] of [[-7,-3,-.55],[6,-4,.63],[0,6,.12]]) {
    const rat = new T.Group(); rat.position.set(x,0,z); rat.rotation.y = yaw;
    lobe(rat,fur,0,4,0,4.8,4.8,7);
    lobe(rat,dark,0,5,5,3.7,3.5,4.5);
    lobe(rat,rose,0,4,9,1,.8,.8);
    for (const side of [-1,1]) {
      lobe(rat,rose,side*2.6,8,3,1.8,2,.9);
      lobe(rat,eye,side*2,6,7,.7,.8,.8);
      lobe(rat,rose,side*3,1,3,1.1,1,2);
    }
    rat.add(new T.Mesh(tail, rose));
    pack.add(rat);
  }
  return pack;
}

export function token(id: string, kind: string) {
  if (kind !== 'summon') return plaque(id, kind !== 'hero');
  if (/rat[-_ ]?swarm|swarm[-_ ]?of[-_ ]?rats/i.test(id)) return swarm();
  // Flying familiars, mechanical constructs and ground companions.
  const g = new T.Group();
  const winged = /hawk|bird|bat|wing|falcon|eagle|spirit|fairy|wasp/.test(id);
  const brass = /bot|decoy|machine|turret|contraption|construct|sentry/.test(id);
  const shell = color(new T.Color().setHSL([...id].reduce((h,c) => (h*31+c.charCodeAt(0))%360,0)/360,.42,.48).getHex());
  const y = winged ? 15 : 7;
  lobe(g,shell,0,y,0,8,8,10);
  lobe(g,brass ? dark : shell,0,y+5,7,6,6,6);
  for (const side of [-1,1]) {
    lobe(g,eye,side*2.7,y+6,11,1.4,1.4,1.4);
    if (winged) lobe(g,fur,side*10,y+3,0,10,2,6).rotation.z = side*.5;
    else {
      for (const z of [-5,5]) lobe(g,dark,side*5,3,z,3,4,3);
      lobe(g,brass ? eye : fur,side*4,y+10,5,2,brass ? 2 : 5,2);
    }
  }
  return g;
}
