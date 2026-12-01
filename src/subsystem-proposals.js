const compare = (left, right) => left < right ? -1 : left > right ? 1 : 0;

function createGraph(ids) {
  return new Map(Array.from(ids, id => [id, { parents: new Set(), children: new Set() }]));
}

function connect(graph, edge) {
  graph.get(edge.to).children.add(edge.from);
  graph.get(edge.from).parents.add(edge.to);
}

function finishOrder(graph) {
  const visited = new Set();
  const order = [];
  for (const id of graph.keys()) {
    if (visited.has(id)) continue;
    const stack = [{ id, finish: false }];
    while (stack.length) {
      const next = stack.pop();
      if (next.finish) {
        order.push(next.id);
      } else if (!visited.has(next.id)) {
        visited.add(next.id);
        stack.push({ id: next.id, finish: true });
        for (const child of graph.get(next.id).children) stack.push({ id: child, finish: false });
      }
    }
  }
  return order.reverse();
}

// Kosaraju's second pass visits each identifying cycle as one component, after
// its parents. Iterative walks also handle long chains without a JS stack limit.
function traceOwners(graph, subsystemOf = () => undefined) {
  const owners = new Map();
  const roots = new Map();
  for (const id of finishOrder(graph)) {
    if (owners.has(id)) continue;
    const members = new Set([id]);
    const inherited = new Set();
    let representative = id;
    for (const member of members) {
      if (member < representative) representative = member;
      for (const parent of graph.get(member).parents) {
        if (owners.has(parent)) inherited.add(owners.get(parent));
        else members.add(parent);
      }
    }
    let owner = null;
    if (!inherited.size) {
      const name = subsystemOf(representative);
      owner = name ? 'declared:' + name : 'inferred:' + representative;
      roots.set(owner, name ? { kind: 'declared', name } : { kind: 'inferred', tableId: representative });
    } else if (inherited.size === 1) {
      owner = inherited.values().next().value;
    }
    // A bridge between families stays undecided, as do descendants whose only
    // identifying path runs through that bridge.
    for (const member of members) owners.set(member, owner);
  }
  return { owners, roots };
}

function splitFamilies(members, incident, identifying) {
  const all = createGraph(members);
  const strong = createGraph(members);
  for (const id of members) {
    for (const edge of incident.get(id)) {
      if (edge.from !== id || !all.has(edge.to)) continue;
      connect(all, edge);
      if (identifying.has(edge)) connect(strong, edge);
    }
  }

  // Trace identifying FKs again inside this subsystem, without using its own
  // declaration as evidence. Only families with an actual second table count.
  const { owners, roots } = traceOwners(strong);
  const byOwner = new Map();
  for (const id of members) {
    const owner = owners.get(id);
    if (!owner) continue;
    if (!byOwner.has(owner)) byOwner.set(owner, new Set());
    byOwner.get(owner).add(id);
  }
  const families = [];
  for (const [owner, ids] of byOwner) {
    if (ids.size >= 2) families.push({ tableId: roots.get(owner).tableId, ids, identifyingOnly: true });
  }

  // With surrogate PKs, a disconnected chain still provides a parent and
  // its details. Ordinary FKs that fork, merge or lead to a shared lookup
  // are insufficient. Never attach a weak extension to a strong family.
  for (const [root, node] of all) {
    if (node.parents.size || node.children.size !== 1) continue;
    const ids = new Set();
    let id = root;
    while (id !== undefined) {
      const { parents, children } = all.get(id);
      const keyLinks = strong.get(id);
      if (parents.size > 1 || children.size > 1 || keyLinks.parents.size || keyLinks.children.size) break;
      if (incident.get(id).some(edge => edge.to === id && !all.has(edge.from))) break;
      ids.add(id);
      id = children.values().next().value;
    }
    if (id === undefined) families.push({ tableId: root, ids, identifyingOnly: false });
  }
  return families;
}

function proposeSplits(groups, tables, incident, identifying, transferDestinations) {
  for (const [parentKey, parent] of groups) {
    // Keep the destination visible when proposing a move or consolidation.
    if (parent.kind !== 'declared' || parent.members.length < 4 || transferDestinations.has(parentKey)) continue;
    const families = splitFamilies(parent.members, incident, identifying);
    if (families.length < 2) continue;
    for (const { tableId, ids, identifyingOnly } of families) {
      const key = 'split:' + JSON.stringify([parentKey, tableId]);
      groups.set(key, { kind: 'split', parentKey, tableId, members: [...ids].sort() });
      for (const id of ids) {
        const edges = incident.get(id).filter(edge => ids.has(edge.from) && ids.has(edge.to)
          && (!identifyingOnly || identifying.has(edge)));
        tables.set(id, { group: key, status: 'suggested', reason: 'split', edges });
      }
    }
    parent.members = parent.members.filter(id => tables.get(id).group === parentKey);
  }
}

