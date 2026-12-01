// The schema is immutable for the lifetime of one loaded DDL. A name may be
// ambiguous in either display mode, including when a local name is missing.
const ambiguousNames = new WeakMap();

function tableLabel(table, model, display) {
  let ambiguous = ambiguousNames.get(model.tables);
  if (!ambiguous) {
    const seen = new Set();
    ambiguous = new Set();
    for (const item of model.tables.values()) {
      for (const name of new Set([item.name, item.meta.localName || item.name])) {
        if (seen.has(name)) ambiguous.add(name);
        seen.add(name);
      }
    }
    ambiguousNames.set(model.tables, ambiguous);
  }
  const label = display(table);
  if (!ambiguous.has(label)) return label;
  return label === table.name ? table.displayName : `${label} (${table.displayName})`;
}

export function proposalGroupName(group, model, display, t, { compact = false } = {}) {
  if (group.kind === 'pending') return t('pending');
  if (group.kind === 'declared') return group.name;
  const label = tableLabel(model.tables.get(group.tableId), model, display);
  if (group.kind === 'split') {
    return compact ? label : group.parentKey.slice('declared:'.length) + ' / ' + t('proposalTableGroup', label);
  }
  return t('proposalTableGroup', label);
}

const reasonMessages = {
  declared: 'proposalReasonDeclared',
  identifying: 'proposalReasonIdentifying',
  unanchored: 'proposalReasonUnanchored',
  conflict: 'proposalReasonConflict',
  weak: 'proposalReasonWeak',
  isolated: 'proposalReasonIsolated',
};

export function proposalEvidence(entry, group, model, display, t) {
  const section = document.createElement('section');
  section.className = 'proposal-evidence';
  const heading = document.createElement('h3');
  heading.textContent = t('proposalEvidence');
  const reason = document.createElement('p');
  reason.textContent = group.kind === 'split'
    ? t('proposalReasonSplit', group.parentKey.slice('declared:'.length), tableLabel(model.tables.get(group.tableId), model, display))
    : t(reasonMessages[entry.reason], proposalGroupName(group, model, display, t));
  section.append(heading, reason);
  if (!entry.edges.length) return section;

  function endpoint(id, columns) {
    const table = model.tables.get(id);
    const names = columns.map(name => display(table.columns.get(name)));
    return `${tableLabel(table, model, display)} (${names.join(', ')})`;
  }

  const list = document.createElement('ul');
  for (const edge of entry.edges) {
    const item = document.createElement('li');
    item.textContent = t('proposalReference', endpoint(edge.from, edge.fromColumns), endpoint(edge.to, edge.toColumns));
    list.append(item);
  }
  section.append(list);
  return section;
}
