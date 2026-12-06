// Packs the CC0 figure and prop models the table uses into public/models/kit.
// Usage: npm run pack-models -- DIR, where DIR holds the extracted archives:
//   KayKit-Character-Pack-Adventures-1.0-main/  (github.com/KayKit-Game-Assets)
//   KayKit-Character-Pack-Skeletons-1.0-main/
//   mini/  (Kenney Mini Dungeon 2.0, opengameart.org/content/mini-dungeon)
// Characters keep their meshes, skin and one idle clip; everything else is pruned.
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { dedup, prune, resample } from '@gltf-transform/functions';

const source = process.argv[2];
if (!source) throw Error('usage: pack-models DIR');
const out = join(import.meta.dirname, '..', 'public', 'models', 'kit');
mkdirSync(out, { recursive: true });
const io = new NodeIO();

const adventurers = join(source, 'KayKit-Character-Pack-Adventures-1.0-main/addons/kaykit_character_pack_adventures');
const skeletons = join(source, 'KayKit-Character-Pack-Skeletons-1.0-main/addons/kaykit_character_pack_skeletons');
const kenney = join(source, 'mini/Models/GLB format');

const characters: [string, string][] = [
  ...['Barbarian', 'Knight', 'Mage', 'Rogue', 'Rogue_Hooded'].map(n => [join(adventurers, 'Characters/gltf', `${n}.glb`), n] as [string, string]),
  ...['Skeleton_Mage', 'Skeleton_Minion', 'Skeleton_Rogue', 'Skeleton_Warrior'].map(n => [join(skeletons, 'Characters/gltf', `${n}.glb`), n] as [string, string]),
];
for (const [path, name] of characters) {
  const doc = await io.read(path);
  for (const clip of doc.getRoot().listAnimations()) {
    if (clip.getName() === 'Idle') continue;
    for (const sampler of clip.listSamplers()) sampler.dispose();
    for (const channel of clip.listChannels()) channel.dispose();
    clip.dispose();
  }
  await doc.transform(resample(), dedup(), prune());
  await io.write(join(out, `${name.toLowerCase().replace(/_/g, '-')}.glb`), doc);
}

for (const weapon of ['Skeleton_Axe', 'Skeleton_Blade', 'Skeleton_Crossbow', 'Skeleton_Staff', 'Skeleton_Shield_Small_A', 'Skeleton_Shield_Large_B']) {
  const doc = await io.read(join(skeletons, 'Assets/gltf', `${weapon}.gltf`));
  await doc.transform(dedup(), prune());
  await io.write(join(out, `${weapon.toLowerCase().replace(/_/g, '-')}.glb`), doc);
}

const props = ['banner', 'barrel', 'coin', 'column', 'pot', 'rocks', 'stones', 'table', 'trap', 'wood-structure', 'chest', 'gate', 'character-orc', 'character-human'];
for (const prop of props) {
  const doc = await io.read(join(kenney, `${prop}.glb`));
  await doc.transform(dedup(), prune());
  await io.write(join(out, `kenney-${prop}.glb`), doc);
}
console.log(readdirSync(out).length, 'models in', out);
