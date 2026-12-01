import dagre from '@dagrejs/dagre';
import { placeDependencyLayers } from './layered-layout.js';

export const cardWidth = 216;
const headerHeight = 42;
const rowHeight = 31;
const externalHeight = 25;
const inset = 2;

export function cardMetrics(card) {
  const rowsTop = headerHeight + card.summaryHeight;
  const height = rowsTop + card.columns.length * rowHeight + (card.external ? externalHeight : 0) + inset;
  return {
    height,
    connection(column) {
      const index = card.columns.indexOf(column);
      return index < 0 ? headerHeight / 2 : inset / 2 + rowsTop + (index + 0.5) * rowHeight;
    },
  };
}

// Dagre calls the ranker after temporarily reversing feedback edges in cycles.
function rankFromParents(graph) {
  const pending = new Map();
  const queue = [];
  for (const id of graph.nodes()) {
    const count = graph.inEdges(id).length;
    pending.set(id, count);
    graph.node(id).rank = 0;
    if (count === 0) queue.push(id);
  }
  for (let index = 0; index < queue.length; index++) {
    const parent = queue[index];
    for (const edge of graph.outEdges(parent)) {
      const child = graph.node(edge.w);
      child.rank = Math.max(child.rank, graph.node(parent).rank + graph.edge(edge).minlen);
      const count = pending.get(edge.w) - 1;
      pending.set(edge.w, count);
      if (count === 0) queue.push(edge.w);
    }
  }
}

export function arrange(cards, edges) {
  const graph = new dagre.graphlib.Graph({ multigraph: true }).setGraph({
    rankdir: 'LR', ranker: rankFromParents, ranksep: 120, nodesep: 36, edgesep: 18, marginx: 52, marginy: 38,
  }).setDefaultEdgeLabel(() => ({}));
  const loopLanes = new Map();
  const loopSpace = new Map();
  const compositeGroups = new Map();
  for (const edge of edges) {
    if (edge.from !== edge.to) {
      if (edge.fromColumns.length > 1) {
        const key = JSON.stringify([edge.from, edge.to].sort());
        const group = compositeGroups.get(key) ?? [];
        group.push(edge.id);
        compositeGroups.set(key, group);
      }
      continue;
    }
    const sourceColumn = edge.fromColumns.length === 1 ? edge.toColumns[0] : undefined;
    const rowOffset = cards.get(edge.to).metrics.connection(sourceColumn);
    const depth = Math.max((loopSpace.get(edge.from) ?? 30) + 18, Math.min(72, rowOffset));
    loopLanes.set(edge.id, depth);
    loopSpace.set(edge.from, depth);
  }
  // Reserve room above the cards for the curves and their cardinality labels.
  for (const card of cards.values()) {
    const id = card.table.id;
    graph.setNode(id, { width: cardWidth, height: card.metrics.height + selfLoopHeadroom(loopSpace, id) });
  }
  for (const edge of edges) {
    if (edge.from !== edge.to) graph.setEdge(edge.to, edge.from, {}, edge.id);
  }
  // Dagre orders cards and routes long or cyclic dependencies within the dependency ranks.
  if (cards.size < 24 || !placeDependencyLayers(graph, loopSpace)) dagre.layout(graph);
  const nodes = new Map(graph.nodes().map(id => {
    const { x, y, width, height } = graph.node(id);
    return [id, { x: x - width / 2, y: y - height / 2 + selfLoopHeadroom(loopSpace, id) }];
  }));
  const headerLanes = new Map();
  for (const group of compositeGroups.values()) {
    group.forEach((id, index) => headerLanes.set(id, index - (group.length - 1) / 2));
  }
  return { nodes, loopLanes, loopSpace, headerLanes, width: Math.max(120, graph.graph().width), height: Math.max(100, graph.graph().height) };
}

export function selfLoopHeadroom(loopSpace, id) {
  const depth = loopSpace.get(id);
  return depth === undefined ? 0 : depth + 12;
}

export function connectionPath(edge, layout, cards) {
  // The drawing flows from the referenced key to the dependent foreign key.
  const from = layout.nodes.get(edge.to);
  const to = layout.nodes.get(edge.from);
  const composite = edge.fromColumns.length > 1;
  const sourceColumn = composite ? undefined : edge.toColumns[0];
  const targetColumn = composite ? undefined : edge.fromColumns[0];
  const lane = layout.headerLanes.get(edge.id) ?? 0;
  const portOffset = 10 * Math.tanh(lane / 1.5);
  const sourceY = from.y + cards.get(edge.to).metrics.connection(sourceColumn) + portOffset;
  const targetY = to.y + cards.get(edge.from).metrics.connection(targetColumn) + portOffset;
  if (edge.from === edge.to) {
    const x = from.x + cardWidth;
    const depth = layout.loopLanes.get(edge.id);
    const span = sourceY - to.y + depth;
    const radius = Math.min(span / 2, depth, 146);
    const centerY = to.y - depth + radius;
    const topX = x - radius;
    const path = [`M ${x} ${sourceY}`];
    if (2 * radius === span) {
      path.push(`A ${radius} ${radius} 0 1 0 ${topX} ${centerY}`);
    } else {
      // A low source row needs a vertical tangent between the quarter turn and the upper semicircle.
      path.push(`a ${radius} ${radius} 0 0 0 ${radius} ${-radius}`, `V ${centerY}`,
        `A ${radius} ${radius} 0 0 0 ${topX} ${centerY}`);
    }
    if (radius < depth) path.push(`V ${to.y}`);
    return {
      d: path.join(' '),
      labels: [[x + 18, sourceY + 15], [topX - 16, to.y - 10]],
    };
  }

  const direction = from.x <= to.x ? 1 : -1;
  const sourceX = from.x + (direction > 0 ? cardWidth : 0);
  const targetX = to.x + (direction < 0 ? cardWidth : 0);
  const gap = Math.abs(targetX - sourceX);
  const bend = Math.min(82, Math.max(20, gap * 0.58));
  const labelOffset = Math.min(25, gap / 4);
  const curveOffset = 15 * lane;
  return {
    d: `M ${sourceX} ${sourceY} C ${sourceX + direction * bend} ${sourceY + curveOffset} ${targetX - direction * bend} ${targetY + curveOffset} ${targetX} ${targetY}`,
    labels: [[sourceX + direction * labelOffset, sourceY - 11], [targetX - direction * labelOffset, targetY - 11]],
  };
}
