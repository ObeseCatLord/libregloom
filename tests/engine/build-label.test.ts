import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkoutLabel, commitLabel, labelScript } from '../../tools/lib/build-label';

const git = (head: string, dirty: string) => (command: string) => {
  if (command.startsWith('git rev-parse')) return `${head}\n`;
  if (command.startsWith('git status')) return dirty;
  throw Error('unexpected');
};

test('the dev label is the commit, with +dirty when tracked files differ', () => {
  assert.equal(checkoutLabel(git('94f0809', '')), '94f0809');
  assert.equal(checkoutLabel(git('94f0809', ' M src/play/main.ts\n')), '94f0809+dirty');
  assert.equal(commitLabel(git('daacb00', ' M x')), 'daacb00', 'a build keeps the bare commit');
});

test('without git the label is "dev"', () => {
  const none = () => { throw Error('not a repository'); };
  assert.equal(commitLabel(none), 'dev');
  assert.equal(checkoutLabel(none), 'dev');
});

test('the label follows the checkout: each call reads git again', () => {
  let head = 'aaaaaaa';
  const run = (c: string) => (c.startsWith('git rev-parse') ? head : '');
  assert.equal(checkoutLabel(run), 'aaaaaaa');
  head = 'bbbbbbb';
  assert.equal(checkoutLabel(run), 'bbbbbbb');
  assert.match(labelScript('bbbbbbb+dirty'), /^window\.__LIBREGLOOM_BUILD_LIVE__="bbbbbbb\+dirty";$/);
});
