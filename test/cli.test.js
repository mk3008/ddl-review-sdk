import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const bin = fileURLToPath(new URL('../bin/ddl-review.js', import.meta.url));
const splitFile = fileURLToPath(new URL('../src/subsystem-split-example.sql', import.meta.url));
const split = readFileSync(splitFile, 'utf8');
const transfers = readFileSync(new URL('../src/subsystem-transfer-example.sql', import.meta.url), 'utf8');

function run(args, input = '') {
  const result = spawnSync(process.execPath, [bin, ...args], { input, encoding: 'utf8' });
  assert.ifError(result.error);
  return result;
}

test('CLI reports final subsystem membership and FK evidence for splits, moves and consolidation', () => {
  const { status, stdout, stderr } = run(['propose', '-', '--json'], split + transfers);
  assert.equal(status, 0, stderr);
  const { groups, tables } = JSON.parse(stdout);
  assert.deepEqual(Object.fromEntries(groups.map(g => [g.name, g.status])), {
    '受注': 'new', '請求': 'new', '入荷': 'changed', '在庫': 'changed', '出荷': 'changed', '商品': 'unchanged',
  });
  assert.equal(groups.flatMap(g => g.members).length, tables.length);
  for (const [physical, before, after, reason, parent] of [
    ['order_lines', '販売', '受注', 'split', 'orders'],
    ['receipt_lines', '在庫', '入荷', 'moved', 'receipts'],
    ['shipment_lines', '出荷明細管理', '出荷', 'merged', 'shipments'],
  ]) {
    const entry = tables.find(row => row.table === 'public.' + physical);
    assert.equal(entry.current.name, before);
    assert.equal(entry.proposed.name, after);
    assert.equal(entry.reason, reason);
    assert.ok(entry.foreignKeys.some(fk => fk.from === entry.table && fk.to === 'public.' + parent));
  }
});

test('CLI accepts files and piped input, with text or machine-readable output', () => {
  const file = run(['propose', splitFile, '--json']);
  const piped = run(['propose', '--json'], split);
  assert.equal(file.status, 0, file.stderr);
  assert.equal(piped.status, 0, piped.stderr);
  assert.deepEqual(JSON.parse(piped.stdout), JSON.parse(file.stdout));
  const text = run(['propose', splitFile]);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /受注/);
  assert.match(text.stdout, /new/i);
});

test('CLI separates diagnostics from SQLite JSON and returns nonzero on invalid input', () => {
  const sql = 'CREATE TABLE note (id INTEGER PRIMARY KEY, owner_id INTEGER REFERENCES missing(id)) STRICT;';
  const result = run(['propose', '--dialect', 'sqlite', '--json'], sql);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).tables[0].table, 'public.note');
  assert.match(result.stderr, /missing/);
  for (const [args, input] of [
    [['propose', '--json'], 'CREATE TABLE broken ('],
    [['propose', '--dialect', 'unknown'], sql],
    [['propose', splitFile + '.missing'], ''],
  ]) {
    const error = run(args, input);
    assert.notEqual(error.status, 0);
    assert.match(error.stderr, /\S/);
    assert.equal(error.stdout, '');
  }
});
