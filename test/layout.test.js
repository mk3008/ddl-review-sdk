import assert from 'node:assert/strict';
import test from 'node:test';
import dagre from '@dagrejs/dagre';
import { arrange, cardMetrics, cardWidth, connectionPath } from '../src/layout.js';
import { placeDependencyLayers } from '../src/layered-layout.js';

function fixture(pairs, count = 32) {
  const cards = new Map();
  for (let i = 0; i < count; i++) {
    const id = String(i);
    const card = { table: { id }, summaryHeight: i % 2 ? 40 : 0, columns: ['id', 'parent', 'other'] };
    card.metrics = cardMetrics(card);
    cards.set(id, card);
  }
  const edges = pairs.map(([parent, child], i) => ({
    id: 'e' + i, from: String(child), to: String(parent), fromColumns: ['parent'], toColumns: ['id'],
  }));
  return { cards, edges };
}

test('large dependency layers are repeatable, keep shared parents on the left, and separate every card', () => {
  const pairs = [[0, 1], [0, 2], [1, 3], [2, 3], [3, 4], [3, 4], [4, 4]];
  const { cards, edges } = fixture(pairs);
  const layout = arrange(cards, edges);
  assert.deepEqual(arrange(cards, edges), layout);
  for (const card of cards.values()) {
    const a = layout.nodes.get(card.table.id);
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + cardWidth <= layout.width && a.y + card.metrics.height <= layout.height);
    for (const other of cards.values()) {
      if (card === other) continue;
      const b = layout.nodes.get(other.table.id);
      assert.ok(a.x + cardWidth <= b.x || b.x + cardWidth <= a.x ||
        a.y + card.metrics.height <= b.y || b.y + other.metrics.height <= a.y);
    }
  }
  for (const edge of edges) {
    if (edge.from !== edge.to) assert.ok(layout.nodes.get(edge.to).x < layout.nodes.get(edge.from).x);
    assert.doesNotMatch(connectionPath(edge, layout, cards).d, /undefined|NaN|Infinity/);
  }
});

test('cyclic graphs and graphs with links spanning a layer use the existing layout', () => {
  function usesFallback(pairs) {
    const graph = new dagre.graphlib.Graph().setGraph({}).setDefaultEdgeLabel(() => ({}));
    for (const [a, b] of pairs) graph.setEdge(String(a), String(b));
    for (const id of graph.nodes()) graph.setNode(id, { width: cardWidth, height: 160 });
    assert.equal(placeDependencyLayers(graph, new Map()), false);
    for (const id of graph.nodes()) assert.equal(graph.node(id).x, undefined);
  }
  usesFallback([[0, 1], [1, 2], [2, 0]]);
  usesFallback([[0, 1], [1, 2], [0, 2]]);

  const { cards, edges } = fixture([[0, 1], [1, 2], [2, 0]]);
  assert.equal(arrange(cards, edges).nodes.size, cards.size);
});

test('places roots at the left and each child one rank beyond its deepest parent', () => {
  // A shared child has parents at different depths, plus an unrelated table.
  const { cards, edges } = fixture([[2, 3], [0, 1], [1, 3], [3, 4]], 6);
  const { nodes } = arrange(cards, edges);
  const x = id => nodes.get(String(id)).x;
  assert.equal(x(0), x(2));
  assert.equal(x(0), x(5));
  assert.ok(x(0) < x(1) && x(1) < x(3) && x(3) < x(4));
});

test('keeps incoming and outgoing references forward around a cycle', () => {
  const { cards, edges } = fixture([[0, 1], [1, 2], [2, 1], [1, 3], [2, 3]], 4);
  const { nodes } = arrange(cards, edges);
  const x = id => nodes.get(String(id)).x;
  assert.ok(x(0) < x(1) && x(0) < x(2));
  assert.ok(x(1) < x(3) && x(2) < x(3));
});
