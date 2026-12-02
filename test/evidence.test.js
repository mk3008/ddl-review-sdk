import assert from 'node:assert/strict';
import test from 'node:test';
import { describeSelection, resolveEvidence } from '../src/evidence.js';
import { parseSchema, readTableReferences } from '../src/schema.js';

const schema = `CREATE TABLE booking.rooms (wing INTEGER, room INTEGER, PRIMARY KEY (wing, room));
CREATE TABLE booking."Visits.A" (wing INTEGER, room INTEGER,
  FOREIGN KEY (wing, room) REFERENCES booking.rooms (wing, room));`;
const prefix = 'CREATE TABLE other (id int primary key, parent int REFERENCES other(id));';

test('a composite relationship keeps its physical identity when ordinals move', () => {
  const model = parseSchema(schema);
  const ref = describeSelection(model, null, model.edges[0].id);
  assert.deepEqual(ref, {
    type: 'foreignKey', table: 'booking."Visits.A"', targetTable: 'booking.rooms',
    columns: ['wing', 'room'], targetColumns: ['wing', 'room'],
  });
  const next = parseSchema(prefix + schema);
  assert.equal(resolveEvidence(next, ref).edge, next.edges[1]);
  assert.equal(resolveEvidence(next, { ...ref, columns: ['room', 'wing'] }), null);
  const duplicate = parseSchema(schema + 'ALTER TABLE booking."Visits.A" ADD FOREIGN KEY (wing,room) REFERENCES booking.rooms(wing,room);');
  assert.equal(resolveEvidence(duplicate, ref), null);
  ref.columns.reverse();
  assert.deepEqual(model.edges[0].fromColumns, ['wing', 'room']);
});

test('table evidence includes related definitions without unrelated statements', () => {
  const model = parseSchema(schema + `
    COMMENT ON COLUMN booking.rooms.room IS 'Room';
    CREATE UNIQUE INDEX rooms_room ON booking.rooms (room);
    ALTER TABLE booking.rooms ADD CONSTRAINT wing_room_unique UNIQUE (wing, room);`);
  const table = [...model.tables.values()].find(table => table.displayName === 'booking.rooms');
  assert.deepEqual(table.sources.map(source => source.number), [1, 3, 4, 5]);
});

test('collects physical read evidence using SELECT scopes and identifier parts', () => {
  assert.deepEqual(readTableReferences(`
    WITH CUSTOMER AS (SELECT * FROM public.CUSTOMER)
    SELECT 'from fictitious' FROM customer AS x JOIN "Order.Store"."Booked" o ON true
    WHERE EXISTS (SELECT 1 FROM isolated);`), [['Order.Store', 'Booked'], ['public', 'customer'], ['isolated']]);
  assert.deepEqual(readTableReferences('SELECT id FROM only_this UNION SELECT id FROM only_this'), [['only_this']]);
  assert.deepEqual(readTableReferences('SELECT 1'), []);
  assert.throws(() => readTableReferences('SELECT 1; SELECT * FROM another'), /single SELECT/);
  assert.throws(() => readTableReferences('DELETE FROM orders'), /SELECT/);
  assert.throws(() => readTableReferences('WITH gone AS (DELETE FROM orders RETURNING id) SELECT id FROM gone'), /read-only/);
});
