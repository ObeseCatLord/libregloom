import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Vector3 } from 'three';
import { chestLook } from '../../src/art/prop-look';
import { thresholdYaw } from '../../src/art/scenario-board';
import { token } from '../../src/art/skin/tokens';
import { zipSync } from 'fflate';
import { modelFor, readPack, portrait } from '../../src/art/skin/figures';

test('door spans the approach and ignores distant tiles', () => {
  assert.equal(thresholdYaw(10, 0, [{ x: 58, z: 0 }, { x: 10, z: 120 }], 0, 48), Math.PI / 2);
  assert.equal(thresholdYaw(0, 0, [{ x: 0, z: -48 }, { x: 0, z: 48 }], .7, 48), .7);
});
test('small chest, optional class model and three separate rat miniatures', () => {
  const size = new Box3().setFromObject(chestLook()).getSize(new Vector3());
  assert.ok(size.x < .8 && size.z < .6 && size.y > .3 && size.y < .5);
  assert.equal(modelFor('mindthief', 'hero'), 'Mindthief');
  const swarm = token('mindthief:rat-swarm', 'summon');
  assert.equal(swarm.children.length, 3);
  assert.ok(swarm.children.every(rat => rat.children.length >= 9));
});


test('standee ZIP keeps editions and summons separate and drops invalid images', async () => {
  const png = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const pack = await readPack(zipSync({
    'gloomhaven 2e/living bones.png': png, 'frosthaven/living bones.png': png,
    'frosthaven/summons/living bones.png': png, 'gloomhaven 2e/wildfury.png': png,
    'frosthaven/crossover classes/bruiser.png': png, 'gloomhaven 2e/bad.png': new Uint8Array(1),
    '../unrelated.png': png,
  }));
  assert.equal(pack.cards?.size, 5);
  assert.equal(pack.problems.length, 1);
  const gh = portrait(pack, 'living-bones', 'monster');
  assert.ok(gh);
  assert.notEqual(gh, portrait(pack, 'living-bones', 'monster', 'fh'));
  assert.notEqual(gh, portrait(pack, 'hero:living-bones', 'summon'));
  assert.ok(portrait(pack, 'two-mini', 'hero'));
  assert.ok(portrait(pack, 'bruiser', 'hero'));
  assert.equal(portrait(pack, 'unknown', 'hero'), undefined);
  assert.equal(modelFor('mindthief:rat-swarm', 'summon'), 'Rat-Swarm');
  for (const id of ['demolitionist', 'red-guard', 'voidwarden', 'hatchet']) assert.equal(modelFor(id, 'hero')?.toLowerCase(), id);
});
