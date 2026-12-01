import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSchema } from '../src/schema.js';
import { inferSubsystems } from '../src/subsystem-proposals.js';
import { currentGroupKey, membershipChoices } from '../src/membership-worlds.js';

test('counts scoped memberships and distinguishes declared names from reserved group keys', () => {
  const model = parseSchema(`
    CREATE TABLE sales.orders (id integer PRIMARY KEY);
    CREATE TABLE sales.line (id integer PRIMARY KEY REFERENCES sales.orders);
    CREATE TABLE sales.note (id integer PRIMARY KEY);
    CREATE TABLE inventory.item (id integer PRIMARY KEY);
    COMMENT ON TABLE sales.orders IS '{"subsystem":"pending"}';
    COMMENT ON TABLE inventory.item IS '{"subsystem":"Catalogue"}';
  `);
  const sales = [...model.tables.values()].filter(table => table.schema === 'sales');
  const suggestions = inferSubsystems(model);
  assert.deepEqual(sales.map(currentGroupKey), ['declared:pending', 'pending', 'pending']);
  assert.deepEqual(membershipChoices(sales, null, false), [
    { key: 'declared:pending', before: 1, after: 1 },
    { key: 'pending', before: 2, after: 2 },
  ]);
  assert.deepEqual(membershipChoices(sales, suggestions, true, 'declared:Catalogue'), [
    { key: 'declared:pending', before: 1, after: 2 },
    { key: 'pending', before: 2, after: 1 },
  ]);
});

test('retains a selected empty counterpart when switching either way', () => {
  const model = parseSchema(`
    CREATE TABLE folder (id integer PRIMARY KEY);
    CREATE TABLE file (folder_id integer, name text, PRIMARY KEY(folder_id, name), FOREIGN KEY(folder_id) REFERENCES folder);
  `);
  const suggestions = inferSubsystems(model);
  const tables = [...model.tables.values()];
  const family = { key: 'inferred:' + tables[0].id, before: 0, after: 2 };
  const pending = { key: 'pending', before: 2, after: 0 };
  assert.deepEqual(membershipChoices(tables, suggestions, true), [family]);
  assert.deepEqual(membershipChoices(tables, suggestions, false), [pending]);
  assert.deepEqual(membershipChoices(tables, suggestions, false, family.key), [family, pending]);
  assert.deepEqual(membershipChoices(tables, suggestions, true, pending.key), [family, pending]);
  assert.deepEqual(membershipChoices([], suggestions, true, family.key), []);
});
