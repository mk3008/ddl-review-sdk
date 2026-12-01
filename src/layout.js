import dagre from '@dagrejs/dagre';

export const cardWidth = 216;
const headerHeight = 42;
const sampleCaptionHeight = 23;
const sampleValueHeight = 23;
const rowHeight = 31;
const externalHeight = 25;
const inset = 2;

export function cardMetrics(card) {
  const sampleHeight = card.samples.length ? sampleCaptionHeight + card.samples.length * sampleValueHeight : 0;
  const rowsTop = headerHeight + sampleHeight;
  const height = rowsTop + card.columns.length * rowHeight + (card.external ? externalHeight : 0) + inset;
  return {
    height,
    connection(column) {
      const index = card.columns.indexOf(column);
      return index < 0 ? headerHeight / 2 : inset / 2 + rowsTop + (index + 0.5) * rowHeight;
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
  const loopLanes = new Map();
  const loopSpace = new Map();
  for (const edge of edges) {
    graph.setEdge(edge.to, edge.from, {}, edge.id);
    if (edge.from !== edge.to) continue;
    const depth = (loopSpace.get(edge.from) ?? 30) + 18;
    loopLanes.set(edge.id, depth);
    loopSpace.set(edge.from, depth);
  }
  dagre.layout(graph);
  const nodes = new Map(graph.nodes().map(id => {
    const { x, y, width, height } = graph.node(id);
    return [id, { x: x - width / 2, y: y - height / 2 }];
  }));
  return { nodes, loopLanes, loopSpace, width: Math.max(120, graph.graph().width), height: Math.max(100, graph.graph().height) };
}

function center(positions) {
  return (Math.min(...positions) + Math.max(...positions)) / 2;
}

export function connectionPath(edge, layout, cards) {
  // The drawing flows from the referenced key to the dependent foreign key.
  const from = layout.nodes.get(edge.to);
  const to = layout.nodes.get(edge.from);
  const sourceRows = [...new Set(edge.toColumns.map(column => from.y + cards.get(edge.to).metrics.connection(column)))];
  const targetRows = [...new Set(edge.fromColumns.map(column => to.y + cards.get(edge.from).metrics.connection(column)))];
  const self = edge.from === edge.to;
  const direction = self || from.x <= to.x ? 1 : -1;
  const sourceX = from.x + (direction > 0 ? cardWidth : 0);
  const targetX = to.x + (self || direction < 0 ? cardWidth : 0);
  let sourceY = center(sourceRows);
  let targetY = center(targetRows);
  const gap = Math.abs(targetX - sourceX);
  const labelOffset = Math.min(25, gap / 4);
  const labels = [
    [sourceX + direction * labelOffset, sourceY - 11],
    [targetX - direction * labelOffset, targetY - 11],
  ];

  if (self) {
    // Separate the two ports when a column participates on both ends.
    const sharedRows = new Set(sourceRows.filter(y => targetRows.includes(y)));
    for (const [rows, offset] of [[sourceRows, -5], [targetRows, 5]]) {
      rows.forEach((y, index) => { if (sharedRows.has(y)) rows[index] += offset; });
    }
    sourceY = center(sourceRows);
    targetY = center(targetRows);
    labels[0] = [sourceX + 18, Math.min(...sourceRows) - 10];
    labels[1] = [targetX + 18, Math.max(...targetRows) + 15];
  }

  const composite = sourceRows.length > 1 || targetRows.length > 1;
  const paths = [];
  let startX = sourceX;
  let endX = targetX;
  if (composite) {
    const branchWidth = self ? 24 : Math.min(32, gap / 3);
    startX += direction * branchWidth;
    endX += (self ? 1 : -direction) * branchWidth;
    for (const y of sourceRows) {
      paths.push({ d: branch(sourceX, y, startX, sourceY) });
    }
    for (const y of targetRows) {
      paths.push({ d: branch(endX, targetY, targetX, y), arrow: true });
    }
  }
  const bend = Math.min(82, Math.max(20, Math.abs(endX - startX) * 0.58));
  if (self) {
    const right = sourceX + layout.loopLanes.get(edge.id);
    const spread = Math.max(9, (18 - Math.abs(targetY - sourceY)) / 2);
    const vertical = targetY < sourceY ? -spread : spread;
    const middleY = (sourceY + targetY) / 2;
    // Two curves reach the outside lane and return horizontally to the FK.
    paths.push({
      d: `M ${startX} ${sourceY} C ${right} ${sourceY - vertical} ${right} ${middleY - vertical} ${right} ${middleY} C ${right} ${middleY + vertical} ${right} ${targetY + vertical} ${endX} ${targetY}`,
      arrow: !composite,
    });
  } else {
    paths.push({
      d: `M ${startX} ${sourceY} C ${startX + direction * bend} ${sourceY} ${endX - direction * bend} ${targetY} ${endX} ${targetY}`,
      arrow: !composite,
    });
  }
  return { paths, labels };
}

function branch(startX, startY, endX, endY) {
  const middleX = (startX + endX) / 2;
  return `M ${startX} ${startY} C ${middleX} ${startY} ${middleX} ${endY} ${endX} ${endY}`;
}
