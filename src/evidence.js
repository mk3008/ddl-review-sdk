function sameColumns(columns, expected) {
  return Array.isArray(expected) && columns.length === expected.length &&
    columns.every((column, index) => column === expected[index]);
}

export function describeSelection(model, selected, edgeId) {
  if (selected) {
    const target = model.tables.get(selected.id);
    if (!target || (selected.column !== undefined && !target.columns.has(selected.column))) return null;
    const table = target.displayName;
    return selected.column === undefined ? { type: 'table', table } :
      { type: 'column', table, column: selected.column };
  }
  if (edgeId === null) return null;
  const edge = model.edges.find(item => item.id === edgeId);
  if (!edge) return null;
  return {
    type: 'foreignKey', table: model.tables.get(edge.from).displayName, columns: [...edge.fromColumns],
    targetTable: model.tables.get(edge.to).displayName, targetColumns: [...edge.toColumns],
  };
}

export function resolveEvidence(model, ref) {
  if (!ref || !model) return null;
  const table = [...model.tables.values()].find(item => item.displayName === ref.table);
  if (!table) return null;
  if (ref.type === 'table') return { id: table.id };
  if (ref.type === 'column') return table.columns.has(ref.column) ? { id: table.id, column: ref.column } : null;
  if (ref.type !== 'foreignKey') return null;
  const matches = model.edges.filter(edge => edge.from === table.id &&
    model.tables.get(edge.to).displayName === ref.targetTable &&
    sameColumns(edge.fromColumns, ref.columns) && sameColumns(edge.toColumns, ref.targetColumns));
  return matches.length === 1 ? { edge: matches[0] } : null;
}