function proposeTransfers(tables, incident, identifying) {
  const bySource = new Map();
  for (const [id, table] of tables) {
    const source = table.meta.subsystem;
    if (!source) continue;
    if (!bySource.has(source)) bySource.set(source, { count: 0, candidates: [] });
    const sourceGroup = bySource.get(source);
    sourceGroup.count++;
    if (table.primaryKey.length < 2) continue;
    const edges = incident.get(id).filter(edge => edge.from === id && identifying.has(edge));
    // A detail has a key of its own within its parent. A shared whole PK can
    // instead represent a boundary intentionally declared by the author.
    if (!edges.length || edges.some(edge => edge.fromColumns.length >= table.primaryKey.length)) continue;
    const target = tables.get(edges[0].to).meta.subsystem;
    if (!target || target === source || edges.some(edge => tables.get(edge.to).meta.subsystem !== target)) continue;
    sourceGroup.candidates.push({ id, target, edges });
  }

  const transfers = new Map();
  for (const [source, { count, candidates }] of bySource) {
    // Each destination needs a stable declaration. Do not move tables around
    // cycles or infer a sequence of subsystem mergers from a single snapshot.
    const eligible = candidates.filter(({ target }) => !bySource.get(target).candidates.length);
    const merge = eligible.length === count;
    if (merge && new Set(eligible.map(item => item.target)).size !== 1) continue;
    for (const { id, target, edges } of eligible) {
      transfers.set(id, { target, sourceGroup: 'declared:' + source, reason: merge ? 'merged' : 'moved', edges });
    }
  }
  return transfers;
}

export function inferSubsystems(model) {
  const graph = createGraph(model.tables.keys());
  const incident = new Map();
  const identifying = new Set();
  for (const id of model.tables.keys()) {
    incident.set(id, []);
  }
  const byMapping = model.edges.map(edge => ({
    edge, key: JSON.stringify([edge.from, edge.to, edge.fromColumns, edge.toColumns]),
  })).sort((a, b) => compare(a.key, b.key));
  for (const { edge } of byMapping) {
    const child = model.tables.get(edge.from);
    if (edge.from === edge.to || !child || !model.tables.has(edge.to)) continue;
    incident.get(edge.from).push(edge);
    incident.get(edge.to).push(edge);
    if (edge.fromColumns.length && edge.fromColumns.every(column => child.primaryKey.includes(column))) {
      identifying.add(edge);
      // A declared child starts its own family even when it identifies with a parent.
      if (!child.meta.subsystem) connect(graph, edge);
    }
  }

  const transfers = proposeTransfers(model.tables, incident, identifying);
  const { owners, roots } = traceOwners(graph, id => transfers.get(id)?.target ?? model.tables.get(id).meta.subsystem);
  const counts = new Map();
  for (const owner of owners.values()) counts.set(owner, (counts.get(owner) ?? 0) + 1);
  // A lone unlabelled root is not evidence of a subsystem.
  for (const [id, owner] of owners) {
    if (counts.get(owner) === 1 && roots.get(owner)?.kind === 'inferred') owners.set(id, null);
  }

  const tables = new Map();
  const members = new Map();
  for (const id of [...model.tables.keys()].sort()) {
    const owner = owners.get(id);
    const group = owner ?? 'pending';
    const transfer = transfers.get(id);
    const declared = Boolean(model.tables.get(id).meta.subsystem);
    const status = declared && !transfer ? 'declared' : owner ? 'suggested' : 'pending';
    let reason;
    let edges = incident.get(id);
    if (transfer) {
      reason = transfer.reason;
      edges = transfer.edges;
    } else if (declared) {
      reason = 'declared';
      edges = [];
    } else if (owner) {
      reason = roots.get(owner).kind === 'declared' ? 'identifying' : 'unanchored';
      edges = edges.filter(edge => identifying.has(edge) && owners.get(edge.from) === owners.get(edge.to)
        && (reason === 'unanchored' || edge.from === id));
    } else {
      const neighbors = new Set(edges.map(edge => owners.get(edge.from === id ? edge.to : edge.from)));
      neighbors.delete(null);
      const parents = edges.filter(edge => edge.from === id && identifying.has(edge));
      reason = parents.length || neighbors.size > 1 ? 'conflict' : edges.length ? 'weak' : 'isolated';
    }
    const entry = { group, status, reason, edges };
    if (transfer) entry.sourceGroup = transfer.sourceGroup;
    tables.set(id, entry);
    if (!members.has(group)) members.set(group, []);
    members.get(group).push(id);
  }
  const groups = new Map();
  for (const key of [...members.keys()].sort()) {
    groups.set(key, { ...(roots.get(key) ?? { kind: 'pending' }), members: members.get(key) });
  }
  const destinations = new Set([...transfers.values()].map(transfer => 'declared:' + transfer.target));
  proposeSplits(groups, tables, incident, identifying, destinations);
  return { groups, tables };
}
