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

function declarations(names, subsystem = 'Sales') {
  return names.map(name => `COMMENT ON TABLE ${name} IS '${JSON.stringify({ subsystem })}'`);
}

test('splits two identified families inside one declared subsystem and leaves ambiguous tables at the parent', () => {
  const ddl = [
    'CREATE TABLE purchase (id int PRIMARY KEY)',
    'CREATE TABLE invoice (id int PRIMARY KEY, purchase_id int REFERENCES purchase)',
    'CREATE TABLE product (id int PRIMARY KEY)',
    'CREATE TABLE purchase_line (p int REFERENCES purchase, n int, item int REFERENCES product, PRIMARY KEY (p,n))',
    'CREATE TABLE invoice_line (i int REFERENCES invoice, n int, item int REFERENCES product, PRIMARY KEY (i,n))',
    'CREATE TABLE reconciliation (p int REFERENCES purchase, i int REFERENCES invoice, PRIMARY KEY (p,i))',
    'CREATE TABLE other (id int PRIMARY KEY REFERENCES purchase)',
    ...declarations(['purchase', 'invoice', 'purchase_line', 'product', 'reconciliation']),
    ...declarations(['other'], 'Elsewhere'),
  ];
  function analyze(statements) {
    const model = parseSchema(statements.join(';') + ';');
    const { groups, tables } = inferSubsystems(model);
    for (const [parent, child] of [['purchase', 'purchase_line'], ['invoice', 'invoice_line']]) {
      const rootId = id(parent);
      const key = 'split:' + JSON.stringify(['declared:Sales', rootId]);
      assert.deepEqual(groups.get(key), {
        kind: 'split', parentKey: 'declared:Sales', tableId: rootId, members: [rootId, id(child)].sort(),
      });
      const evidence = model.edges.find(edge => edge.to === rootId && edge.from === id(child));
      for (const name of [parent, child]) {
        assert.deepEqual(tables.get(id(name)), { group: key, status: 'suggested', reason: 'split', edges: [evidence] });
      }
    }
    assert.deepEqual(groups.get('declared:Sales').members, ['product', 'reconciliation'].map(id));
    assert.equal(tables.get(id('reconciliation')).group, 'declared:Sales');
    assert.equal(tables.get(id('product')).group, 'declared:Sales');
    assert.equal(tables.get(id('other')).group, 'declared:Elsewhere');
    assert.equal(model.tables.get(id('purchase')).meta.subsystem, 'Sales');
    assert.equal(model.tables.get(id('invoice_line')).meta.subsystem, undefined);
    return groups;
  }
  const reversed = ddl.toReversed();
  assert.deepEqual(analyze(ddl), analyze([
    ...reversed.filter(statement => statement.startsWith('CREATE')),
    ...reversed.filter(statement => statement.startsWith('COMMENT')),
  ]));
});

test('supports independent surrogate-key detail chains without including shared lookups', () => {
  const statements = [
    'CREATE TABLE purchase (id int PRIMARY KEY)',
    'CREATE TABLE purchase_line (id int PRIMARY KEY, p int REFERENCES purchase)',
    'CREATE TABLE purchase_note (id int PRIMARY KEY, line int REFERENCES purchase_line)',
    'CREATE TABLE invoice (id int PRIMARY KEY)',
    'CREATE TABLE invoice_line (id int PRIMARY KEY, i int REFERENCES invoice)',
    'CREATE TABLE currency (id int PRIMARY KEY)',
    'CREATE TABLE fee (id int PRIMARY KEY, currency int REFERENCES currency)',
    'CREATE TABLE tariff (id int PRIMARY KEY, currency int REFERENCES currency)',
    'CREATE TABLE region (id int PRIMARY KEY)',
    'CREATE TABLE zone (id int PRIMARY KEY, region int REFERENCES region)',
    'CREATE TABLE address (id int PRIMARY KEY, region int REFERENCES region)',
    ...declarations(['purchase', 'purchase_line', 'purchase_note', 'invoice', 'invoice_line', 'currency', 'fee', 'tariff', 'region', 'zone']),
    ...declarations(['address'], 'Elsewhere'),
  ];
  const model = parseSchema(statements.join(';') + ';');
  const { tables, groups } = inferSubsystems(model);
  const sales = groups.get('declared:Sales');
  assert.deepEqual(sales.members, ['currency', 'fee', 'region', 'tariff', 'zone'].map(id));
  for (const names of [['purchase', 'purchase_line', 'purchase_note'], ['invoice', 'invoice_line']]) {
    const group = groups.get(tables.get(id(names[0])).group);
    assert.equal(group.kind, 'split');
    assert.equal(group.tableId, id(names[0]));
    assert.deepEqual(group.members, names.map(id).sort());
    for (const member of group.members) assert.ok(tables.get(member).edges.length > 0);
  }
});

