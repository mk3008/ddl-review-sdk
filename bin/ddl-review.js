#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { currentGroupKey, membershipChoices, membershipNames } from '../src/membership-worlds.js';
import { SchemaError, translate } from '../src/messages.js';
import { proposalGroupName } from '../src/proposal-details.js';
import { parseSchema } from '../src/schema.js';
import { inferSubsystems } from '../src/subsystem-proposals.js';

const usage = `Usage: ddl-review propose [FILE|-] [--json] [--dialect postgresql|sqlite]

Read a DDL snapshot from FILE or standard input and list the proposed subsystems.
--json    Include each table's current and proposed membership and foreign-key evidence.
--dialect Defaults to postgresql. Use sqlite for SQLite and Cloudflare D1 snapshots.`;

const t = (key, ...values) => translate('en', key, ...values);

function report(model) {
  const suggestions = inferSubsystems(model);
  const choices = membershipChoices(model.tables.values(), suggestions, true);
  const display = table => table.meta.localName || table.name;
  const names = membershipNames(choices, (key, compact) =>
    proposalGroupName(suggestions.groups.get(key), model, display, t, { compact }));
  const groups = choices.map(({ key, status }) => ({
    key,
    name: names.get(key),
    status,
    members: suggestions.groups.get(key).members.map(id => model.tables.get(id).displayName),
  }));
  const tables = [];
  for (const [id, entry] of suggestions.tables) {
    const table = model.tables.get(id);
    const current = table.meta.subsystem ? { key: currentGroupKey(table), name: table.meta.subsystem } : null;
    const proposed = entry.group === 'pending' ? null : { key: entry.group, name: names.get(entry.group) };
    const foreignKeys = entry.edges.map(edge => ({
      from: model.tables.get(edge.from).displayName,
      fromColumns: edge.fromColumns,
      to: model.tables.get(edge.to).displayName,
      toColumns: edge.toColumns,
    }));
    tables.push({ table: table.displayName, current, proposed, reason: entry.reason, foreignKeys });
  }
  return { groups, tables };
}

function main(args) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      help: { type: 'boolean', short: 'h' },
      json: { type: 'boolean' },
      dialect: { type: 'string', default: 'postgresql' },
    },
    allowPositionals: true,
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  const [command, file] = positionals;
  if (command !== 'propose' || positionals.length > 2) throw new Error(usage);
  if (!['postgresql', 'sqlite'].includes(values.dialect)) throw new Error('Expected --dialect postgresql or sqlite.');
  const stdin = file === undefined || file === '-';
  if (stdin && process.stdin.isTTY) throw new Error('Pass a DDL file or pipe SQL to standard input.');
  const sql = readFileSync(stdin ? 0 : file, 'utf8').replace(/^\uFEFF/, '');
  const model = parseSchema(sql, { dialect: values.dialect });
  for (const { key, source, values: details } of model.diagnostics) {
    console.error(`Warning: Line ${source.line}: ${t(key, ...details)}`);
  }
  const result = report(model);
  if (values.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    for (const { name, status, members } of result.groups) {
      console.log(status ? `${name} [${t(status)}]` : name);
      for (const member of members) console.log(`  ${member}`);
    }
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof SchemaError ? error.text('en') : error.message);
  process.exitCode = 1;
}
