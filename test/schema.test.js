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