test('requires two multi-table families before subdividing a declared subsystem', () => {
  const ddl = [
    'CREATE TABLE sale (id int PRIMARY KEY)',
    'CREATE TABLE detail (id int PRIMARY KEY REFERENCES sale)',
    'CREATE TABLE lone_a (id int PRIMARY KEY)',
    'CREATE TABLE lone_b (id int PRIMARY KEY)',
    ...declarations(['sale', 'detail', 'lone_a', 'lone_b']),
  ];
  const analyze = statements => inferSubsystems(parseSchema(statements.join(';') + ';')).groups;
  assert.deepEqual([...analyze(ddl).keys()], ['declared:Sales']);
  assert.deepEqual([...analyze(ddl.map(s => s.replace(' PRIMARY KEY REFERENCES sale', ' PRIMARY KEY'))).keys()], ['declared:Sales']);
  const twoFamilies = analyze(ddl.map(s => s.replace('lone_b (id int PRIMARY KEY)', 'lone_b (id int PRIMARY KEY, a int REFERENCES lone_a)')));
  assert.deepEqual(twoFamilies.get('declared:Sales').members, []);
  assert.equal([...twoFamilies.values()].filter(g => g.kind === 'split').length, 2);
});

test('moves a declared detail and its unassigned dependent while retaining the other source members', () => {
  const model = parseSchema(`
    CREATE TABLE orders (id int PRIMARY KEY);
    CREATE TABLE receipt (id int PRIMARY KEY);
    CREATE TABLE line (o int REFERENCES orders, n int, PRIMARY KEY(o,n));
    CREATE TABLE item (o int, n int, num int, PRIMARY KEY(o,n,num), FOREIGN KEY(o,n) REFERENCES line);
    COMMENT ON TABLE orders IS '{"subsystem":"Orders"}';
    COMMENT ON TABLE receipt IS '{"subsystem":"Receipts"}';
    COMMENT ON TABLE line IS '{"subsystem":"Receipts"}';
  `);
  const { groups, tables } = inferSubsystems(model);
  assert.deepEqual(groups.get('declared:Receipts').members, [id('receipt')]);
  assert.deepEqual(groups.get('declared:Orders').members, ['item', 'line', 'orders'].map(id));
  assert.deepEqual(tables.get(id('line')), {
    group: 'declared:Orders', sourceGroup: 'declared:Receipts', reason: 'moved', status: 'suggested',
    edges: [model.edges.find(edge => edge.from === id('line'))],
  });
  assert.equal(tables.get(id('item')).reason, 'identifying');
  assert.equal(model.tables.get(id('line')).meta.subsystem, 'Receipts');
});

test('consolidates an entire detail subsystem into one stable owner without subdividing the destination again', () => {
  const statements = [
    'CREATE TABLE orders (id int PRIMARY KEY)',
    'CREATE TABLE invoice (id int PRIMARY KEY)',
    'CREATE TABLE order_line (o int REFERENCES orders, n int, PRIMARY KEY(o,n))',
    'CREATE TABLE invoice_line (i int REFERENCES invoice, n int, PRIMARY KEY(i,n))',
  ];
  const comments = [
    ...declarations(['orders', 'invoice'], 'Sales'),
    ...declarations(['order_line', 'invoice_line'], 'Details'),
  ];
  for (const definitions of [statements, statements.toReversed()]) {
    const model = parseSchema([...definitions, ...comments].join(';') + ';');
    const { groups, tables } = inferSubsystems(model);
    assert.deepEqual([...groups.keys()], ['declared:Sales']);
    assert.equal(groups.get('declared:Sales').members.length, 4);
    for (const child of ['order_line', 'invoice_line']) {
      const entry = tables.get(id(child));
      assert.equal(entry.reason, 'merged');
      assert.equal(entry.sourceGroup, 'declared:Details');
      assert.deepEqual(entry.edges, [model.edges.find(edge => edge.from === id(child))]);
    }
  }
});

test('retains reciprocally dependent groups, conflicting parents, and groups without a single merger destination', () => {
  const statements = [
    'CREATE TABLE a (id int PRIMARY KEY)', 'CREATE TABLE b (id int PRIMARY KEY)',
    'CREATE TABLE a_detail (b int REFERENCES b, seq int, PRIMARY KEY(b,seq))',
    'CREATE TABLE b_detail (a int REFERENCES a, seq int, PRIMARY KEY(a,seq))',
    'CREATE TABLE x (id int PRIMARY KEY)', 'CREATE TABLE y (id int PRIMARY KEY)',
    'CREATE TABLE x_detail (x int REFERENCES x, seq int, PRIMARY KEY(x,seq))',
    'CREATE TABLE y_detail (y int REFERENCES y, seq int, PRIMARY KEY(y,seq))',
    'CREATE TABLE bridge (x int REFERENCES x, y int REFERENCES y, PRIMARY KEY(x,y))',
    'CREATE TABLE annotation (id int, seq int, x int REFERENCES x, PRIMARY KEY(id,seq))',
    ...declarations(['a', 'a_detail'], 'A'), ...declarations(['b', 'b_detail'], 'B'),
    ...declarations(['x'], 'X'), ...declarations(['y'], 'Y'), ...declarations(['bridge', 'annotation'], 'Review'),
    ...declarations(['x_detail', 'y_detail'], 'Details'),
  ];
  const model = parseSchema(statements.join(';') + ';');
  const { tables } = inferSubsystems(model);
  for (const [id, table] of model.tables) {
    assert.equal(tables.get(id).group, 'declared:' + table.meta.subsystem);
    assert.equal(tables.get(id).reason, 'declared');
  }
});
