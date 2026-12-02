import {
  AlterTableAddConstraint, AlterTableStatement, ColumnReference, CommentOnStatement,
  CreateIndexStatement, CreateSchemaStatement, CreateTableParser, CreateTableQuery, SqlFormatter, SqlParser,
  SqlTokenizer, TokenType, QueryScopeCollector, SimpleSelectQuery, BinarySelectQuery, ValuesQuery, TableSource,
} from 'rawsql-ts';

import { SchemaError } from './messages.js';

const formatter = new SqlFormatter();
const identifier = value => typeof value === 'string' ? value : value.name ?? value.value;
const qualified = name => [...(name.namespaces ?? []).map(identifier), identifier(name.name)];
const tableParts = parts => parts.length === 1 ? ['public', ...parts] : parts;
const keyOf = parts => JSON.stringify(tableParts(parts));
const has = (object, key) => Object.hasOwn(object, key);

function parseStatement(segment, sql) {
  const { lexemes, statementStart, rawText } = segment;
  const pieces = [];
  let start = statementStart;
  for (const token of lexemes) {
    if (!(token.type & TokenType.Identifier) || !token.position) continue;
    const { startPosition, endPosition } = token.position;
    const original = sql.slice(startPosition, endPosition);
    // Fold unquoted identifiers only. Delimiters and string literals retain their spelling.
    if (!/^[A-Za-z_][A-Za-z0-9_$]*$/.test(original) || original === original.toLowerCase()) continue;
    token.value = original.toLowerCase();
    pieces.push(sql.slice(start, startPosition), token.value);
    start = endPosition;
  }

  // Reuse the splitter's tokens for the common snapshot statement. Folding can change
  // how rawsql-ts tokenizes a following square bracket (array vs bracketed name).
  if (lexemes[0].value === 'create table' && !(pieces.length && rawText.includes('['))) {
    try {
      const { value, newIndex } = CreateTableParser.parseFromLexeme(lexemes, 0);
      if (newIndex === lexemes.length) return value;
    } catch {
      // The standard dispatcher below supplies the usual syntax diagnostics.
    }
  }
  if (!pieces.length) return SqlParser.parse(rawText);
  pieces.push(sql.slice(start, segment.statementEnd));
  return SqlParser.parse(pieces.join(''));
}

/** Returns physical FROM/JOIN table names with their original qualification. Never executes SQL. */
export function readTableReferences(sql) {
  const tokenizer = new SqlTokenizer(sql);
  let query;
  let position = 0;
  for (let segment; (segment = tokenizer.readNextStatement(position));) {
    position = segment.nextPosition;
    if (!segment.lexemes.length) continue;
    if (query) throw new Error('Expected a single SELECT statement.');
    query = parseStatement(segment, sql);
  }
  if (!(query instanceof SimpleSelectQuery || query instanceof BinarySelectQuery)) {
    throw new Error('Expected a SELECT statement.');
  }

  const references = new Map();
  for (const { query: scope, visibleCteNames } of new QueryScopeCollector().collect(query)) {
    for (const cte of scope.withClause?.tables ?? []) {
      if (!(cte.query instanceof SimpleSelectQuery || cte.query instanceof BinarySelectQuery || cte.query instanceof ValuesQuery)) {
        throw new Error('Expected a read-only common table expression.');
      }
    }
    const from = scope.fromClause;
    if (!from) continue;
    for (const { datasource } of [from.source, ...(from.joins ?? []).map(join => join.source)]) {
      if (!(datasource instanceof TableSource)) continue;
      const parts = qualified(datasource.qualifiedName);
      if (parts.length === 1 && visibleCteNames.includes(parts[0])) continue;
      references.set(JSON.stringify(parts), parts);
    }
  }
  return [...references.values()];
}

function* parseStatements(sql) {
  const tokenizer = new SqlTokenizer(sql);
  let position = 0;
  let number = 0;
  let triggerBody = false;
  for (let segment; (segment = tokenizer.readNextStatement(position));) {
    position = segment.nextPosition;
    if (!segment.lexemes.length) continue;
    number++;
    const first = segment.lexemes[0].value.toLowerCase();
    // SQLite trigger bodies use semicolons between commands. Their closing END
    // is a separate segment, unlike a CASE expression at the end of a command.
    if (triggerBody) {
      if (segment.lexemes.length === 1 && first === 'end') triggerBody = false;
      continue;
    }
    if (first.startsWith('create') && first !== 'create table') {
      const words = segment.lexemes.map(token => token.value.toLowerCase());
      const command = words.join(' ');
      if (/^create (?:(?:temp|temporary) )?trigger(?: |$)/.test(command)) {
        triggerBody = words.includes('begin');
        continue;
      }
      if (/^create (?:or replace )?(?:temp |temporary )?view(?: |$)/.test(command)) continue;
    }
    const alter = first === 'alter table';
    const source = { number, line: segment.lexemes[0].position?.startLine ?? 1, text: segment.rawText };
    let statement;
    try {
      let depth = 0;
      for (const { type } of segment.lexemes) {
        if (type === TokenType.OpenParen) depth++;
        if (type === TokenType.CloseParen && --depth < 0) break;
      }
      if (depth !== 0) throw new SchemaError('parentheses');
      statement = parseStatement(segment, sql);
    } catch (error) {
      if (alter) {
        yield { statement: null, source };
        continue;
      }
      throw new SchemaError('statementError', [source.line, number, error instanceof SchemaError ? error : error.message], error);
    }
    yield { statement, source };
  }
  if (triggerBody) throw new SchemaError('unsupportedStatement');
}

