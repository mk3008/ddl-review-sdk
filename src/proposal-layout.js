import { cardWidth, selfLoopHeadroom } from './layout.js';

// Keep unchanged cards fixed. Give resized cards first use of their previous
// positions before packing newly revealed cards into the remaining space.
export function expandProposalLayout(layout, cards, pinned, changedSizes = new Set()) {
  if (!pinned.size) return;
  const gap = 16;
  const resized = new Map();
  const added = new Map();
  const occupied = new Map();
  function reserve(box) {
    for (let band = Math.floor(box.left / cardWidth); band <= Math.floor(box.right / cardWidth); band++) {
      if (!occupied.has(band)) occupied.set(band, []);
      occupied.get(band).push(box);
    }
  }

  for (const [id, initial] of layout.nodes) {
    const fixed = pinned.get(id);
    const { x, y } = fixed ?? initial;
    const headroom = selfLoopHeadroom(layout.loopSpace, id);
    const right = x + cardWidth + Math.min(146, layout.loopSpace.get(id) ?? 0);
    const box = { id, left: x, right, top: y - headroom, bottom: y + cards.get(id).metrics.height, headroom };
    if (fixed && !changedSizes.has(id)) {
      layout.nodes.set(id, { x, y });
      reserve(box);
    } else {
      const columns = fixed ? resized : added;
      if (!columns.has(x)) columns.set(x, []);
      columns.get(x).push(box);
    }
  }

  for (const columns of [resized, added]) {
    for (const [x, boxes] of [...columns].sort(([a], [b]) => a - b)) packColumn(x, boxes);
  }

  function packColumn(x, boxes) {
    const right = boxes.reduce((max, box) => Math.max(max, box.right), x);
    const neighbors = new Set();
    for (let band = Math.floor((x - gap) / cardWidth); band <= Math.floor((right + gap) / cardWidth); band++) {
      for (const other of occupied.get(band) ?? []) {
        if (x < other.right + gap && right + gap > other.left) neighbors.add(other);
      }
    }
    const obstacles = [...neighbors].sort((a, b) => a.top - b.top);
    let obstacle = 0;
    let nextTop = -Infinity;
    for (const box of boxes.sort((a, b) => a.top - b.top)) {
      const height = box.bottom - box.top;
      let top = Math.max(box.top, nextTop);
      while (obstacle < obstacles.length && obstacles[obstacle].top < top + height + gap) {
        top = Math.max(top, obstacles[obstacle++].bottom + gap);
      }
      box.top = top;
      box.bottom = top + height;
      layout.nodes.set(box.id, { x, y: top + box.headroom });
      reserve(box);
      nextTop = box.bottom + gap;
    }
  }
}
