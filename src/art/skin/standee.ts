// Directional cardboard standees: a hand-registered turnaround sheet of five views (front to back, the other three
// sides mirrored) cut into one texture per view, and a card that picks the view facing the camera. Ported from the
// approved studies. Local reference-based sheets are kept out of version control.
import * as T from 'three';

interface Sheet { mirror?: number[]; file?: string; rows?: number[]; height: number; top: number; bottom: number; anchors: number[]; edges: number[] }
// Source windows are hand registered to the boots. Uneven gutters and broad shoulders mean equal fifths would cut off
// parts of adjacent poses. `height` is the figure's height in study units.
export const SHEETS: Record<string, Sheet> = {
  Cultist: { height: 42, top: 10, bottom: 714, anchors: [238, 660, 1057, 1496, 1938], edges: [0, 453, 880, 1270, 1700, 2172] },
  Earth: { height: 38, top: 125, bottom: 588, anchors: [226, 670, 1064, 1512, 1942], edges: [0, 467, 910, 1255, 1692, 2172] },
  Night: { height: 52, top: 0, bottom: 720, anchors: [222, 652, 1064, 1504, 1954], edges: [0, 455, 876, 1268, 1701, 2172] },
  Frost: { height: 55, top: 0, bottom: 705, anchors: [215, 650, 1072, 1512, 1957], edges: [0, 445, 883, 1260, 1715, 2172] },
  'black-imp': { height: 27, top: 133, bottom: 595, rows: [592, 595, 592, 594, 593], anchors: [233, 667, 1082, 1490, 1940], edges: [0, 453, 885, 1272, 1709, 2172] },
  'candlekeeper-trice': { height: 44, top: 26, bottom: 693, rows: [688, 693, 691, 690, 684], anchors: [190, 688, 1075, 1514, 1951], edges: [0, 460, 892, 1284, 1729, 2172] },
  'cave-bear': { height: 47, top: 169, bottom: 566, rows: [566, 566, 564, 564, 564], anchors: [195, 592, 1022, 1560, 1991], edges: [0, 381, 794, 1358, 1801, 2172] },
  'chaos-demon': { height: 46, top: 65, bottom: 658, rows: [658, 658, 656, 652, 656], anchors: [258, 695, 1138, 1490, 1918], edges: [0, 475, 912, 1285, 1709, 2172] },
  'crystal-rot': { height: 44, top: 12, bottom: 710, rows: [710, 709, 709, 710, 710], anchors: [196, 637, 1056, 1504, 1984], edges: [0, 475, 912, 1311, 1707, 2172] },
  'deep-terror': { height: 44, top: 77, bottom: 638, rows: [636, 637, 637, 637, 638], anchors: [229, 674, 1059, 1494, 1940], edges: [0, 460, 906, 1260, 1712, 2172] },
  'doomcannon': { height: 32, mirror: [0, 1, 2], top: 138, bottom: 591, rows: [589, 591, 591, 591, 589], anchors: [224, 661, 1105, 1518, 1947], edges: [0, 434, 871, 1312, 1740, 2172] },
  'ancient-artillery': { file: 'doomcannon', height: 30, mirror: [0, 1, 2], top: 138, bottom: 591, rows: [589, 591, 591, 591, 589], anchors: [224, 661, 1105, 1518, 1947], edges: [0, 434, 871, 1312, 1740, 2172] },
  'first-shield-harmon': { height: 44, top: 31, bottom: 693, rows: [689, 693, 691, 692, 691], anchors: [232, 678, 1080, 1498, 1937], edges: [0, 450, 874, 1271, 1705, 2172] },
  'flame-demon': { height: 44, top: 21, bottom: 684, rows: [684, 678, 678, 679, 679], anchors: [214, 651, 1088, 1526, 1962], edges: [0, 433, 870, 1303, 1740, 2172] },
  'forest-imp': { height: 26, top: 36, bottom: 660, rows: [659, 659, 659, 660, 658], anchors: [237, 679, 1078, 1497, 1915], edges: [0, 460, 885, 1250, 1697, 2172] },
  'giant-viper': { height: 32, top: 58, bottom: 644, rows: [644, 644, 636, 643, 644], anchors: [202, 615, 1047, 1510, 1964], edges: [0, 421, 813, 1315, 1732, 2172] },
  'harrower-infester': { height: 44, top: 28, bottom: 706, rows: [706, 705, 705, 703, 705], anchors: [229, 658, 1078, 1478, 1949], edges: [0, 459, 900, 1273, 1703, 2172] },
  'hound': { height: 27, top: 145, bottom: 553, rows: [553, 553, 553, 553, 553], anchors: [187, 554, 1018, 1594, 2004], edges: [0, 350, 771, 1394, 1824, 2172] },
  'inox-archer': { height: 44, top: 28, bottom: 690, rows: [688, 690, 690, 690, 687], anchors: [228, 673, 1077, 1528, 1978], edges: [0, 471, 901, 1292, 1720, 2172] },
  'inox-bodyguard': { height: 51, top: 29, bottom: 705, rows: [703, 705, 705, 705, 703], anchors: [231, 657, 1060, 1507, 1939], edges: [0, 485, 905, 1277, 1690, 2172] },
  'inox-guard': { height: 44, top: 11, bottom: 709, rows: [707, 707, 709, 709, 705], anchors: [238, 679, 1073, 1518, 1935], edges: [0, 487, 911, 1275, 1712, 2172] },
  'inox-priest': { height: 44, top: 13, bottom: 696, rows: [693, 695, 696, 696, 693], anchors: [266, 712, 1096, 1481, 1889], edges: [0, 471, 910, 1277, 1692, 2172] },
  'jekserah': { height: 44, top: 27, bottom: 680, rows: [680, 680, 680, 680, 679], anchors: [241, 699, 1114, 1521, 1951], edges: [0, 452, 907, 1269, 1705, 2172] },
  'living-spirit': { height: 44, top: 27, bottom: 702, rows: [702, 694, 690, 692, 702], anchors: [186, 585, 1008, 1465, 1986], edges: [0, 439, 872, 1285, 1745, 2172] },
  'lurker-soldier': { height: 44, top: 96, bottom: 629, rows: [629, 629, 629, 626, 628], anchors: [231, 653, 1071, 1503, 1940], edges: [0, 448, 878, 1292, 1718, 2172] },
  'merciless-taskmaster': { height: 44, top: 45, bottom: 676, rows: [676, 676, 676, 676, 675], anchors: [256, 708, 1114, 1518, 1932], edges: [0, 453, 908, 1286, 1705, 2172] },
  'ooze': { height: 22, top: 140, bottom: 572, rows: [572, 569, 569, 569, 566], anchors: [239, 679, 1080, 1493, 1936], edges: [0, 471, 895, 1275, 1706, 2172] },
  'prime-demon': { height: 55, mirror: [0, 1, 2, 3, 4], top: 70, bottom: 628, rows: [628, 628, 628, 628, 628], anchors: [222, 676, 1147, 1541, 1966], edges: [0, 445, 921, 1314, 1712, 2172] },
  'rending-drake': { height: 44, top: 72, bottom: 621, rows: [621, 621, 619, 621, 616], anchors: [195, 627, 1039, 1508, 1992], edges: [0, 404, 849, 1303, 1775, 2172] },
  'savvas-icestorm': { height: 44, top: 16, bottom: 705, rows: [703, 705, 703, 703, 703], anchors: [251, 706, 1092, 1492, 1912], edges: [0, 456, 890, 1265, 1699, 2172] },
  'savvas-lavaflow': { height: 44, top: 17, bottom: 678, rows: [674, 677, 678, 677, 674], anchors: [235, 677, 1117, 1535, 1938], edges: [0, 436, 870, 1292, 1713, 2172] },
  'snow-imp': { height: 27, top: 29, bottom: 659, rows: [659, 659, 655, 655, 655], anchors: [251, 685, 1081, 1518, 1935], edges: [0, 469, 902, 1301, 1726, 2172] },
  'spitting-drake': { height: 44, top: 17, bottom: 687, rows: [687, 687, 686, 684, 683], anchors: [235, 669, 1084, 1518, 1933], edges: [0, 445, 869, 1290, 1721, 2172] },
  'stone-construct': { height: 43, top: 38, bottom: 662, rows: [662, 662, 662, 662, 660], anchors: [240, 705, 1084, 1486, 1927], edges: [0, 486, 925, 1247, 1683, 2172] },
  'sun-demon': { height: 51, top: 33, bottom: 693, rows: [691, 693, 693, 693, 691], anchors: [238, 665, 1078, 1497, 1938], edges: [0, 473, 903, 1311, 1703, 2172] },
  'the-betrayer': { height: 44, top: 55, bottom: 670, rows: [670, 667, 667, 667, 667], anchors: [272, 705, 1084, 1499, 1925], edges: [0, 493, 909, 1275, 1690, 2172] },
  'the-colorless': { height: 44, top: 30, bottom: 686, rows: [684, 684, 684, 686, 684], anchors: [241, 709, 1092, 1490, 1937], edges: [0, 477, 918, 1284, 1702, 2172] },
  'the-dark-rider': { height: 44, top: 119, bottom: 598, rows: [595, 598, 595, 598, 593], anchors: [225, 642, 1063, 1578, 1969], edges: [0, 409, 830, 1375, 1782, 2172] },
  'the-elder-drake': { height: 53, top: 42, bottom: 683, rows: [683, 683, 682, 679, 679], anchors: [215, 631, 1040, 1507, 1951], edges: [0, 445, 871, 1303, 1716, 2172] },
  'vermling-priest': { height: 31, top: 69, bottom: 629, rows: [629, 629, 629, 629, 629], anchors: [236, 684, 1068, 1495, 1950], edges: [0, 455, 890, 1298, 1742, 2172] },
  'wind-demon': { height: 49, top: 33, bottom: 662, rows: [661, 661, 662, 662, 656], anchors: [226, 671, 1054, 1494, 1948], edges: [0, 431, 855, 1301, 1715, 2172] },
};
const turn = Math.PI / 4;

