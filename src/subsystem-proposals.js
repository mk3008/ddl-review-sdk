const compare = (left, right) => left < right ? -1 : left > right ? 1 : 0;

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
function traceOwners(graph, tables) {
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
      const name = tables.get(representative).meta.subsystem;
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

export function inferSubsystems(model) {
  const graph = new Map();
  const incident = new Map();
  const identifying = new Set();
  for (const id of model.tables.keys()) {
    graph.set(id, { parents: new Set(), children: new Set() });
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
      if (!child.meta.subsystem) {
        graph.get(edge.to).children.add(edge.from);
        graph.get(edge.from).parents.add(edge.to);
      }
    }
  }

  const { owners, roots } = traceOwners(graph, model.tables);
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
    const declared = Boolean(model.tables.get(id).meta.subsystem);
    const status = declared ? 'declared' : owner ? 'suggested' : 'pending';
    let reason;
    let edges = incident.get(id);
    if (declared) {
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
    tables.set(id, { group, status, reason, edges });
    if (!members.has(group)) members.set(group, []);
    members.get(group).push(id);
  }
  const groups = new Map();
  for (const key of [...members.keys()].sort()) {
    groups.set(key, { ...(roots.get(key) ?? { kind: 'pending' }), members: members.get(key) });
  }
  return { groups, tables };
}
