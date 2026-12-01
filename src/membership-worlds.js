export function currentGroupKey(table) {
  return table.meta.subsystem ? 'declared:' + table.meta.subsystem : 'pending';
}

function proposedGroupKey(table, suggestions) {
  return suggestions?.tables.get(table.id)?.group ?? currentGroupKey(table);
}

export function membershipChoices(tables, suggestions, proposed, allTables = tables) {
  const scoped = Array.isArray(tables) ? tables : [...tables];
  const counts = new Map();
  function group(key) {
    if (!counts.has(key)) counts.set(key, { key, before: 0, after: 0, status: null });
    return counts.get(key);
  }
  for (const table of scoped) {
    group(currentGroupKey(table)).before++;
    group(proposedGroupKey(table, suggestions)).after++;
  }

  const active = proposed ? 'after' : 'before';
  const choices = [...counts.values()].filter(choice => choice[active] > 0);
  if (proposed) {
    const existing = new Set();
    const changed = new Set();
    // A single table entering or leaving changes the group even if the count
    // stays the same. Look beyond the selected schema when assigning badges.
    for (const table of allTables === tables ? scoped : allTables) {
      const before = currentGroupKey(table);
      const after = proposedGroupKey(table, suggestions);
      existing.add(before);
      if (before !== after) {
        changed.add(before);
        changed.add(after);
      }
    }
    for (const choice of choices) {
      if (choice.key === 'pending') continue;
      choice.status = !existing.has(choice.key) ? 'new' : changed.has(choice.key) ? 'changed' : 'unchanged';
    }
  }
  return choices.sort((a, b) => a.key.localeCompare(b.key));
}

export function membershipNames(choices, nameForKey) {
  const names = new Map();
  const seen = new Set();
  const duplicates = new Set();
  for (const { key } of choices) {
    const name = nameForKey(key, true);
    names.set(key, name);
    if (seen.has(name)) duplicates.add(name);
    seen.add(name);
  }
  for (const [key, name] of names) {
    if (duplicates.has(name)) names.set(key, nameForKey(key, false));
  }
  return names;
}

export function selectMembership(choices, preferredKey, previousKey, tables, suggestions, proposed) {
  const keys = new Set(choices.map(choice => choice.key));
  if (keys.has(preferredKey)) return preferredKey;
  if (keys.has(previousKey)) return previousKey;
  if (!choices.length) return null;

  const overlap = new Map();
  if (previousKey) {
    for (const table of tables) {
      const before = currentGroupKey(table);
      const after = proposedGroupKey(table, suggestions);
      const from = proposed ? before : after;
      const to = proposed ? after : before;
      if (from === previousKey) overlap.set(to, (overlap.get(to) ?? 0) + 1);
    }
  }
  let best = choices[0].key;
  for (const key of keys) {
    if ((overlap.get(key) ?? 0) > (overlap.get(best) ?? 0)) best = key;
  }
  return best;
}
