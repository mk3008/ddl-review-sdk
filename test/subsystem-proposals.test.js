import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSchema } from '../src/schema.js';
import { inferSubsystems } from '../src/subsystem-proposals.js';

const id = name => JSON.stringify(['public', name]);

test('uses identifying FKs as evidence and keeps shared lookups and bridges pending', () => {
  const model = parseSchema(`
    CREATE TABLE orders (id integer PRIMARY KEY);
    CREATE TABLE shipments (id integer PRIMARY KEY);
    CREATE TABLE products (id integer PRIMARY KEY);
    CREATE TABLE order_line (order_id integer REFERENCES orders, seq integer, product_id integer REFERENCES products, PRIMARY KEY (order_id, seq));
    CREATE TABLE shipment_line (shipment_id integer REFERENCES shipments, seq integer, product_id integer REFERENCES products, PRIMARY KEY (shipment_id, seq));
    CREATE TABLE allocation (order_id integer REFERENCES orders, shipment_id integer REFERENCES shipments, PRIMARY KEY (order_id, shipment_id));
    CREATE TABLE allocation_note (o integer, s integer, seq integer, PRIMARY KEY (o,s,seq), FOREIGN KEY (o,s) REFERENCES allocation);
    CREATE TABLE order_note (id integer PRIMARY KEY, order_id integer REFERENCES orders);
    CREATE TABLE category (id integer PRIMARY KEY, parent_id integer REFERENCES category);
    COMMENT ON TABLE orders IS '{"subsystem":"Sales"}';
    COMMENT ON TABLE shipments IS '{"subsystem":"Shipping"}';
  `);
  const { groups, tables } = inferSubsystems(model);
  const get = name => tables.get(id(name));
  assert.equal(get('orders').status, 'declared');
  assert.equal(get('shipments').status, 'declared');
  for (const [child, parent] of [['order_line', 'orders'], ['shipment_line', 'shipments']]) {
    assert.equal(get(child).status, 'suggested');
    assert.equal(get(child).reason, 'identifying');
    assert.equal(get(child).group, get(parent).group);
    assert.deepEqual(get(child).edges, [model.edges.find(edge => edge.from === id(child) && edge.to === id(parent))]);
    assert.deepEqual(new Set(groups.get(get(child).group).members), new Set([id(child), id(parent)]));
  }
  for (const name of ['products', 'allocation', 'allocation_note']) {
    assert.equal(get(name).reason, 'conflict');
    assert.equal(get(name).status, 'pending');
  }
  assert.deepEqual(get('products').edges.map(edge => edge.from), [id('order_line'), id('shipment_line')]);
  assert.equal(get('category').reason, 'isolated');
  assert.deepEqual(get('category').edges, []);
  assert.equal(get('order_note').reason, 'weak');
  assert.equal(model.tables.get(id('order_line')).meta.subsystem, undefined);
});

test('proposes unlabelled families with stable names and handles cycles and shared ancestors', () => {
  const statements = [
    'CREATE TABLE basket (id int PRIMARY KEY)',
    'CREATE TABLE line (id int PRIMARY KEY REFERENCES basket)',
    'CREATE TABLE item_copy (id int PRIMARY KEY REFERENCES basket)',
    'CREATE TABLE split (line_id int REFERENCES line, copy_id int REFERENCES item_copy, PRIMARY KEY (line_id,copy_id))',
    'CREATE TABLE pair_a (id int PRIMARY KEY REFERENCES pair_b)',
    'CREATE TABLE pair_b (id int PRIMARY KEY REFERENCES pair_a)',
    'CREATE TABLE bridge (a int REFERENCES basket, b int REFERENCES pair_a, PRIMARY KEY(a,b))',
  ];
  function inspect(input) {
    const { tables, groups } = inferSubsystems(parseSchema(input.join(';') + ';'));
    const basket = groups.get(tables.get(id('basket')).group);
    const pair = groups.get(tables.get(id('pair_a')).group);
    assert.equal(basket.kind, 'inferred');
    assert.equal(basket.tableId, id('basket'));
    assert.deepEqual(basket.members, ['basket','item_copy','line','split'].map(id));
    assert.equal(tables.get(id('split')).edges.length, 2);
    assert.equal(tables.get(id('basket')).reason, 'unanchored');
    assert.equal(pair.tableId, id('pair_a'));
    assert.deepEqual(pair.members, ['pair_a','pair_b'].map(id));
    assert.equal(tables.get(id('bridge')).status, 'pending');
    return groups;
  }
  assert.deepEqual(inspect(statements), inspect(statements.toReversed()));
});

test('requires every FK column in the child PK and preserves explicitly declared exceptions', () => {
  const model = parseSchema(`
    CREATE TABLE ledger (book integer, seq integer, PRIMARY KEY(book,seq));
    CREATE TABLE entry (book integer, seq integer, line integer, PRIMARY KEY(book,line), FOREIGN KEY (book,seq) REFERENCES ledger);
    CREATE TABLE change (book integer, seq integer, PRIMARY KEY(book,seq), FOREIGN KEY (book,seq) REFERENCES ledger);
    CREATE TABLE history (book integer, seq integer, PRIMARY KEY(book,seq), FOREIGN KEY (book,seq) REFERENCES change);
    COMMENT ON TABLE ledger IS '{"subsystem":"Ledger"}';
    COMMENT ON TABLE change IS '{"subsystem":"Audit"}';
  `);
  const { tables } = inferSubsystems(model);
  assert.equal(tables.get(id('entry')).status, 'pending');
  assert.equal(tables.get(id('change')).status, 'declared');
  assert.notEqual(tables.get(id('change')).group, tables.get(id('ledger')).group);
  assert.equal(tables.get(id('history')).group, tables.get(id('change')).group);
  assert.deepEqual(tables.get(id('history')).edges[0].fromColumns, ['book', 'seq']);
});
