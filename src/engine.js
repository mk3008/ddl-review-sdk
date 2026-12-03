import { arrange, cardMetrics, cardWidth, connectionPath, selfLoopHeadroom } from './layout.js';

export { parseSchema, readTableReferences } from './schema.js';
export { describeSelection, resolveEvidence } from './evidence.js';

/** Compute the same card geometry and foreign-key paths as the reference viewer. */
export function layoutDiagram(model, { cards: display, edgeIds, positions } = {}) {
  const cards = new Map();
  for (const id of (display ?? model.tables).keys()) {
    const table = model.tables.get(id);
    if (!table) continue;
    const options = display?.get(id);
    const columns = options?.columns ?? [...table.columns.keys()];
    const summaryHeight = options?.summaryHeight ?? 0;
    if (!Number.isFinite(summaryHeight) || summaryHeight < 0) throw new RangeError('Invalid summary height');
    const card = { table, columns, summaryHeight, external: options?.external === true };
    card.metrics = cardMetrics(card);
    cards.set(id, card);
  }
  const edges = model.edges.filter(edge => cards.has(edge.from) && cards.has(edge.to) && (!edgeIds || edgeIds.has(edge.id)));
  const layout = arrange(cards, edges);
  const edgesById = new Map(edges.map(edge => [edge.id, edge]));
  for (const [id, node] of layout.nodes) {
    node.width = cardWidth;
    node.height = cards.get(id).metrics.height;
    node.loopSpace = layout.loopSpace.get(id) ?? 0;
    node.loopHeadroom = selfLoopHeadroom(layout.loopSpace, id);
  }
  function moveTable(id, position) {
    const node = layout.nodes.get(id);
    if (!node || !Number.isFinite(position?.x) || !Number.isFinite(position.y)) return false;
    node.x = position.x;
    node.y = position.y;
    return true;
  }
  if (positions) {
    for (const [id, position] of positions) moveTable(id, position);
  }
  return {
    nodes: layout.nodes, width: layout.width, height: layout.height, moveTable,
    route(edgeId) {
      const edge = edgesById.get(edgeId);
      return edge ? connectionPath(edge, layout, cards) : null;
    },
  };
}
