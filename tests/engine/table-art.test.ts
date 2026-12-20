import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Vector3 } from 'three';
import { chestLook } from '../../src/art/prop-look';
import { thresholdYaw } from '../../src/art/scenario-board';
import { token } from '../../src/art/skin/tokens';
import { modelFor } from '../../src/art/skin/figures';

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
