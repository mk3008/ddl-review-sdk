import { parseSchema } from './schema.js';
import { arrange, cardMetrics, connectionPath } from './layout.js';
import { icons } from './icons.js';
import './style.css';

const SVG = 'http://www.w3.org/2000/svg';
let instance = 0;
const own = (object, field) => Object.hasOwn(object, field);
const sample = value => typeof value === 'string' ? value : JSON.stringify(value);
const fold = value => value.normalize('NFKC').toLowerCase();

function element(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

function svg(tag, attrs = {}, value) {
  const node = document.createElementNS(SVG, tag);
  for (const [name, arg] of Object.entries(attrs)) node.setAttribute(name, arg);
  if (value !== undefined) node.textContent = value;
  return node;
}

function button(label, action, attrs = {}) {
  const control = element('button', { type: 'button', ...attrs }, label);
  control.addEventListener('click', action);
  return control;
}

function iconButton(icon, label, action, { class: extra = '', ...attrs } = {}) {
  const control = button('', action, { class: ('icon-button ' + extra).trim(), ...attrs });
  labelIconButton(control, label);
  // Icon markup comes only from the bundled Lucide assets.
  const template = document.createElement('template');
  template.innerHTML = icon;
  const glyph = template.content.querySelector('svg');
  glyph.setAttribute('aria-hidden', 'true');
  glyph.setAttribute('focusable', 'false');
  control.append(glyph);
  return control;
}

function labelIconButton(control, label) {
  control.setAttribute('aria-label', label);
  control.title = label;
}

export function createDdlReviewViewer(root, { openFile = true } = {}) {
  const prefix = `ddl-${++instance}`;
  const shell = element('section', { class: 'ddl-review', 'aria-label': 'DDLレビュー' });
  const title = element('h1', {}, 'DDLレビュー');
  const sourceName = element('span', { class: 'source-name' });
  const heading = element('header', { class: 'page-header' },
    element('div', { class: 'heading-text' }, title, sourceName),
  );
  const status = element('p', { class: 'status', role: 'status', hidden: '' });
  const sidebar = element('aside', { class: 'sidebar', 'aria-label': 'テーブル一覧' });
  const list = element('div', { class: 'table-list' });
  const count = element('span', { class: 'muted' });
  const search = element('input', {
    type: 'search', placeholder: '現地語名・物理名で絞り込み', 'aria-label': 'テーブルを絞り込む',
  });
  const group = element('select', { id: prefix + '-group' });
  const groupFilter = element('div', { class: 'group-filter' },
    element('label', { for: group.id }, 'サブシステム'), group,
  );
  const viewport = element('div', { class: 'viewport' });
  const scroll = element('div', { class: 'graph-scroll', tabindex: '0', 'aria-label': '関係図キャンバス' });
  const extent = element('div', { class: 'graph-extent' });
  const stage = element('div', { class: 'graph-stage' });
  const popup = element('div', { class: 'popup-layer' });
  const main = element('section', { class: 'graph', 'aria-label': '関係図' });
  const toolbar = element('div', { class: 'graph-toolbar' }, element('h2', {}, '関係図'));
  const all = button('すべて', () => setScope('all'));
  const groups = button('サブシステム', () => setScope('group'));
  const local = iconButton(icons.languages, '現地語名', () => setLanguage('local'));
  const physical = iconButton(icons.codeXml, '物理名', () => setLanguage('physical'));
  let showExternal = true;
  const external = iconButton(icons.layers, '範囲外の参照先', () => {
    showExternal = !showExternal;
    render();
  });
  const zoomValue = element('span', { class: 'muted', 'aria-label': '拡大率' });
  const zoomBar = element('div', { class: 'zoom-bar' },
    iconButton(icons.minus, '縮小', () => zoomBy(1 / 1.2)),
    zoomValue,
    iconButton(icons.plus, '拡大', () => zoomBy(1.2)),
    iconButton(icons.maximize, '全体表示', fit),
  );
  const legend = element('div', { class: 'legend' }, '0..1 任意の1件　 1 必須の1件　 0..N 0件以上　　破線：範囲外');
  const dialog = element('dialog', { class: 'source-dialog', 'aria-labelledby': prefix + '-dialog-title' });
  const dialogTitle = element('h2', { id: prefix + '-dialog-title' });
  const dialogBody = element('div', { class: 'dialog-body' });
  dialog.append(element('header', {}, dialogTitle, iconButton(icons.close, '閉じる', () => dialog.close())), dialogBody);

  let model = null;
  let options = [];
  let selected = null;
  let scope = 'all';
  let language = 'local';
  let zoom = 1;
  let layout;
  let cards = new Map();
  let visibleEdges = [];
  let currentSource = '';
  let generation = 0;
  let destroyed = false;
  const folded = new Set();
  const cardNodes = new Map();
  const rowNodes = new Map();
  let openedFromList = false;

  const ddlButton = iconButton(icons.fileCode, 'DDLを表示', () => showSource({ line: 1, text: currentSource }), { disabled: '' });
  const diagnosticsButton = iconButton(icons.triangleAlert, '確認事項 0件', showDiagnostics, { hidden: '' });
  const actions = element('div', { class: 'header-actions' }, diagnosticsButton, ddlButton);
  if (openFile) {
    const file = element('input', { type: 'file', accept: '.sql,.ddl,text/plain,application/sql', hidden: '' });
    const choose = iconButton(icons.folderOpen, 'ファイルを開く', () => file.click(), { class: 'primary' });
    file.addEventListener('change', async () => {
      const picked = file.files[0];
      file.value = '';
      if (!picked) return;
      const request = ++generation;
      try {
        const sql = await picked.text();
        if (request === generation && !destroyed) setDDL({ sql, sourceName: picked.name });
      } catch (error) {
        if (request !== generation || destroyed) return;
        reportError(error);
      }
    });
    actions.prepend(choose, file);
  }
  heading.append(actions);
  sidebar.append(
    element('span', { class: 'filter-label' }, '表示範囲'),
    element('div', { class: 'seg', 'aria-label': '表示範囲' }, groups, all),
    groupFilter,
    element('div', { class: 'list-heading' }, element('h2', {}, 'テーブル'), count),
    search,
    list,
  );
  toolbar.append(element('div', { class: 'graph-actions' }, external,
    element('div', { class: 'seg', 'aria-label': '名前の表示' }, local, physical)));
  extent.append(stage);
  scroll.append(extent);
  viewport.append(scroll, popup, zoomBar, legend);
  main.append(toolbar, viewport);
  shell.append(heading, status, element('div', { class: 'workspace' }, sidebar, main), dialog);
  root.replaceChildren(shell);

  function reportError(error) {
    status.textContent = model ? `${error.message} 前回の図を表示しています。` : error.message;
    status.hidden = false;
  }

  function setDDL({ sql, sourceName: name = '' }) {
    if (destroyed) throw new Error('This viewer has been destroyed.');
    generation++;
    let next;
    try {
      next = parseSchema(sql.replace(/^\uFEFF/, ''));
    } catch (error) {
      reportError(error);
      throw error;
    }
    model = next;
    currentSource = sql;
    sourceName.textContent = name;
    const names = new Map();
    for (const table of model.tables.values()) {
      const key = table.meta.subsystem ?? '';
      names.set(key, (names.get(key) ?? 0) + 1);
    }
    options = [...names.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)));
    group.replaceChildren(...options.map(name => element('option', { value: name }, name || '未分類')));
    scope = options.some(Boolean) ? 'group' : 'all';
    search.value = '';
    selected = null;
    folded.clear();
    scroll.scrollTo(0, 0);
    status.hidden = true;
    ddlButton.disabled = false;
    diagnosticsButton.hidden = !model.diagnostics.length;
    labelIconButton(diagnosticsButton, `確認事項 ${model.diagnostics.length}件`);
    render();
    setZoom(Math.max(0.75, Math.min(1, fitScale())));
  }

  function display(item) {
    return (language === 'local' && item.meta.localName) || item.name;
  }

  function setLanguage(value) {
    language = value;
    renderList();
    refreshGraph();
    renderPopup();
  }

  function setScope(value) {
    scope = value;
    selected = null;
    render();
    scroll.scrollTo(0, 0);
  }

  function baseTables() {
    if (!model) return [];
    return [...model.tables.values()].filter(table =>
      scope === 'all' || (table.meta.subsystem ?? '') === group.value,
    );
  }

  function renderList() {
    const term = fold(search.value.trim());
    const visible = baseTables().filter(table =>
      [table.displayName, table.meta.localName ?? ''].some(name => fold(name).includes(term)),
    );
    count.textContent = `${visible.length}件`;
    list.replaceChildren(...visible.map(table => button(display(table), () => {
      select({ id: table.id }, true);
    }, {
      class: 'table-entry', title: table.displayName, 'data-table': table.id,
      'aria-current': String(table.id === selected?.id),
    })));
    if (!visible.length && model) list.append(element('p', { class: 'muted' }, '該当するテーブルがありません。'));
  }

  function render() {
    groups.setAttribute('aria-pressed', scope === 'group');
    all.setAttribute('aria-pressed', scope === 'all');
    groups.disabled = !model;
    all.disabled = !model;
    groupFilter.hidden = scope !== 'group';
    external.hidden = scope !== 'group';
    external.setAttribute('aria-pressed', String(showExternal));
    search.disabled = !model;
    zoomBar.hidden = !model;
    legend.hidden = !model;
    renderList();
    if (!model) {
      extent.style.removeProperty('width');
      stage.replaceChildren(element('p', { class: 'empty' }, openFile ? 'SQLファイルを開いて関係図を表示できます。' : 'DDLを読み込むと関係図が表示されます。'));
      return;
    }

    const base = new Set(baseTables().map(table => table.id));
    const outside = new Map();
    if (scope === 'group' && showExternal) {
      for (const edge of model.edges) {
        if (base.has(edge.from) === base.has(edge.to)) continue;
        const outgoing = base.has(edge.from);
        const id = outgoing ? edge.to : edge.from;
        const cols = outside.get(id) ?? new Set();
        for (const name of outgoing ? edge.toColumns : edge.fromColumns) cols.add(name);
        outside.set(id, cols);
      }
    }

    cards = new Map();
    for (const id of [...base, ...outside.keys()]) {
      const table = model.tables.get(id);
      const boundary = outside.get(id);
      const columns = folded.has(id) ? [] : [...table.columns.keys()].filter(name => !boundary || boundary.has(name));
      const card = { table, columns, external: Boolean(boundary), hasSample: !boundary && own(table.meta, 'sample') };
      cards.set(id, { ...card, metrics: cardMetrics(card) });
    }
    if (selected && !cards.has(selected.id)) selected = null;
    visibleEdges = model.edges.filter(edge =>
      cards.has(edge.from) && cards.has(edge.to) && (base.has(edge.from) || base.has(edge.to)),
    );
    layout = arrange(cards, visibleEdges);
    refreshGraph();
    setZoom(zoom);
    renderPopup();
  }

  function drawEdges() {
    const canvas = svg('svg', { class: 'edges', width: layout.width, height: layout.height, 'aria-hidden': 'true' });
    const defs = svg('defs');
    for (const [suffix, color] of [['normal', '#7187aa'], ['active', '#2563eb']]) {
      const marker = svg('marker', {
        id: `${prefix}-${suffix}`, viewBox: '0 0 8 8', refX: 8, refY: 4,
        markerWidth: 7, markerHeight: 7, orient: 'auto',
      });
      marker.append(svg('path', { d: 'M 0 0 L 8 4 L 0 8 Z', fill: color }));
      defs.append(marker);
    }
    canvas.append(defs);
    for (const edge of [...visibleEdges].sort((a, b) => Number(isActive(a)) - Number(isActive(b)))) {
      const route = connectionPath(edge, layout, cards);
      const active = isActive(edge);
      const dashed = cards.get(edge.from).external || cards.get(edge.to).external;
      const edgeGroup = svg('g', { class: active ? 'edge-active' : 'edge' });
      edgeGroup.append(
        svg('title', {}, `${edge.fromColumns.join(', ')} → ${edge.toColumns.join(', ')}`),
        svg('path', {
          class: dashed ? 'edge-line dashed' : 'edge-line',
          d: route.path, 'marker-end': `url(#${prefix}-${active ? 'active' : 'normal'})`,
        }),
      );
      for (const [i, value] of [edge.fromMultiplicity, edge.toMultiplicity].entries()) {
        const [x, y] = route.labels[i];
        edgeGroup.append(svg('text', { x, y, class: 'edge-label' }, value));
      }
      canvas.append(edgeGroup);
    }
    return canvas;
  }

  function isActive(edge) {
    if (!selected) return false;
    return [[edge.from, edge.fromColumns], [edge.to, edge.toColumns]].some(([id, columns]) =>
      id === selected.id && (selected.column === undefined || columns.includes(selected.column)),
    );
  }

  function refreshGraph() {
    local.setAttribute('aria-pressed', language === 'local');
    physical.setAttribute('aria-pressed', language === 'physical');
    if (!model) return;
    const related = new Map();
    for (const edge of visibleEdges.filter(isActive)) {
      for (const [id, columns] of [[edge.from, edge.fromColumns], [edge.to, edge.toColumns]]) {
        const existing = related.get(id) ?? new Set();
        for (const col of columns) existing.add(col);
        related.set(id, existing);
      }
    }
    cardNodes.clear();
    rowNodes.clear();
    stage.replaceChildren(drawEdges());
    let index = 0;
    for (const [id, card] of cards) {
      const { table, columns } = card;
      const active = id === selected?.id;
      const node = element('article', { class: `table-card${card.external ? ' boundary' : ''}${active ? ' active' : ''}` });
      const position = layout.nodes.get(id);
      node.style.left = position.x + 'px';
      node.style.top = position.y + 'px';
      const name = display(table);
      const tableButton = button(name, () => select({ id }), { class: 'table-title', title: table.displayName });
      const expanded = !folded.has(id);
      const rowId = `${prefix}-rows-${index++}`;
      const toggle = iconButton(icons.chevronDown, `${name}の列を${expanded ? '折りたたむ' : '展開する'}`, () => {
        if (expanded) folded.add(id);
        else folded.delete(id);
        if (expanded && selected?.id === id && selected.column !== undefined) selected = null;
        render();
        cardNodes.get(id)?.querySelector('.column-toggle')?.focus({ preventScroll: true });
      }, {
        class: 'column-toggle', 'aria-expanded': String(expanded), 'aria-controls': rowId,
      });
      const tag = element('span', { class: 'tag' }, card.external ? table.meta.subsystem || '未分類' : 'TABLE');
      node.append(element('header', {}, tableButton, tag, toggle));
      if (card.hasSample) node.append(element('div', { class: 'table-sample', title: sample(table.meta.sample) },
        element('b', {}, '例 '), sample(table.meta.sample),
      ));
      const rows = element('div', { id: rowId });
      const renderedRows = new Map();
      for (const key of columns) {
        const column = table.columns.get(key);
        const mark = (active && selected?.column === key) || related.get(id)?.has(key);
        const row = button('', () => select({ id, column: key }), {
          class: mark ? 'column highlighted' : 'column', title: column.name,
          'aria-pressed': String(active && selected.column === key),
        });
        const badges = element('span', { class: 'badges' });
        if (column.primary) badges.append(element('span', { class: 'tag pk' }, 'PK'));
        if (column.foreign) badges.append(element('span', { class: 'tag fk' }, 'FK'));
        row.append(element('span', { class: 'column-label' }, display(column)), badges);
        rows.append(row);
        renderedRows.set(key, row);
      }
      node.append(rows);
      if (card.external) node.append(element('div', { class: 'boundary-info' }, '範囲外・関係列のみ'));
      stage.append(node);
      cardNodes.set(id, node);
      rowNodes.set(id, renderedRows);
    }
  }

  function selectionAnchor() {
    if (!selected) return null;
    return rowNodes.get(selected.id)?.get(selected.column) ?? cardNodes.get(selected.id)?.querySelector('.table-title');
  }

  function select(value, reveal = false) {
    selected = value;
    openedFromList = reveal;
    renderList();
    refreshGraph();
    if (reveal) revealCard(value.id);
    const anchor = selectionAnchor();
    if (reveal) listEntry(value.id)?.focus({ preventScroll: true });
    else anchor?.focus({ preventScroll: true });
    renderPopup();
  }

  function revealCard(id) {
    const card = cardNodes.get(id);
    if (!card) return;
    const box = card.getBoundingClientRect();
    const view = scroll.getBoundingClientRect();
    if (box.left < view.left || box.right > view.right || box.top < view.top || box.bottom > view.bottom) {
      scroll.scrollTo(Math.max(0, card.offsetLeft * zoom - 22), Math.max(0, card.offsetTop * zoom - 22));
    }
  }

  function listEntry(id) {
    return [...list.children].find(node => node.dataset.table === id);
  }

  function closePopup(returnFocus = false) {
    const { id, column } = selected;
    selected = null;
    renderList();
    refreshGraph();
    renderPopup();
    if (returnFocus) {
      const control = openedFromList ? listEntry(id) :
        rowNodes.get(id)?.get(column) ?? cardNodes.get(id)?.querySelector('.table-title');
      control?.focus({ preventScroll: true });
    }
  }

  function renderPopup() {
    popup.replaceChildren();
    const anchor = selectionAnchor();
    if (!anchor) return;
    const table = model.tables.get(selected.id);
    const column = table.columns.get(selected.column);
    const item = column ?? table;
    const card = element('section', { class: 'popover', 'aria-label': '詳細' });
    const body = element('div', { class: 'popover-body' });
    const primary = display(item);
    const secondary = language === 'physical' ? item.meta.localName : column?.name ?? table.displayName;
    body.append(element('header', {},
      element('strong', {}, primary),
      iconButton(icons.close, '説明を閉じる', () => closePopup(true), { class: 'close' }),
    ));
    if (secondary && secondary !== primary) {
      body.append(element(language === 'physical' ? 'div' : 'code', { class: 'secondary-name' }, secondary));
    }
    if (item.meta.comment) body.append(element('p', {}, item.meta.comment));
    const info = element('dl');
    if (own(item.meta, 'sample')) info.append(element('dt', {}, 'サンプル値'), element('dd', {}, sample(item.meta.sample)));
    if (column) info.append(element('dt', {}, '型・制約'), element('dd', {}, `${column.type} · ${column.nullable ? 'NULL可' : 'NOT NULL'}`));
    if (info.childElementCount) body.append(info);
    body.append(button(`DDL定義 · ${item.source.line}行`, () => showSource(item.source)));
    if (item.commentSource) body.append(button(`コメント · ${item.commentSource.line}行`, () => showSource(item.commentSource)));
    const sources = new Set(visibleEdges.filter(isActive).map(edge => edge.source));
    sources.delete(item.source);
    for (const source of sources) body.append(button(`外部キー · ${source.line}行`, () => showSource(source)));
    const tail = svg('svg', { class: 'popover-tail', viewBox: '0 0 10 16', 'aria-hidden': 'true', focusable: 'false' });
    tail.append(svg('path', { d: 'M 10 0 L 1 8 L 10 16' }));
    card.append(body, tail);
    popup.append(card);
    positionPopup();
  }

  function positionPopup() {
    const position = popup.firstElementChild;
    const anchor = selectionAnchor();
    if (!position || !anchor) return;
    const frame = viewport.getBoundingClientRect();
    const row = anchor.getBoundingClientRect();
    if (row.right < frame.left || row.left > frame.right || row.bottom < frame.top || row.top > frame.bottom) {
      position.style.visibility = 'hidden';
      return;
    }
    position.style.visibility = '';
    const width = position.offsetWidth;
    const height = position.offsetHeight;
    const maxX = frame.width - width - 8;
    const maxY = frame.height - height - 8;
    const right = row.right - frame.left + 13;
    const left = row.left - frame.left - width - 13;
    const anchorY = (row.top + row.bottom) / 2 - frame.top;
    const rowY = Math.max(8, Math.min(maxY, anchorY - 19));
    const nearby = [...cardNodes.values(), ...stage.querySelectorAll('.edge-active')]
      .map(node => node.getBoundingClientRect());
    const intersects = (box, x, y) =>
      x + frame.left < box.right + 5 && x + width + frame.left > box.left - 5 &&
      y + frame.top < box.bottom + 5 && y + height + frame.top > box.top - 5;
    const low = Math.max(rowY, ...nearby.filter(box => intersects(box, right, rowY))
      .map(box => box.bottom - frame.top + 11));
    const selectedCard = cardNodes.get(selected.id).getBoundingClientRect();
    const bottom = selectedCard.bottom - frame.top + 12;
    const beside = Math.max(8, Math.min(maxX, selectedCard.left - frame.left));
    const candidates = [
      { side: 'right', x: right, y: rowY },
      { side: 'left', x: left, y: rowY },
      { side: 'below', x: beside, y: bottom },
      { side: 'right', x: right, y: low },
    ];
    const current = candidates.find(({ x, y }) => x >= 8 && x <= maxX && y >= 8 && y <= maxY &&
      !nearby.some(box => intersects(box, x, y))) ??
      { side: 'below', x: beside, y: Math.max(8, Math.min(maxY, bottom)) };
    position.dataset.side = current.side;
    position.style.left = current.x + 'px';
    position.style.top = current.y + 'px';
    const tailY = anchorY - current.y;
    const tailX = (row.left + row.right) / 2 - frame.left - current.x;
    const aligned = current.side === 'below'
      ? current.y >= row.bottom - frame.top + 8 && tailX >= 13 && tailX <= width - 13
      : tailY >= 13 && tailY <= height - 13;
    position.toggleAttribute('data-tail', aligned);
    position.style.setProperty('--arrow-top', tailY + 'px');
    position.style.setProperty('--arrow-left', tailX + 'px');
  }

  function showSource(source) {
    dialogTitle.textContent = `${sourceName.textContent || 'DDL'} · ${source.line}行`;
    dialogBody.replaceChildren(element('pre', {}, source.text));
    if (!dialog.open) dialog.showModal();
  }

  function showDiagnostics() {
    dialogTitle.textContent = '確認事項';
    dialogBody.replaceChildren(...model.diagnostics.map(({ message, source }) =>
      element('p', {}, message, ' ', button(`${source.line}行`, () => showSource(source))),
    ));
    if (!dialog.open) dialog.showModal();
  }

  function setZoom(value) {
    zoom = value;
    if (!layout) return;
    stage.style.transform = `scale(${zoom})`;
    extent.style.width = Math.ceil(layout.width * zoom) + 'px';
    extent.style.height = Math.ceil(layout.height * zoom) + 'px';
    zoomValue.textContent = Math.round(zoom * 100) + '%';
    positionPopup();
  }

  function zoomBy(factor) {
    const next = Math.min(1.8, Math.max(0.15, zoom * factor));
    const x = scroll.scrollLeft + scroll.clientWidth / 2;
    const y = scroll.scrollTop + scroll.clientHeight / 2;
    const scale = next / zoom;
    setZoom(next);
    scroll.scrollTo(x * scale - scroll.clientWidth / 2, y * scale - scroll.clientHeight / 2);
  }

  function fitScale() {
    return layout ? Math.max(0.15, Math.min(1, (scroll.clientWidth - 14) / layout.width,
      (scroll.clientHeight - 55) / layout.height)) : 1;
  }

  function fit() {
    setZoom(fitScale());
    scroll.scrollTo(0, 0);
  }

  let drag = null;
  scroll.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'mouse' || event.button !== 0 || event.target.closest('button')) return;
    drag = [event.clientX + scroll.scrollLeft, event.clientY + scroll.scrollTop];
    scroll.setPointerCapture(event.pointerId);
  });
  scroll.addEventListener('pointermove', event => {
    if (drag) scroll.scrollTo(drag[0] - event.clientX, drag[1] - event.clientY);
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    scroll.addEventListener(name, () => { drag = null; });
  }
  const resized = new ResizeObserver(positionPopup);
  resized.observe(viewport);
  scroll.addEventListener('scroll', positionPopup);
  sidebar.addEventListener('input', event => { if (event.target === search) renderList(); });
  group.addEventListener('change', () => setScope('group'));
  shell.addEventListener('keydown', event => {
    if (event.key === 'Escape' && selected && !dialog.open) closePopup(true);
  });
  render();
  return {
    setDDL,
    destroy() {
      destroyed = true;
      resized.disconnect();
      shell.remove();
    },
  };
}
