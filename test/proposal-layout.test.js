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

test('opening boundary cards keeps clear positions and moves only collisions as their rows expand', () => {
  const pinned = new Map([
    ['anchor', { x: 52, y: 118.5 }],
    ['upper', { x: 388, y: 38 }],
    ['lower', { x: 388, y: 174 }],
    ['fixed', { x: 388, y: 620 }],
  ]);
  const layout = { nodes: new Map(pinned), loopSpace: new Map() };
  layout.nodes.set('new', { x: 388, y: 12 });
  const heights = new Map([['anchor', 75], ['upper', 478], ['lower', 478], ['fixed', 95], ['new', 75]]);
  const cards = new Map([...heights].map(([id, height]) => [id, { metrics: { height } }]));
  const resized = new Set(['upper', 'lower']);
  expandProposalLayout(layout, cards, pinned, resized);
  for (const key of ['anchor', 'upper', 'fixed']) assert.deepEqual(layout.nodes.get(key), pinned.get(key));
  assert.equal(layout.nodes.get('lower').x, 388);
  assert.ok(layout.nodes.get('lower').y >= pinned.get('fixed').y + heights.get('fixed'));
  const column = [...layout.nodes].filter(([, { x }]) => x === 388).sort((a, b) => a[1].y - b[1].y);
  for (let i = 1; i < column.length; i++) {
    const [id, point] = column[i - 1];
    assert.ok(column[i][1].y >= point.y + heights.get(id));
  }
  assert.equal(pinned.get('lower').y, 174);
});