function readMetadata(statement, diagnose) {
  if (statement.comment === null) return {};
  if (!statement.comment.isStringLiteral) {
    diagnose('nonString');
    return {};
  }
  const text = statement.comment.value.replaceAll("''", "'");
  if (!text.trimStart().startsWith('{')) return { comment: text };
  try {
    const parsed = JSON.parse(text);
    const result = {};
    const compatible = ['localName', 'comment', 'subsystem', 'sample'].some(field => has(parsed, field));
    if (!compatible) return { comment: text };
    for (const field of ['localName', 'comment', 'subsystem']) {
      if (!has(parsed, field)) continue;
      if (typeof parsed[field] === 'string') result[field] = parsed[field].trim();
      else {
        diagnose('badCommentField', field);
        return { comment: text };
      }
    }
    if (has(parsed, 'sample')) result.sample = parsed.sample;
    return result;
  } catch {
    diagnose('badComment');
    return { comment: text };
  }
}

function addConstraint(table, constraint, names, source, diagnose) {
  if (names.some(name => !table.columns.has(name))) {
    diagnose('noConstraintColumn', source, table.displayName);
    return;
  }
  switch (constraint.kind) {
    case 'not-null':
      table.columns.get(names[0]).nullable = false;
      break;
    case 'primary-key':
      table.primaryKey = names;
      for (const name of names) {
        const column = table.columns.get(name);
        column.primary = true;
        column.nullable = false;
      }
      break;
    case 'unique':
      table.unique.push(names);
      break;
    case 'references':
    case 'foreign-key':
      for (const name of names) table.columns.get(name).foreign = true;
      table.foreign.push({ names, reference: constraint.reference, source });
      break;
    case 'raw':
      diagnose('unknownConstraint', source, table.displayName);
      break;
  }
}

function formatType(type, cache) {
  if (!type) return '';
  const qualifiedName = type.qualifiedName;
  const name = qualifiedName?.name;
  if (name?.value && !qualifiedName.namespaces && !type.argument
      && ![type, qualifiedName, name].some(part => part.comments || part.positionedComments)) {
    if (!cache.has(name.value)) cache.set(name.value, formatter.format(type).formattedSql);
    return cache.get(name.value);
  }
  return formatter.format(type).formattedSql;
}

function createTable(statement, source, diagnose, dialect, typeCache) {
  const parts = tableParts([...(statement.namespaces ?? []), statement.tableName.name]);
  const name = parts.at(-1);
  const displayParts = parts.map(part =>
    /^[a-z_][a-z0-9_$]*$/.test(part) ? part : '"' + part.replaceAll('"', '""') + '"',
  );
  const table = {
    id: keyOf(parts), name, displayName: displayParts.join('.'),
    schema: displayParts.slice(0, -1).join('.'),
    columns: new Map(), primaryKey: [], unique: [], foreign: [], meta: {}, source, sources: [source],
  };
  if (statement.asSelectQuery) diagnose('selectColumns', source, table.displayName);
  for (const entry of statement.columns ?? []) {
    if (table.columns.has(entry.name.name)) throw new SchemaError('lineError', [source.line, new SchemaError('duplicateColumn', [entry.name.name])]);
    table.columns.set(entry.name.name, {
      name: entry.name.name, type: formatType(entry.dataType, typeCache),
      nullable: true, primary: false, foreign: false, meta: {}, source,
    });
  }
  for (const entry of statement.columns ?? []) {
    for (const constraint of entry.constraints) addConstraint(table, constraint, [entry.name.name], source, diagnose);
  }
  for (const constraint of statement.tableConstraints) {
    addConstraint(table, constraint, (constraint.columns ?? []).map(identifier), source, diagnose);
  }
  if (dialect === 'sqlite' && table.primaryKey.length) {
    const options = statement.tableOptions?.value ?? '';
    const strict = /(?:^|,)\s*(?:STRICT|WITHOUT ROWID)\s*(?:,|$)/i.test(options);
    for (const entry of statement.columns) {
      const column = table.columns.get(entry.name.name);
      if (!column.primary) continue;
      const descendingInline = entry.constraints.some(c => c.kind === 'primary-key') &&
        entry.constraints.some(c => c.kind === 'raw' && /^desc$/i.test(c.rawClause?.value));
      const rowidAlias = table.primaryKey.length === 1 && /^integer$/i.test(column.type) && !descendingInline;
      column.nullable = !(strict || rowidAlias || entry.constraints.some(c => c.kind === 'not-null'));
    }
  }
  return table;
}