export interface Turnaround { unit: string; geometry: T.PlaneGeometry; materials: T.MeshBasicMaterial[]; height: number; dispose(): void }

/** Cuts a turnaround sheet image (already decoded) into its five views. */
export function cutTurnaround(image: CanvasImageSource, unit: string): Turnaround {
  const { height, top, bottom, anchors, edges, rows } = SHEETS[unit];
  const width = Math.max(...anchors.map((x, i) => Math.max(x - edges[i], edges[i + 1] - x))) * 2;
  const geometry = new T.PlaneGeometry((height * width) / (bottom - top), height).translate(0, height / 2, 0);
  const textures: T.CanvasTexture[] = [];
  const materials = anchors.map((x, i) => {
    const canvas = document.createElement('canvas');
    canvas.height = 140;
    const scale = canvas.height / (bottom - top);
    canvas.width = Math.round(width * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    const w = edges[i + 1] - edges[i];
    // Normalize left-facing source views before the camera selects a direction.
    if (SHEETS[unit].mirror?.includes(i)) ctx.setTransform(-1, 0, 0, 1, canvas.width, 0);
    ctx.drawImage(image, edges[i], top + (rows?.[i] ?? bottom) - bottom, w, bottom - top, canvas.width / 2 + (edges[i] - x) * scale, 0, w * scale, canvas.height);
    const tex = new T.CanvasTexture(canvas);
    tex.colorSpace = T.SRGBColorSpace;
    tex.magFilter = T.NearestFilter;
    tex.minFilter = T.LinearMipmapLinearFilter;
    textures.push(tex);
    return new T.MeshBasicMaterial({ map: tex, alphaTest: 0.47, side: T.DoubleSide, toneMapped: false });
  });
  return { unit, geometry, materials, height, dispose() { geometry.dispose(); for (const t of textures) t.dispose(); for (const m of materials) m.dispose(); } };
}

export interface Cutout { root: T.Group; card: T.Mesh; face(foot: T.Vector3, yaw: number, camera: T.Camera, flat?: boolean): number; materials: T.MeshBasicMaterial[] }
/**
 * One standee instance with its own view history. `face` takes the figure's foot in world space and its heading, so it
 * works however deeply the card is nested; call it after movement and camera updates and before rendering.
 */
export function cutout({ geometry, materials }: Turnaround, opacity = 1): Cutout {
  // A see-through copy owns its materials (the textures stay shared).
  const own = opacity < 1 ? materials.map(m => { const c = m.clone(); c.transparent = true; c.opacity = opacity; c.depthWrite = false; return c; }) : materials;
  const root = new T.Group();
  const card = new T.Mesh(geometry, own[0]);
  card.userData.ghosted = opacity < 1;
  root.add(card);
  let last: number | undefined, heading: number | undefined;
  const face = (foot: T.Vector3, headingYaw: number, camera: T.Camera, flat = false) => {
    const dx = camera.position.x - foot.x, dz = camera.position.z - foot.z;
    const yaw = Math.atan2(dx, dz) - headingYaw;
    const delta = Math.atan2(Math.sin(-yaw), Math.cos(-yaw));
    // A small angular dead band prevents flicker on sector boundaries.
    const change = delta - (last ?? 0) * turn;
    if (last === undefined || heading !== headingYaw || Math.abs(Math.atan2(Math.sin(change), Math.cos(change))) > turn * 0.56) last = Math.round(delta / turn);
    heading = headingYaw;
    const slot = flat ? (Math.cos(yaw) < 0 ? 4 : 0) : last;
    card.material = own[Math.abs(slot)];
    card.scale.x = slot < 0 ? -1 : 1;
    // Tilt partway toward high cameras so overhead figures stay legible; rotation is around the feet.
    const pitch = Math.atan2(camera.position.y - foot.y, Math.hypot(dx, dz));
    card.rotation.set(flat ? 0 : -pitch * 0.53, flat ? 0 : yaw, 0, 'YXZ');
    return (slot + 8) % 8;
  };
  return { root, card, face, materials: own };
}

// Decode on first placement so a single encounter never preloads the full bestiary.
const pending = new Map<string, Promise<Turnaround>>();
declare const __LOCAL_STANDEES__: string[];
const available = new Set(typeof __LOCAL_STANDEES__ === 'undefined' ? [] : __LOCAL_STANDEES__);
export function hasSheet(unit: string) {
  return Object.hasOwn(SHEETS, unit) && available.has(`${SHEETS[unit].file ?? unit}.png`);
}
export function loadSheet(unit: string) {
  if (!pending.has(unit)) {
    const image = new Image();
    image.src = `/private/gh2e-art/directional/${SHEETS[unit].file ?? unit}.png`;
    pending.set(unit, image.decode().then(() => cutTurnaround(image, unit)));
  }
  return pending.get(unit)!;
}
