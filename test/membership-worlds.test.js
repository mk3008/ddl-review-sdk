import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSchema } from '../src/schema.js';
import { inferSubsystems } from '../src/subsystem-proposals.js';
import { currentGroupKey, membershipChoices, selectMembership } from '../src/membership-worlds.js';

test('counts scoped memberships and distinguishes declared names from the unassigned bucket', () => {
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
    { key: 'declared:pending', before: 1, after: 1, status: null },
    { key: 'pending', before: 2, after: 2, status: null },
  ]);
  assert.deepEqual(membershipChoices(sales, suggestions, true, model.tables.values()), [
    { key: 'declared:pending', before: 1, after: 2, status: 'changed' },
    { key: 'pending', before: 2, after: 1, status: null },
  ]);
});

test('shows only groups with active members and maps an inferred family back to unassigned', () => {
  const model = parseSchema(`
    CREATE TABLE folder (id integer PRIMARY KEY);
    CREATE TABLE file (folder_id integer, name text, PRIMARY KEY(folder_id, name), FOREIGN KEY(folder_id) REFERENCES folder);
  `);
  const suggestions = inferSubsystems(model);
  const tables = [...model.tables.values()];
  const family = { key: 'inferred:' + tables[0].id, before: 0, after: 2, status: 'new' };
  const pending = { key: 'pending', before: 2, after: 0, status: null };
  const proposed = membershipChoices(tables, suggestions, true);
  const current = membershipChoices(tables, suggestions, false);
  assert.deepEqual(proposed, [family]);
  assert.deepEqual(current, [pending]);
  assert.equal(selectMembership(current, null, family.key, tables, suggestions, false), pending.key);
  assert.equal(selectMembership(proposed, null, pending.key, tables, suggestions, true), family.key);
  assert.deepEqual(membershipChoices([], suggestions, true, tables), []);
  assert.equal(selectMembership([], family.key, pending.key, [], suggestions, true), null);
});

test('splits a subsystem into direct memberships and keeps only its residual tables under the former name', () => {
  const model = parseSchema(`
    CREATE TABLE billing.orders (id integer PRIMARY KEY);
    CREATE TABLE billing.line (id integer PRIMARY KEY REFERENCES billing.orders);
    CREATE TABLE ledger.invoice (id integer PRIMARY KEY);
    CREATE TABLE ledger.item (id integer PRIMARY KEY REFERENCES ledger.invoice);
    CREATE TABLE billing.code (id integer PRIMARY KEY);
    COMMENT ON TABLE billing.orders IS '{"subsystem":"Sales"}';
    COMMENT ON TABLE billing.line IS '{"subsystem":"Sales"}';
    COMMENT ON TABLE ledger.invoice IS '{"subsystem":"Sales"}';
    COMMENT ON TABLE ledger.item IS '{"subsystem":"Sales"}';
    COMMENT ON TABLE billing.code IS '{"subsystem":"Sales"}';
  `);
  const suggestions = inferSubsystems(model);
  const tables = [...model.tables.values()];
  const group = name => suggestions.tables.get(tables.find(table => table.name === name).id).group;
  const sales = 'declared:Sales';
  const orders = { key: group('orders'), before: 0, after: 2, status: 'new' };
  const invoice = { key: group('invoice'), before: 0, after: 2, status: 'new' };
  assert.deepEqual(membershipChoices(tables, suggestions, false), [{ key: sales, before: 5, after: 1, status: null }]);
  assert.deepEqual(membershipChoices(tables, suggestions, true), [
    { key: sales, before: 5, after: 1, status: 'changed' }, orders, invoice,
  ]);
  const billing = tables.filter(table => table.schema === 'billing');
  assert.deepEqual(membershipChoices(billing, suggestions, true, tables), [
    { key: sales, before: 3, after: 1, status: 'changed' }, orders,
  ]);
  const ledger = tables.filter(table => table.schema === 'ledger');
  assert.deepEqual(membershipChoices(ledger, suggestions, true, tables), [invoice]);
});

test('marks both sides of a move or equal-sized swap, including changes beyond the active schema', () => {
  const tables = ['A', 'A', 'B', 'B', 'C', 'C'].map((subsystem, id) => ({ id, meta: { subsystem } }));
  const suggestions = { tables: new Map([
    [1, { group: 'declared:B' }],
    [3, { group: 'declared:A' }],
  ]) };
  const scoped = [tables[0], tables[2], tables[4]];
  assert.deepEqual(membershipChoices(scoped, suggestions, true, tables), [
    { key: 'declared:A', before: 1, after: 1, status: 'changed' },
    { key: 'declared:B', before: 1, after: 1, status: 'changed' },
    { key: 'declared:C', before: 1, after: 1, status: 'unchanged' },
  ]);
  assert.deepEqual(membershipChoices([tables[1]], suggestions, true, tables), [
    { key: 'declared:B', before: 0, after: 1, status: 'changed' },
  ]);
  assert.deepEqual(membershipChoices(tables.values(), suggestions, true).map(row => [row.before, row.after, row.status]), [
    [2, 2, 'changed'], [2, 2, 'changed'], [2, 2, 'unchanged'],
  ]);
});

test('omits merged-away groups and selects the largest overlap when no saved group survives', () => {
  const tables = ['B', 'B', 'C', 'A'].map((subsystem, id) => ({ id, meta: { subsystem } }));
  const suggestions = { tables: new Map(tables.slice(0, 3).map(table => [table.id, { group: 'declared:C' }])) };
  const current = membershipChoices(tables, suggestions, false);
  const proposed = membershipChoices(tables, suggestions, true);
  assert.deepEqual(proposed, [
    { key: 'declared:A', before: 1, after: 1, status: 'unchanged' },
    { key: 'declared:C', before: 1, after: 3, status: 'changed' },
  ]);
  assert.equal(selectMembership(proposed, null, 'declared:B', tables, suggestions, true), 'declared:C');
  assert.equal(selectMembership(current, 'declared:B', 'declared:C', tables, suggestions, false), 'declared:B');
  for (const table of tables.slice(0, 3)) suggestions.tables.set(table.id, { group: 'inferred:bc' });
  assert.deepEqual(membershipChoices(tables, suggestions, true).map(row => row.status), ['unchanged', 'new']);
  assert.equal(selectMembership(current, null, 'inferred:bc', tables, suggestions, false), 'declared:B');
});
