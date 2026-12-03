import assert from 'node:assert/strict';
import test from 'node:test';
import { describeSelection, layoutDiagram, parseSchema, resolveEvidence } from '../src/engine.js';

test('filters, folds and moves cards while preserving physical references and FK routes', () => {
  const model = parseSchema(`
    CREATE TABLE specimen (id integer primary key, parent integer references specimen(id));
    CREATE TABLE reading (specimen_id integer references specimen(id));
    CREATE TABLE site (id integer);
  `, { dialect: 'sqlite' });
  const [specimen, reading, site] = [...model.tables.keys()];
  const [self, link] = model.edges;
  const cards = new Map([[specimen, { columns: [], summaryHeight: 12 }], [reading, { external: true }]]);
  const diagram = layoutDiagram(model, { cards, positions: new Map([[specimen, { x: 50, y: 110 }]]) });
  const node = diagram.nodes.get(specimen);
  assert.deepEqual([...diagram.nodes.keys()], [specimen, reading]);
  assert.equal(node.width, 216);
  assert.equal(node.height, 56);
  assert.match(diagram.route(self.id).d, / A /);
  const initial = diagram.route(link.id);
  assert.match(initial.d, /^M 266 131 C /);
  assert.ok(diagram.moveTable(specimen, { x: 60, y: 130 }));
  assert.match(diagram.route(link.id).d, /^M 276 151 C /);
  assert.notDeepEqual(diagram.route(link.id).labels, initial.labels);
  assert.equal(diagram.moveTable(site, { x: 50, y: 60 }), false);
  assert.equal(diagram.moveTable(specimen, { x: NaN, y: 50 }), false);
  assert.equal(node.y, 130);
  const partial = layoutDiagram(model, { edgeIds: new Set([link.id]) });
  assert.equal(partial.route(self.id), null);
  assert.ok(partial.route(link.id));
  assert.equal(layoutDiagram(model, { cards: new Map([[specimen, {}]]) }).route(link.id), null);
  assert.equal(layoutDiagram(model, { cards: new Map() }).nodes.size, 0);
  assert.equal(resolveEvidence(model, describeSelection(model, null, link.id)).edge.id, link.id);
});
