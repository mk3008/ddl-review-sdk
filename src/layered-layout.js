// Arrange dependency layers directly. The viewer computes its own FK curves.
export function placeDependencyLayers(graph, loopSpace) {
  const nodes = new Map(graph.nodes().map(id => [id, {
    id, height: graph.node(id).height, rank: 0, y: 0, parents: [], children: [],
  }]));
  for (const edge of graph.edges()) {
    if (edge.v === edge.w) continue;
    const parent = nodes.get(edge.v);
    const child = nodes.get(edge.w);
    parent.children.push(child);
    child.parents.push(parent);
  }

  const pending = [];
  let forest = true;
  for (const node of nodes.values()) {
    node.remaining = node.parents.length;
    if (!node.remaining) pending.push(node);
    if (node.parents.some(parent => parent !== node.parents[0])) forest = false;
  }
  // A depth-first topological traversal keeps siblings together on each layer.
  const layers = [];
  let visited = 0;
  while (pending.length) {
    const node = pending.pop();
    const layer = layers[node.rank] ??= [];
    node.y = layer.length;
    layer.push(node);
    visited++;
    for (const child of node.children) {
      child.rank = Math.max(child.rank, node.rank + 1);
      if (--child.remaining === 0) pending.push(child);
    }
  }
  if (visited !== nodes.size) return false;

  // An edge spanning other table layers can be hidden by an intervening card.
  // Keep the full Dagre placement for those graphs.
  for (const node of nodes.values()) {
    if (node.children.some(child => child.rank !== node.rank + 1)) return false;
  }

  const config = graph.graph();
  const reversed = layers.slice().reverse();
  for (let pass = 0; pass < 8; pass++) {
    const forward = pass % 2 === 0;
    for (const layer of forward ? layers : reversed) {
      for (const node of layer) {
        const neighbors = forward ? node.parents : node.children;
        node.target = neighbors.length
          ? neighbors.reduce((sum, other) => sum + other.y, 0) / neighbors.length
          : node.y;
      }
      if (!forest) layer.sort((a, b) => a.target - b.target);
      separate(layer, config.nodesep);
    }
  }

  let top = Infinity;
  let bottom = -Infinity;
  for (const node of nodes.values()) {
    top = Math.min(top, node.y - node.height / 2);
    bottom = Math.max(bottom, node.y + node.height / 2);
  }
  let left = config.marginx;
  for (const layer of layers) {
    let width = 0;
    let loops = 0;
    for (const node of layer) {
      const card = graph.node(node.id);
      card.x = left + card.width / 2;
      card.y = config.marginy + node.y - top;
      width = Math.max(width, card.width);
      loops = Math.max(loops, loopSpace.get(node.id) ?? 0);
    }
    config.width = left + width + loops + config.marginx;
    left += width + Math.max(config.ranksep, loops + 16);
  }
  config.height = bottom - top + 2 * config.marginy;
  return true;
}

// Fit the centers to their targets with a minimum gap. Merge neighboring
// blocks whenever their target offsets would put cards on top of each other.
function separate(layer, gap) {
  const blocks = [];
  let offset = 0;
  for (const [index, node] of layer.entries()) {
    node.offset = offset + node.height / 2;
    offset += node.height + gap;
    const block = { first: index, count: 1, sum: node.target - node.offset };
    while (blocks.length) {
      const prior = blocks.at(-1);
      if (prior.sum / prior.count <= block.sum / block.count) break;
      blocks.pop();
      block.first = prior.first;
      block.count += prior.count;
      block.sum += prior.sum;
    }
    blocks.push(block);
  }
  for (const block of blocks) {
    const shift = block.sum / block.count;
    for (let i = block.first; i < block.first + block.count; i++) {
      layer[i].y = layer[i].offset + shift;
    }
  }
}
