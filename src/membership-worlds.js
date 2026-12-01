export function currentGroupKey(table) {
  return table.meta.subsystem ? 'declared:' + table.meta.subsystem : 'pending';
}

export function membershipChoices(tables, suggestions, proposed, keepKey) {
  const counts = new Map();
  function group(key) {
    if (!counts.has(key)) counts.set(key, { key, before: 0, after: 0 });
    return counts.get(key);
  }
  for (const table of tables) {
    const before = currentGroupKey(table);
    const after = suggestions?.tables.get(table.id)?.group ?? before;
    group(before).before++;
    group(after).after++;
    const parent = suggestions?.groups.get(after)?.parentKey;
    if (parent) group(parent).after++;
  }

  const active = proposed ? 'after' : 'before';
  // Keep each parent next to its proposed subgroups in the selector.
  function family(key) { return suggestions?.groups.get(key)?.parentKey ?? key; }
  return [...counts.values()].filter(choice => choice[active] > 0 || choice.key === keepKey)
    .sort((a, b) => family(a.key).localeCompare(family(b.key)) || a.key.localeCompare(b.key));
}
