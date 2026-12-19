import { test } from 'node:test';
import { readHalf } from '../../src/engine/hero-read';
test('dbg', () => {
  const r = readHalf({ text: '', actions: [{ type: 'attack', value: 9, subActions: [{ type: 'range', value: 3 }] }, { type: 'custom', value: '', text: 'For each target killed, gain Experience and create one 1-hex obstacle tile in the featureless hex they occupied.' }] } as never);
  console.log(JSON.stringify(r.acts));
});