export function parseSchema(sql, { dialect = 'postgresql' } = {}) {
  const tables = new Map();
  const typeCache = new Map();
  const diagnostics = [];
  const diagnose = (key, source, ...values) => diagnostics.push({ key, values, source });
  for (const { statement, source } of parseStatements(sql)) {
    if (statement === null) {
      diagnose('alterTable', source);
      continue;
    }
    if (statement instanceof CreateSchemaStatement) continue;
    if (statement instanceof CreateTableQuery) {
      const table = createTable(statement, source, diagnose, dialect, typeCache);
      if (!tables.has(table.id)) tables.set(table.id, table);
      else if (!statement.ifNotExists) throw new SchemaError('lineError', [source.line, new SchemaError('duplicateTable', [table.displayName])]);
      continue;
    }
    if (statement instanceof CommentOnStatement) {
      const parts = qualified(statement.target);
      const column = statement.targetKind === 'column' ? parts.pop() : null;
      const table = tables.get(keyOf(parts));
      const target = column === null ? table : table?.columns.get(column);
      if (!target) {
        diagnose('noCommentTarget', source, qualified(statement.target).join('.'));
        continue;
      }
      target.meta = readMetadata(statement, (key, ...values) => diagnose(key, source, ...values));
      target.commentSource = source;
      table.sources.push(source);
      continue;
    }
    if (statement instanceof AlterTableStatement) {
      const parts = qualified(statement.table);
      const table = tables.get(keyOf(parts));
      if (table) table.sources.push(source);
      if (!table || statement.actions.some(action => !(action instanceof AlterTableAddConstraint)
        || action.constraint.kind === 'raw')) {
        diagnose('alterTable', source);
        continue;
      }
      for (const { constraint, notValid } of statement.actions) {
        if (notValid) diagnose('notValid', source, table.displayName);
        addConstraint(table, constraint, (constraint.columns ?? []).map(identifier), source, diagnose);
      }
      continue;
    }
    if (statement instanceof CreateIndexStatement) {
      if (!statement.unique || statement.where) continue;
      const table = tables.get(keyOf(qualified(statement.tableName)));
      if (table) table.sources.push(source);
      if (!table || statement.columns.some(({ expression, collation, operatorClass }) =>
        !(expression instanceof ColumnReference) || collation || operatorClass)) {
        diagnose('unknownUniqueness', source);
        if (table) table.uniquenessIncomplete = true;
        continue;
      }
      const columns = statement.columns.map(({ expression }) => identifier(expression.qualifiedName.name));
      addConstraint(table, { kind: 'unique' }, columns, source, diagnose);
      continue;
    }
    throw new SchemaError('lineError', [source.line, new SchemaError('unsupportedStatement')]);
  }
  if (!tables.size) throw new SchemaError('noCreateTable');

  const edges = [];
  for (const table of tables.values()) {
    for (const { names, reference, source } of table.foreign) {
      const targetParts = qualified(reference.targetTable);
      const target = tables.get(keyOf(targetParts));
      const targetNames = reference.columns?.map(identifier) ?? target?.primaryKey ?? [];
      if (!target || names.length !== targetNames.length || targetNames.some(name => !target.columns.has(name))) {
        diagnose('unresolvedFk', source, table.displayName, targetParts.join('.'));
        continue;
      }
      const unique = [table.primaryKey, ...table.unique].some(columns =>
        columns.length && columns.every(column => names.includes(column)),
      );
      const nullable = names.map(name => table.columns.get(name).nullable);
      const optional = reference.matchType?.toLowerCase() === 'full' ? nullable.every(Boolean) : nullable.some(Boolean);
      edges.push({
        id: String(edges.length), from: table.id, to: target.id, fromColumns: names, toColumns: targetNames,
        fromMultiplicity: unique ? '0..1' : table.uniquenessIncomplete ? '?' : '0..N',
        toMultiplicity: optional ? '0..1' : '1', source,
      });
    }
  }
  return { tables, edges, diagnostics };
}
