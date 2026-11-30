import dagre from '@dagrejs/dagre';

export const cardWidth = 216;
const headerHeight = 42;
const sampleHeight = 27;
const rowHeight = 31;
const externalHeight = 25;
const inset = 2;

export function cardMetrics(card) {
  const rowsTop = headerHeight + (card.hasSample ? sampleHeight : 0);
  const height = rowsTop + card.columns.length * rowHeight + (card.external ? externalHeight : 0) + inset;
  return {
    height,
    connection(column) {
      const index = card.columns.indexOf(column);
      return index < 0 ? headerHeight / 2 : rowsTop + (index + 0.5) * rowHeight;
    },
  };
}

export function arrange(cards, edges) {
  const graph = new dagre.graphlib.Graph({ multigraph: true }).setGraph({
    rankdir: 'LR', ranksep: 120, nodesep: 36, edgesep: 18, marginx: 52, marginy: 38,
  }).setDefaultEdgeLabel(() => ({}));
  for (const card of cards.values()) {
    graph.setNode(card.table.id, { width: cardWidth, height: card.metrics.height });
  }
  for (const edge of edges) graph.setEdge(edge.to, edge.from, {}, edge.id);
  dagre.layout(graph);
  const nodes = new Map(graph.nodes().map(id => {
    const { x, y, width, height } = graph.node(id);
    return [id, { x: x - width / 2, y: y - height / 2 }];
  }));
  return { nodes, width: Math.max(120, graph.graph().width), height: Math.max(100, graph.graph().height) };
}

export function connectionPath(edge, layout, cards) {
  // The drawing flows from the referenced key to the dependent foreign key.
  const from = layout.nodes.get(edge.to);
  const to = layout.nodes.get(edge.from);
  const sourceY = from.y + cards.get(edge.to).metrics.connection(edge.toColumns[0]);
  const targetY = to.y + cards.get(edge.from).metrics.connection(edge.fromColumns[0]);
  if (edge.from === edge.to) {
    const x = from.x + cardWidth;
    const detour = x + 38;
    const endY = targetY === sourceY ? targetY + 10 : targetY;
    return {
      path: `M ${x} ${sourceY} C ${detour} ${sourceY - 24} ${detour} ${endY + 24} ${x} ${endY}`,
      labels: [[x + 30, sourceY - 10], [x + 30, endY + 15]],
    };
  }
  const direction = from.x <= to.x ? 1 : -1;
  const sourceX = from.x + (direction > 0 ? cardWidth : 0);
  const targetX = to.x + (direction > 0 ? 0 : cardWidth);
  const bend = Math.min(82, Math.max(20, Math.abs(targetX - sourceX) * 0.58));
  const horizontalGap = Math.abs(targetX - sourceX);
  const spread = Math.min(25, horizontalGap / 4);
  return {
    path: `M ${sourceX} ${sourceY} C ${sourceX + direction * bend} ${sourceY} ${targetX - direction * bend} ${targetY} ${targetX} ${targetY}`,
    labels: [[sourceX + direction * spread, sourceY - 11], [targetX - direction * spread, targetY - 11]],
  };
}
