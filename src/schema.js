import {
  AlterTableAddConstraint, AlterTableStatement, ColumnReference, CommentOnStatement,
  CreateIndexStatement, CreateSchemaStatement, CreateTableQuery, SqlFormatter, SqlParser,
  SqlTokenizer, TokenType,
} from 'rawsql-ts';

const formatter = new SqlFormatter();
const identifier = value => typeof value === 'string' ? value : value.name ?? value.value;
const qualified = name => [...(name.namespaces ?? []).map(identifier), identifier(name.name)];
const tableParts = parts => parts.length === 1 ? ['public', ...parts] : parts;
const keyOf = parts => JSON.stringify(tableParts(parts));
const has = (object, key) => Object.hasOwn(object, key);

function* parseStatements(sql) {
  const tokenizer = new SqlTokenizer(sql);
  let position = 0;
  let number = 0;
  for (let segment; (segment = tokenizer.readNextStatement(position));) {
    position = segment.nextPosition;
    if (!segment.lexemes.length) continue;
    number++;
    const start = segment.statementStart;
    const replacements = [];
    for (const token of segment.lexemes) {
      if (!(token.type & TokenType.Identifier) || !token.position) continue;
      const { startPosition, endPosition } = token.position;
      const original = sql.slice(startPosition, endPosition);
      // Preserve delimited identifiers and fold unquoted PostgreSQL names.
      if (/^[A-Za-z_][A-Za-z0-9_$]*$/.test(original) && original !== original.toLowerCase()) {
        replacements.push({ start: startPosition - start, end: endPosition - start, value: original.toLowerCase() });
      }
    }
    const text = segment.rawText;
    let normalized = text;
    for (const { start: from, end, value } of replacements.reverse()) {
      normalized = normalized.slice(0, from) + value + normalized.slice(end);
    }
    const source = { number, line: segment.lexemes[0].position?.startLine ?? 1, text };
    let statement;
    try {
      let depth = 0;
      for (const { type } of segment.lexemes) {
        if (type === TokenType.OpenParen) depth++;
        if (type === TokenType.CloseParen && --depth < 0) break;
      }
      if (depth !== 0) throw new Error('括弧が閉じていません。');
      statement = SqlParser.parse(normalized);
    } catch (error) {
      throw new Error(`行 ${source.line}（文 ${number}）: ${error.message}`, { cause: error });
    }
    yield { statement, source };
  }
}

function readMetadata(statement, diagnose) {
  if (statement.comment === null) return {};
  if (!statement.comment.isStringLiteral) {
    diagnose('文字列以外のコメントは表示できません。');
    return {};
  }
  const text = statement.comment.value.replaceAll("''", "'");
  if (!text.trimStart().startsWith('{')) return { comment: text };
  try {
    const parsed = JSON.parse(text);
    const result = {};
    for (const field of ['localName', 'comment', 'subsystem']) {
      if (!has(parsed, field)) continue;
      if (typeof parsed[field] === 'string') result[field] = parsed[field].trim();
      else diagnose(`コメントの ${field} は文字列で指定してください。`);
    }
    if (has(parsed, 'sample')) result.sample = parsed.sample;
    return result;
  } catch {
    diagnose('JSONコメントを読み取れません。元のコメントを表示します。');
    return { comment: text };
  }
}

function addConstraint(table, constraint, names, source, diagnose) {
  if (names.some(name => !table.columns.has(name))) {
    diagnose(`${table.displayName} に制約対象の列がありません。`, source);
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
      diagnose(`${table.displayName} の制約に解析対象外の定義があります。`, source);
      break;
  }
}

