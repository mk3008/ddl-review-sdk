import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { parseSchema } from '../src/schema.js';

const table = (model, name) => [...model.tables.values()].find(entry => entry.displayName === name);

test('loads table and column metadata and points to original DDL', async () => {
  const model = parseSchema(await readFile(new URL('../src/sample.sql', import.meta.url), 'utf8'));
  assert.equal(model.tables.size, 4);
  assert.equal(model.diagnostics.length, 0);
  const request = table(model, 'service.requests');
  assert.equal(request.meta.sample, '追加のタオル');
  assert.equal(request.meta.subsystem, '滞在サポート');
  assert.equal(request.columns.get('attendant_id').meta.sample, null);
  assert.match(request.columns.get('reservation_id').commentSource.text, /COMMENT ON COLUMN service.requests.reservation_id/);
  assert.deepEqual(model.edges.map(edge => [edge.fromMultiplicity, edge.toMultiplicity]),
    [['0..N', '1'], ['0..N', '1'], ['0..N', '0..1']]);
});

test('retains quoted case, folds unquoted PostgreSQL names and decodes escaped text', () => {
  const model = parseSchema(`
    CREATE TABLE B."Quoted.Table" ("ID" int PRIMARY KEY);
    CREATE TABLE Ref (VALUE int REFERENCES B."Quoted.Table");
    COMMENT ON TABLE B."Quoted.Table" IS '{"localName":"Rita''s; 台帳","sample":0}';
    COMMENT ON COLUMN Ref.VALUE IS 'literal explanation; with punctuation';
  `);
  const target = table(model, 'b."Quoted.Table"');
  assert.deepEqual(target.meta, { localName: "Rita's; 台帳", sample: 0 });
  assert.deepEqual(model.edges[0].toColumns, ['ID']);
  assert.equal(table(model, 'public.ref').columns.get('value').meta.comment, 'literal explanation; with punctuation');
});

test('uses composite keys, MATCH FULL, and unique indexes for multiplicity', () => {
  const model = parseSchema(`
    CREATE TABLE parent (a int, b int, PRIMARY KEY (a,b));
    CREATE TABLE child (a int, b int NOT NULL, c int);
    ALTER TABLE child ADD CONSTRAINT relation FOREIGN KEY (a,b) REFERENCES parent MATCH FULL;
    CREATE UNIQUE INDEX child_tuple ON child (b,a);
    CREATE TABLE optional (a int, b int, FOREIGN KEY (a,b) REFERENCES parent);
  `);
  assert.deepEqual(model.edges.map(edge => [edge.fromMultiplicity, edge.toMultiplicity]), [['0..1','1'], ['0..N','0..1']]);
  assert.deepEqual(model.edges[0].toColumns, ['a','b']);
  assert.ok(model.edges[0].source.text.includes('ALTER TABLE'));
});

test('warns about malformed comments and incomplete reference data', () => {
  const model = parseSchema(`
    CREATE TABLE child (id int REFERENCES unavailable(id));
    COMMENT ON TABLE child IS '{"localName":';
    COMMENT ON COLUMN child.id IS '{"sample":false}';
  `);
  assert.equal(model.edges.length, 0);
  assert.equal(model.diagnostics.length, 2);
  assert.equal(table(model, 'public.child').columns.get('id').meta.sample, false);
  assert.throws(() => parseSchema('create table t (i int); drop table t;'), /範囲外/);
  assert.throws(() => parseSchema('create table t ('), /行 1/);
});

test('ignores a SQLite trigger body and views, then reports skipped ALTER statements by line', () => {
  const schema = parseSchema(`CREATE TABLE t (id INTEGER PRIMARY KEY);
CREATE TRIGGER sample AFTER INSERT ON t BEGIN
  SELECT CASE WHEN NEW.id > 0 THEN 1 END;
  SELECT NEW.id;
END;
CREATE VIEW report AS SELECT id FROM t;
ALTER TABLE t ADD COLUMN status TEXT CHECK (status IN ('new', 'done'));
ALTER TABLE t ADD COLUMN title TEXT;
CREATE TABLE next_table (id INTEGER PRIMARY KEY);`, { dialect: 'sqlite' });
  assert.equal(schema.tables.size, 2);
  assert.deepEqual(schema.diagnostics.map(({ key, source }) => [key, source.line]),
    [['alterTable', 7], ['alterTable', 8]]);
});

test('uses the whole comment when JSON metadata has no supported keys or a bad field type', () => {
  for (const note of ['Simple note', '{broken', '{}', '{"name":"Other"}', '{"localName":"Name","comment":4}']) {
    const schema = parseSchema(`CREATE TABLE t (id INTEGER);
COMMENT ON TABLE t IS '${note}';
COMMENT ON COLUMN t.id IS '${note}';`);
    const [table] = schema.tables.values();
    assert.deepEqual(table.meta, { comment: note });
    assert.deepEqual(table.columns.get('id').meta, { comment: note });
  }
});

test('honors SQLite rowid aliases, STRICT and WITHOUT ROWID when deriving nullable primary keys', () => {
  const sql = `
CREATE TABLE parent (id TEXT PRIMARY KEY);
CREATE TABLE optional_child (id TEXT PRIMARY KEY REFERENCES parent(id));
CREATE TABLE rowid_child (id INTEGER PRIMARY KEY REFERENCES parent(id));
CREATE TABLE descending_child (id INTEGER PRIMARY KEY DESC REFERENCES parent(id));
CREATE TABLE strict_child (id TEXT PRIMARY KEY REFERENCES parent(id)) STRICT;
CREATE TABLE indexed_child (id TEXT PRIMARY KEY REFERENCES parent(id)) WITHOUT ROWID;
CREATE TABLE typeless (value);`;
  const { edges } = parseSchema(sql, { dialect: 'sqlite' });
  assert.deepEqual(edges.map(edge => edge.toMultiplicity), ['0..1', '1', '0..1', '1', '1']);
});

test('retains quoted names, type arguments and type namespaces across snapshot statements', () => {
  const input = `CREATE TABLE "One;Table" ("A" INTEGER PRIMARY KEY, Plain TEXT, flags TEXT[]);
CREATE TABLE Ref (
  "A" INTEGER REFERENCES "One;Table"("A"), Label TEXT, amount NUMERIC(10, 2),
  external_type custom.thing, spare
);`;
  const model = parseSchema(input, { dialect: 'sqlite' });
  assert.equal(model.diagnostics.length, 0);
  assert.deepEqual(model.edges[0].toColumns, ['A']);
  const columns = table(model, 'public.ref').columns;
  assert.deepEqual([...columns.values()].map(column => [column.name, column.type]), [
    ['A', 'integer'], ['label', 'text'], ['amount', 'numeric(10, 2)'],
    ['external_type', '"custom".thing'], ['spare', ''],
  ]);
  assert.equal(table(model, 'public."One;Table"').columns.get('flags').type, 'TEXT[]');
  assert.equal(model.edges[0].source.line, 2);
});
