import assert from 'node:assert/strict';
import test from 'node:test';
import { expandProposalLayout } from '../src/proposal-layout.js';
import { cardWidth, selfLoopHeadroom } from '../src/layout.js';

test('keeps existing table coordinates and reserves the full area of a self-reference', () => {
  const pinned = new Map([['parent', { x: 32, y: 130 }]]);
  const layout = {
    nodes: new Map([
      ['parent', { x: 480, y: 60 }],
      ['above', { x: 32, y: 20 }],
      ['next', { x: 32, y: 80 }],
      ['beside', { x: 32 + cardWidth + 12, y: 125 }],
      ['far', { x: 720, y: 30 }],
    ]),
    loopSpace: new Map([['parent', 50], ['beside', 48]]),
  };
  const cards = new Map([...layout.nodes.keys()].map(id => [id, { metrics: { height: 30 } }]));
  expandProposalLayout(layout, cards, pinned);
  assert.deepEqual(layout.nodes.get('parent'), pinned.get('parent'));
  assert.deepEqual(layout.nodes.get('above'), { x: 32, y: 20 });
  assert.deepEqual(layout.nodes.get('far'), { x: 720, y: 30 });
  assert.equal(layout.nodes.get('next').x, 32);
  assert.ok(layout.nodes.get('next').y >= 160);
  assert.ok(layout.nodes.get('beside').y - selfLoopHeadroom(layout.loopSpace, 'beside') >= 160);
});