function createTable(statement, source, diagnose) {
  const parts = tableParts([...(statement.namespaces ?? []), statement.tableName.name]);
  const name = parts.at(-1);
  const table = {
    id: keyOf(parts), name, displayName: parts.map(part =>
      /^[a-z_][a-z0-9_$]*$/.test(part) ? part : '"' + part.replaceAll('"', '""') + '"',
    ).join('.'),
    columns: new Map(), primaryKey: [], unique: [], foreign: [], meta: {}, source,
  };
  if (statement.asSelectQuery) diagnose(`${table.displayName} の AS SELECT から生成される列は解析対象外です。`, source);
  for (const entry of statement.columns ?? []) {
    if (table.columns.has(entry.name.name)) throw new Error(`行 ${source.line}: 列 ${entry.name.name} が重複しています。`);
    table.columns.set(entry.name.name, {
      name: entry.name.name, type: formatter.format(entry.dataType).formattedSql,
      nullable: true, primary: false, foreign: false, meta: {}, source,
    });
  }
  for (const entry of statement.columns ?? []) {
    for (const constraint of entry.constraints) addConstraint(table, constraint, [entry.name.name], source, diagnose);
  }
  for (const constraint of statement.tableConstraints) {
    addConstraint(table, constraint, (constraint.columns ?? []).map(identifier), source, diagnose);
  }
  return table;
}

export function parseSchema(sql) {
  const tables = new Map();
  const diagnostics = [];
  const diagnose = (message, source) => diagnostics.push({ message, source });
  for (const { statement, source } of parseStatements(sql)) {
    if (statement instanceof CreateSchemaStatement) continue;
    if (statement instanceof CreateTableQuery) {
      const table = createTable(statement, source, diagnose);
      if (!tables.has(table.id)) tables.set(table.id, table);
      else if (!statement.ifNotExists) throw new Error(`行 ${source.line}: テーブル ${table.displayName} が重複しています。`);
      continue;
    }
    if (statement instanceof CommentOnStatement) {
      const parts = qualified(statement.target);
      const column = statement.targetKind === 'column' ? parts.pop() : null;
      const table = tables.get(keyOf(parts));
      const target = column === null ? table : table?.columns.get(column);
      if (!target) {
        diagnose(`コメントの対象 ${qualified(statement.target).join('.')} がありません。`, source);
        continue;
      }
      target.meta = readMetadata(statement, message => diagnose(message, source));
      target.commentSource = source;
      continue;
    }
    if (statement instanceof AlterTableStatement) {
      const parts = qualified(statement.table);
      const table = tables.get(keyOf(parts));
      if (!table || statement.actions.some(action => !(action instanceof AlterTableAddConstraint))) {
        throw new Error(`行 ${source.line}: ALTER TABLE は、読み込んだテーブルへの ADD CONSTRAINT に対応しています。`);
      }
      for (const { constraint, notValid } of statement.actions) {
        if (notValid) diagnose(`${table.displayName} の制約は NOT VALID です。`, source);
        addConstraint(table, constraint, (constraint.columns ?? []).map(identifier), source, diagnose);
      }
      continue;
    }
    if (statement instanceof CreateIndexStatement) {
      if (!statement.unique || statement.where) continue;
      const table = tables.get(keyOf(qualified(statement.tableName)));
      if (!table || statement.columns.some(({ expression, collation, operatorClass }) =>
        !(expression instanceof ColumnReference) || collation || operatorClass)) {
        diagnose('一意インデックスから列の一意性を判定できません。', source);
        if (table) table.uniquenessIncomplete = true;
        continue;
      }
      const columns = statement.columns.map(({ expression }) => identifier(expression.qualifiedName.name));
      addConstraint(table, { kind: 'unique' }, columns, source, diagnose);
      continue;
    }
    throw new Error(`行 ${source.line}: 対応範囲外のSQL文です。`);
  }
  if (!tables.size) throw new Error('CREATE TABLE が見つかりません。');

  const edges = [];
  for (const table of tables.values()) {
    for (const { names, reference, source } of table.foreign) {
      const targetParts = qualified(reference.targetTable);
      const target = tables.get(keyOf(targetParts));
      const targetNames = reference.columns?.map(identifier) ?? target?.primaryKey ?? [];
      if (!target || names.length !== targetNames.length || targetNames.some(name => !target.columns.has(name))) {
        diagnose(`${table.displayName} の外部キーの参照先 ${targetParts.join('.')} を解決できません。`, source);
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
