import { parseSchema } from './schema.js';
import { arrange, cardMetrics, cardWidth, connectionPath, selfLoopHeadroom } from './layout.js';
import { icons } from './icons.js';
import { version } from '../package.json';
import { readSaved, writeSaved, diagramKey } from './preferences.js';
import { currentGroupKey, membershipChoices } from './membership-worlds.js';
import { inferSubsystems } from './subsystem-proposals.js';
import { proposalGroupName, proposalEvidence } from './proposal-details.js';
import { expandProposalLayout } from './proposal-layout.js';
import { SchemaError, translate } from './messages.js';
import './style.css';

const SVG = 'http://www.w3.org/2000/svg';
const dragMargin = 4;
const edgeZone = 36;
const edgeSpeed = 0.45;
let instance = 0;
const own = (object, field) => Object.hasOwn(object, field);
function sampleValues(meta) {
  if (!own(meta, 'sample')) return [];
  const values = Array.isArray(meta.sample) ? meta.sample : [meta.sample];
  return values.map(value => typeof value === 'string' ? value : JSON.stringify(value));
}
const fold = value => value.normalize('NFKC').toLowerCase();
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function edgeVelocity(pointer, start, end) {
  const zone = Math.min(edgeZone, (end - start) / 3);
  if (zone <= 0) return 0;
  const position = clamp(pointer, start, end);
  if (position < start + zone) return edgeSpeed * (start + zone - position) / zone;
  if (position > end - zone) return -edgeSpeed * (position - end + zone) / zone;
  return 0;
}

function keepWithinCanvas(desired, cardSize, canvasSize, grabOffset) {
  if (cardSize + dragMargin * 2 <= canvasSize) {
    return clamp(desired, dragMargin, canvasSize - cardSize - dragMargin);
  }
  // A card larger than the viewport can still be moved from its grabbed point.
  return clamp(desired, dragMargin - grabOffset, canvasSize - dragMargin - grabOffset);
}

function element(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

function sampleBlock(caption, values) {
  return element('div', { class: 'sample-block' },
    element('div', { class: 'sample-caption' }, caption),
    element('ul', { class: 'sample-values', role: 'list' }, ...values.map(value =>
      element('li', { title: value }, value),
    )),
  );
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

const glyphs = new Map();
function glyph(icon) {
  // Icon markup comes only from bundled assets.
  if (!glyphs.has(icon)) {
    const template = document.createElement('template');
    template.innerHTML = icon;
    const node = template.content.querySelector('svg');
    node.setAttribute('aria-hidden', 'true');
    node.setAttribute('focusable', 'false');
    glyphs.set(icon, node);
  }
  return glyphs.get(icon).cloneNode(true);
}

function iconButton(icon, label, action, { class: extra = '', ...attrs } = {}) {
  const control = button('', action, { class: ('icon-button ' + extra).trim(), ...attrs });
  labelIconButton(control, label);
  control.append(glyph(icon));
  return control;
}

function labelIconButton(control, label) {
  control.setAttribute('aria-label', label);
  control.title = label;
}

export function createDdlReviewViewer(root, {
  embedded = false, openFile = !embedded, editDDL = !embedded, title: headingTitle = `DDL Review v${version}`, onClose,
  subsystemSuggestions = false,
} = {}) {
  const storagePrefix = 'ddl-review:v1:' + (embedded ? 'embedded:' : 'standalone:');
  const settingsKey = storagePrefix + 'settings';
  const saved = readSaved(settingsKey);
  let locale = saved?.locale === 'ja' ? 'ja' : 'en';
  const t = (key, ...values) => translate(locale, key, ...values);
  const translations = [];
  function localized(node, key, field = 'textContent') {
    const update = () => {
      const label = t(key);
      if (field === 'icon') labelIconButton(node, label);
      else if (field === 'textContent') node.textContent = label;
      else node.setAttribute(field, label);
    };
    translations.push(update);
    update();
    return node;
  }

  const text = (tag, key, attrs) => localized(element(tag, attrs), key);
  const label = (node, key) => localized(node, key, 'aria-label');
  const action = (key, handler) => localized(button('', handler), key);
  const iconAction = (icon, key, handler, attrs) => localized(iconButton(icon, '', handler, attrs), key, 'icon');
  const prefix = `ddl-${++instance}`;
  const shell = element('section', { class: 'ddl-review', 'aria-label': headingTitle });
  const title = element('h1', {}, headingTitle);
  shell.classList.toggle('embedded', embedded);
  const sourceName = element('span', { class: 'source-name' });
  const heading = element('header', { class: 'page-header' },
    element('div', { class: 'heading-text' }, title, sourceName),
  );
  const status = element('p', { class: 'status', role: 'status', hidden: '' });
  const sidebar = label(element('aside', { class: 'sidebar', id: prefix + '-sidebar' }), 'tableList');
  const narrow = window.matchMedia('(max-width: 670px)');
  const drawerTitle = prefix + '-drawer-title';
  const drawer = element('dialog', { class: 'mobile-drawer', id: prefix + '-drawer', 'aria-labelledby': drawerTitle });
  let desktopMenuOpen = saved?.desktopMenuOpen !== false;
  const menuButton = iconButton(icons.menu, '', () => {
    if (narrow.matches) {
      if (drawer.open) drawer.close();
      else drawer.showModal();
    } else {
      desktopMenuOpen = !desktopMenuOpen;
      placeSidebar();
      saveSettings();
    }
    updateMenuButton();
  }, { class: 'menu-toggle' });
  drawer.append(element('header', { class: 'drawer-heading' },
    text('h2', 'tableList', { id: drawerTitle }),
    iconAction(icons.close, 'closeMenu', () => drawer.close()),
  ));
  drawer.addEventListener('click', event => { if (event.target === drawer) drawer.close(); });
  drawer.addEventListener('close', updateMenuButton);
  heading.prepend(menuButton);
  const list = element('div', { class: 'table-list' });
  const count = element('span', { class: 'muted' });
  const search = label(element('input', { type: 'search' }), 'filterTables');
  localized(search, 'filterNames', 'placeholder');
  const schema = element('select', { id: prefix + '-schema' });
  const allSchemas = text('option', 'allSchemas', { value: '' });
  const schemaFilter = element('div', { class: 'group-filter' },
    text('label', 'schema', { for: schema.id }), schema,
  );
  const group = element('select', { id: prefix + '-group' });
  const groupFilter = element('div', { class: 'group-filter' },
    text('label', 'subsystem', { for: group.id }), group,
  );
  const viewport = element('div', { class: 'viewport' });
  const canvas = label(element('div', { class: 'graph-canvas', tabindex: '0', role: 'region' }), 'canvas');
  const stage = element('div', { class: 'graph-stage' });
  const popup = element('div', { class: 'popup-layer' });
  const main = label(element('section', { class: 'graph' }), 'graph');
  const all = action('all', () => setScope('all'));
  const groups = action('subsystem', () => setScope('group'));
  const worldState = element('span', { class: 'world-state', 'aria-hidden': 'true' });
  const proposalSwitch = label(button('', toggleProposals, {
    class: 'proposal-switch', role: 'switch', 'aria-checked': 'false',
  }), 'previewSuggestions');
  proposalSwitch.append(text('span', 'previewSuggestions', { class: 'switch-name' }),
    element('span', { class: 'switch-track', 'aria-hidden': 'true' }), worldState);
  const comparisonSummary = element('span', { class: 'comparison-summary', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const comparisonBar = element('div', { class: 'comparison-bar' }, proposalSwitch, comparisonSummary);
  const emptyMembership = element('p', { class: 'empty-membership muted', hidden: '' });
  const proposalLegend = element('div', { class: 'proposal-legend', hidden: '' },
    text('span', 'proposalInternal', { 'data-kind': 'internal' }),
    text('span', 'proposalCrossing', { 'data-kind': 'crossing' }),
  );
  const local = action('localName', () => setLanguage('local'));
  const physical = action('physicalName', () => setLanguage('physical'));
  const external = element('input', { type: 'checkbox', checked: '' });
  external.checked = saved?.external !== false;
  const externalSetting = element('label', { class: 'external-setting' }, external, text('span', 'outside'));
  const localeSelect = element('select', { id: prefix + '-locale' },
    element('option', { value: 'ja', lang: 'ja' }, '日本語'),
    element('option', { value: 'en', lang: 'en' }, 'English'),
  );
  localeSelect.value = locale;
  const settings = element('details', { class: 'viewer-settings' },
    element('summary', {}, glyph(icons.settings), text('span', 'settings'), glyph(icons.chevronDown)),
    element('div', { class: 'settings-body' },
      element('div', { class: 'locale-setting' },
        text('label', 'uiLanguage', { class: 'filter-label', for: localeSelect.id }), localeSelect,
      ),
      text('span', 'displayedNames', { class: 'filter-label' }),
      label(element('div', { class: 'seg' }, local, physical), 'displayedNames'),
      externalSetting,
    ),
  );
  const zoomValue = label(element('span', { class: 'muted' }), 'zoom');
  const reset = iconAction(icons.rotateCcw, 'resetLayout', resetLayout, { disabled: '' });
  const zoomBar = element('div', { class: 'zoom-bar' },
    iconAction(icons.minus, 'zoomOut', () => zoomBy(1 / 1.2)),
    zoomValue,
    iconAction(icons.plus, 'zoomIn', () => zoomBy(1.2)),
    iconAction(icons.maximize, 'fit', () => fit()),
    reset,
  );
  const legend = text('div', 'legend', { class: 'legend' });
  const dialog = element('dialog', { class: 'source-dialog', 'aria-labelledby': prefix + '-dialog-title' });
  const dialogTitle = element('h2', { id: prefix + '-dialog-title' });
  const dialogBody = element('div', { class: 'dialog-body' });
  dialog.append(element('header', {}, dialogTitle, iconAction(icons.close, 'close', () => dialog.close())), dialogBody);

  let model = null;
  let selected = null;
  let selectedEdge = null;
  let scope = 'all';
  let suggestions = null;
  let proposed = false;
  let selectedGroup = 'pending';
  let comparedSubgroup = null;
  let choices = [];
  let comparisonPins = null;
  const worldPositions = new Map();
  let language = saved?.language === 'physical' ? 'physical' : 'local';
  let zoom = 1;
  let pan = { x: 0, y: 0 };
  let layout;
  let cards = new Map();
  let visibleEdges = [];
  let currentInput = { sql: '' };
  let generation = 0;
  let destroyed = false;
  const folded = new Set();
  const expandedSummaries = new Set();
  const placements = new Map();
  let placementKey;
  let snapshotKey;
  let tableIds = [];
  const cardNodes = new Map();
  const rowNodes = new Map();
  const edgeNodes = new Map();
  let openedFromList = false;

  const diagnosticsButton = iconButton(icons.triangleAlert, t('issueCount', 0), showDiagnostics, { hidden: '' });
  const headerActions = element('div', { class: 'header-actions' }, diagnosticsButton);
  if (editDDL) headerActions.append(iconAction(icons.fileCode, 'showDdl', showEditor));
  if (onClose) headerActions.append(iconAction(icons.close, 'goBack', onClose));
  if (openFile) {
    const file = element('input', { type: 'file', accept: '.sql,.ddl,text/plain,application/sql', hidden: '' });
    const choose = iconAction(icons.folderOpen, 'openFile', () => file.click(), { class: 'primary' });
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
    headerActions.prepend(choose, file);
  }
  if (!embedded) {
    const repo = localized(element('a', {
      class: 'icon-button repository-link', href: 'https://github.com/mk3008/ddl-review-sdk',
      target: '_blank', rel: 'noopener noreferrer',
    }, glyph(icons.github)), 'github', 'icon');
    headerActions.append(repo);
  }
  heading.append(headerActions);
  sidebar.append(
    schemaFilter,
    text('span', 'scope', { class: 'filter-label' }),
    label(element('div', { class: 'seg' }, groups, all), 'scope'),
    groupFilter,
    element('div', { class: 'list-heading' }, text('h2', 'tables'), count),
    search,
    list,
    settings,
  );
  canvas.append(stage);
  viewport.append(canvas, emptyMembership, popup, zoomBar, legend, proposalLegend);
  main.append(comparisonBar, viewport);
  const workspace = element('div', { class: 'workspace' }, sidebar, main);
  shell.append(heading, status, workspace, dialog, drawer);
  root.replaceChildren(shell);

  function updateMenuButton() {
    const open = narrow.matches ? drawer.open : desktopMenuOpen;
    menuButton.setAttribute('aria-controls', narrow.matches ? drawer.id : sidebar.id);
    menuButton.setAttribute('aria-expanded', String(open));
    labelIconButton(menuButton, t(open ? 'closeMenu' : 'openMenu'));
  }

  function placeSidebar() {
    const mobile = narrow.matches;
    if (mobile) {
      drawer.append(sidebar);
    } else {
      if (drawer.open) drawer.close();
      workspace.prepend(sidebar);
    }
    sidebar.hidden = !mobile && !desktopMenuOpen;
    workspace.classList.toggle('sidebar-collapsed', sidebar.hidden);
    updateMenuButton();
  }
  placeSidebar();
  narrow.addEventListener('change', placeSidebar);

  let currentError = null;
  function errorMessage(error) {
    return error instanceof SchemaError ? error.text(locale) : error.message;
  }

  function reportError(error) {
    currentError = error;
    const message = errorMessage(error);
    status.textContent = model ? message + ' ' + t('previousDiagram') : message;
    status.hidden = false;
  }

  function saveSettings() {
    writeSaved(settingsKey, { locale, language, external: external.checked, desktopMenuOpen });
  }

  function savePlacements() {
    reset.disabled = !placements.size;
    const coordinates = tableIds.flatMap((id, index) => {
      const point = placements.get(id);
      return point ? [[index, point.x, point.y]] : [];
    });
    writeSaved(placementKey, coordinates.length ? coordinates : null);
  }

  function restorePlacements({ migrate = false } = {}) {
    clearDrag();
    // Keep the original keys for declared subsystems and use a separate namespace for inferred families.
    const placementGroup = scope !== 'group' || selectedGroup === 'pending' ? ''
      : selectedGroup.startsWith('declared:') ? selectedGroup.slice(9) : [selectedGroup];
    const scopeKey = diagramKey(JSON.stringify([schema.value, scope, placementGroup]), 'scope');
    const key = snapshotKey + ':' + scopeKey;
    if (key === placementKey) return;
    placementKey = key;
    placements.clear();
    const saved = readSaved(key);
    const previous = migrate && saved === null ? readSaved(snapshotKey) : null;
    const coordinates = saved ?? previous;
    if (Array.isArray(coordinates)) {
      for (const entry of coordinates) {
        if (!Array.isArray(entry)) continue;
        const [index, x, y] = entry;
        const id = tableIds[index];
        if (Number.isInteger(index) && id && Number.isFinite(x) && Number.isFinite(y)) placements.set(id, { x, y });
      }
    }
    if (previous !== null) {
      savePlacements();
      writeSaved(snapshotKey, null);
    }
    reset.disabled = !placements.size;
  }

  function resetLayout() {
    clearDrag();
    placements.clear();
    comparisonPins = null;
    worldPositions.clear();
    savePlacements();
    render({ fitToView: true });
    canvas.focus({ preventScroll: true });
  }

  function setDDL({ sql, sourceName: name = '', dialect }, notifyError = reportError) {
    if (destroyed) throw new Error('This viewer has been destroyed.');
    generation++;
    let next;
    try {
      next = parseSchema(sql.replace(/^\uFEFF/, ''), { dialect });
    } catch (error) {
      notifyError(error);
      throw error;
    }
    clearDrag();
    model = next;
    proposed = Boolean(subsystemSuggestions);
    comparedSubgroup = null;
    suggestions = proposed ? inferSubsystems(model) : null;
    comparisonPins = null;
    worldPositions.clear();
    currentInput = { sql, sourceName: name, dialect };
    sourceName.textContent = name;
    sourceName.title = name;
    const schemas = [...new Set([...model.tables.values()].map(table => table.schema))].sort();
    schema.replaceChildren(allSchemas, ...schemas.map(name => element('option', { value: name }, name)));
    schema.value = '';
    const firstDeclared = [...model.tables.values()].find(table => table.meta.subsystem);
    selectedGroup = firstDeclared ? currentGroupKey(firstDeclared) : null;
    refreshSubsystems();
    scope = firstDeclared || (proposed && choices.some(choice => choice.key !== 'pending')) ? 'group' : 'all';
    search.value = '';
    selected = null;
    selectedEdge = null;
    folded.clear();
    expandedSummaries.clear();
    tableIds = [...model.tables.keys()];
    snapshotKey = storagePrefix + 'layout:' + diagramKey(sql, dialect);
    restorePlacements({ migrate: true });
    status.hidden = true;
    currentError = null;
    diagnosticsButton.hidden = !model.diagnostics.length;
    labelIconButton(diagnosticsButton, t('issueCount', model.diagnostics.length));
    render({ fitToView: true });
  }

  function display(item) {
    return (language === 'local' && item.meta.localName) || item.name;
  }

  function setLanguage(value) {
    language = value;
    saveSettings();
    refreshSubsystems();
    renderList();
    updateComparison();
    refreshGraph();
    renderPopup();
  }

  function setScope(value) {
    comparedSubgroup = null;
    comparisonPins = null;
    worldPositions.clear();
    scope = value;
    restorePlacements();
    selected = null;
    selectedEdge = null;
    render({ fitToView: true });
  }

  function groupKey(table) {
    return proposed ? suggestions.tables.get(table.id).group : currentGroupKey(table);
  }

  function groupName(key) {
    if (key === 'pending') return t(proposed ? 'pending' : 'unassigned');
    if (key.startsWith('declared:')) return key.slice(9);
    return proposalGroupName(suggestions.groups.get(key), model, display, t);
  }

  function toggleProposals() {
    if (!model) return;
    clearDrag();
    if (scope === 'group') {
      const leaving = new Map();
      for (const [id, point] of layout?.nodes ?? []) {
        leaving.set(id, { ...point, height: cards.get(id).metrics.height, loop: layout.loopSpace.get(id) ?? 0 });
      }
      worldPositions.set(proposed, leaving);
      comparisonPins = new Map([...leaving, ...(worldPositions.get(!proposed) ?? [])]);
    }
    const previousGroup = selectedGroup;
    if (proposed) {
      const parent = suggestions.groups.get(selectedGroup)?.parentKey;
      if (parent) {
        if (scope === 'group') comparedSubgroup = selectedGroup;
        selectedGroup = parent;
      }
    } else {
      suggestions ??= inferSubsystems(model);
      if (comparedSubgroup) selectedGroup = comparedSubgroup;
      comparedSubgroup = null;
    }
    proposed = !proposed;
    selected = null;
    selectedEdge = null;
    refreshSubsystems();
    if (scope === 'group' && selectedGroup !== previousGroup) restorePlacements();
    if (scope === 'all') {
      renderList();
      updateComparison();
      refreshGraph();
      renderPopup();
    } else {
      render();
    }
  }

  function updateComparison() {
    comparisonBar.hidden = !model;
    proposalSwitch.setAttribute('aria-checked', String(proposed));
    worldState.textContent = t(proposed ? 'proposedWorld' : 'currentWorld');
    const boundaries = showsBoundaries();
    legend.hidden = !model;
    proposalLegend.hidden = !model || !boundaries;
    if (!model) return;
    const subgroups = proposed ? choices.filter(({ key }) => {
      const parent = suggestions.groups.get(key)?.parentKey;
      return parent && (scope === 'all' || parent === selectedGroup);
    }).length : 0;
    let summary;
    if (scope === 'group') {
      const choice = choices.find(item => item.key === selectedGroup);
      const name = groupName(selectedGroup);
      if (!proposed) summary = t('currentMembershipCount', name, choice.before);
      else if (suggestions.groups.get(selectedGroup)?.parentKey || (subgroups && choice.before === choice.after)) {
        summary = t('currentMembershipCount', name, choice.after);
      } else summary = t('membershipCounts', name, choice.before, choice.after);
    } else {
      const tables = tablesInSchema();
      const unassigned = tables.filter(table => !table.meta.subsystem);
      if (proposed) {
        const newlyAssigned = unassigned.filter(table => suggestions.tables.get(table.id).status === 'suggested').length;
        summary = subgroups && !newlyAssigned ? t('tableCount', tables.length)
          : t('allMembershipsProposed', tables.length, newlyAssigned);
      } else summary = t('allMembershipsCurrent', tables.length, unassigned.length);
    }
    if (subgroups) summary += ' · ' + t('splitCount', subgroups);
    comparisonSummary.textContent = summary;
    comparisonSummary.title = summary;
  }

  function showsBoundaries() {
    return proposed || choices.some(choice => choice.key !== 'pending' && choice.before > 0);
  }

  function edgeMembership(edge) {
    const parent = groupKey(model.tables.get(edge.to));
    const child = groupKey(model.tables.get(edge.from));
    if (parent !== child) return 'crossing';
    return parent === 'pending' ? 'context' : 'internal';
  }

  function matchesSchema(table) {
    return !schema.value || table.schema === schema.value;
  }

  function tablesInSchema() {
    return model ? [...model.tables.values()].filter(matchesSchema) : [];
  }

  function refreshSubsystems() {
    choices = membershipChoices(tablesInSchema(), suggestions, proposed, selectedGroup);
    if (!choices.some(choice => choice.key === selectedGroup)) selectedGroup = choices[0]?.key;
    group.replaceChildren(...choices.map(({ key }) => {
      // Existing declared names remain valid select values. Reserve a prefix for provisional groups.
      const name = groupName(key);
      const value = key === 'pending' ? '' : key.startsWith('declared:') ? name.replace(/^~/, '~~') : '~' + key;
      const option = element('option', { value, 'data-key': key }, name);
      option.selected = key === selectedGroup;
      return option;
    }));
  }

  function baseTables() {
    const tables = tablesInSchema();
    if (scope === 'all') return tables;
    return tables.filter(table => {
      const key = groupKey(table);
      return key === selectedGroup || (proposed && suggestions.groups.get(key)?.parentKey === selectedGroup);
    });
  }

  function renderList() {
    const term = fold(search.value.trim());
    const visible = baseTables().filter(table =>
      [table.displayName, table.meta.localName ?? ''].some(name => fold(name).includes(term)),
    );
    count.textContent = t('resultCount', visible.length);
    list.replaceChildren(...visible.map(table => button(display(table), () => {
      if (drawer.open) drawer.close();
      select({ id: table.id }, true);
    }, {
      class: 'table-entry', title: table.displayName, 'data-table': table.id,
      'aria-current': String(table.id === selected?.id),
    })));
    if (!visible.length && model) list.append(element('p', { class: 'muted' }, t('noMatches')));
  }

  function render({ fitToView = false } = {}) {
    clearDrag();
    if (!currentError) {
      status.hidden = !model?.diagnostics.some(item => item.key === 'alterTable');
      if (!status.hidden) status.textContent = t('partialSchema');
    }
    groups.setAttribute('aria-pressed', scope === 'group');
    all.setAttribute('aria-pressed', scope === 'all');
    groups.disabled = !model;
    all.disabled = !model;
    schemaFilter.hidden = schema.options.length <= 2;
    groupFilter.hidden = scope !== 'group';
    externalSetting.hidden = scope !== 'group';
    search.disabled = !model;
    zoomBar.hidden = !model;
    updateComparison();
    renderList();
    if (!model) {
      stage.replaceChildren(element('p', { class: 'empty' }, t(openFile ? 'noFile' : 'noDdl')));
      return;
    }

    const base = new Set(baseTables().map(table => table.id));
    const outside = new Map();
    if (scope === 'group' && external.checked) {
      for (const edge of model.edges) {
        if (base.has(edge.from) === base.has(edge.to)) continue;
        const outgoing = base.has(edge.from);
        const id = outgoing ? edge.to : edge.from;
        if (!matchesSchema(model.tables.get(id))) continue;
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
      const summary = boundary ? '' : table.meta.comment?.trim() ?? '';
      cards.set(id, { table, columns, external: Boolean(boundary), summary, summaryHeight: 0 });
    }
    measureSummaries();
    for (const card of cards.values()) card.metrics = cardMetrics(card);
    if (selected && !cards.has(selected.id)) selected = null;
    visibleEdges = model.edges.filter(edge =>
      cards.has(edge.from) && cards.has(edge.to) && (base.has(edge.from) || base.has(edge.to)),
    );
    if (!visibleEdges.some(edge => edge.id === selectedEdge)) selectedEdge = null;
    if (!cards.size) {
      layout = null;
      refreshGraph();
      renderPopup();
      return;
    }
    layout = arrange(cards, visibleEdges);
    for (const [id, position] of placements) {
      if (layout.nodes.has(id)) layout.nodes.set(id, { ...position });
    }
    if (comparisonPins) {
      const growing = new Set();
      for (const [id, point] of comparisonPins) {
        if (cards.get(id)?.metrics.height > point.height || (layout.loopSpace.get(id) ?? 0) > point.loop) growing.add(id);
      }
      expandProposalLayout(layout, cards, comparisonPins, growing);
    }
    if (fitToView) calculateFit(0.75);
    refreshGraph();
    applyView();
    renderPopup();
  }

  function summaryContents(text, clampText) {
    return [
      element('span', { class: 'summary-caption' }, t('summary')),
      element('span', { class: clampText ? 'summary-text summary-clamped' : 'summary-text' }, text),
    ];
  }

  function measureSummaries() {
    // Measure with the card's real width and font so relationship anchors follow the rendered rows.
    const probe = element('div', { class: 'summary-measure', 'aria-hidden': 'true' });
    const summaries = [];
    for (const card of cards.values()) {
      if (!card.summary) continue;
      const contents = summaryContents(card.summary, true);
      const section = element('div', { class: 'table-summary' }, ...contents);
      const text = contents[1];
      probe.append(element('div', { class: 'table-card' }, section));
      summaries.push({ card, section, text });
    }
    if (!summaries.length) return;
    stage.append(probe);
    for (const { card, text } of summaries) {
      card.summaryClipped = text.scrollHeight > text.clientHeight;
    }
    for (const { card, text } of summaries) {
      if (expandedSummaries.has(card.table.id)) text.classList.remove('summary-clamped');
    }
    for (const { card, section } of summaries) card.summaryHeight = section.offsetHeight;
    probe.remove();
  }

  function positionEdge(edge, group) {
    const route = connectionPath(edge, layout, cards);
    const [line, hit, ...labels] = group.children;
    line.setAttribute('d', route.d);
    hit.setAttribute('d', route.d);
    for (const [i, label] of labels.entries()) {
      const [x, y] = route.labels[i];
      label.setAttribute('x', x);
      label.setAttribute('y', y);
    }
  }

  function drawEdges() {
    const canvas = svg('svg', { class: 'edges', width: layout.width, height: layout.height });
    const defs = svg('defs');
    for (const [suffix, color] of [['normal', '#7187aa'], ['active', 'var(--blue-emphasis)']]) {
      const marker = svg('marker', {
        id: `${prefix}-${suffix}`, viewBox: '0 0 8 8', refX: 8, refY: 4,
        markerWidth: 7, markerHeight: 7, orient: 'auto',
      });
      marker.append(svg('path', { d: 'M 0 0 L 8 4 L 0 8 Z', fill: color }));
      defs.append(marker);
    }
    canvas.append(defs);
    edgeNodes.clear();
    const boundaries = showsBoundaries();
    for (const edge of edgesInPaintOrder()) {
      const active = isActive(edge);
      const dashed = cards.get(edge.from).external || cards.get(edge.to).external;
      const pairs = edge.toColumns.map((name, i) => `${name} → ${edge.fromColumns[i]}`);
      const from = display(cards.get(edge.to).table);
      const to = display(cards.get(edge.from).table);
      const edgeGroup = svg('g', {
        class: edgeClass(active),
        ...(boundaries ? { 'data-proposal-edge': edgeMembership(edge) } : {}),
        'data-edge': edge.id, role: 'button', tabindex: '0',
        'aria-label': `${from} → ${to} · ${pairs.join(', ')}`,
        'aria-pressed': String(edge.id === selectedEdge),
      });
      edgeGroup.addEventListener('click', () => selectEdge(edge.id));
      edgeGroup.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        selectEdge(edge.id);
      });
      edgeGroup.append(
        svg('path', {
          class: dashed ? 'edge-line dashed' : 'edge-line',
          'marker-end': `url(#${prefix}-${active ? 'active' : 'normal'})`,
        }),
        svg('path', { class: 'edge-hit', 'aria-hidden': 'true' }),
        svg('text', { class: 'edge-label' }, edge.toMultiplicity),
        svg('text', { class: 'edge-label' }, edge.fromMultiplicity),
      );
      positionEdge(edge, edgeGroup);
      canvas.append(edgeGroup);
      edgeNodes.set(edge.id, edgeGroup);
    }
    return canvas;
  }

  function edgesInPaintOrder() {
    if (!selected && selectedEdge === null) return visibleEdges;
    const inactive = [];
    const active = [];
    for (const edge of visibleEdges) (isActive(edge) ? active : inactive).push(edge);
    return inactive.concat(active);
  }

  function edgeClass(active) {
    return active ? 'edge-active' : selectedEdge === null ? 'edge' : 'edge edge-muted';
  }

  function isActive(edge) {
    if (selectedEdge !== null) return edge.id === selectedEdge;
    if (!selected) return false;
    const { id, column } = selected;
    return (id === edge.from && (column === undefined || edge.fromColumns.includes(column))) ||
      (id === edge.to && (column === undefined || edge.toColumns.includes(column)));
  }

  function refreshGraph() {
    local.setAttribute('aria-pressed', language === 'local');
    physical.setAttribute('aria-pressed', language === 'physical');
    if (!model) return;
    cardNodes.clear();
    rowNodes.clear();
    emptyMembership.hidden = cards.size !== 0;
    if (!cards.size) {
      edgeNodes.clear();
      stage.replaceChildren();
      emptyMembership.textContent = t('emptyMembership', groupName(selectedGroup));
      return;
    }
    stage.replaceChildren(drawEdges());
    let index = 0;
    for (const [id, card] of cards) {
      const { table, columns } = card;
      const active = id === selected?.id;
      const node = element('article', { class: `table-card${card.external ? ' boundary' : ''}${active ? ' active' : ''}`, 'data-table': id });
      const position = layout.nodes.get(id);
      // Offscreen cards reserve their measured content height, including when folded.
      node.style.containIntrinsicHeight = (card.metrics.height - 2) + 'px';
      node.style.left = position.x + 'px';
      node.style.top = position.y + 'px';
      const name = display(table);
      const tableButton = button(name, () => select({ id }), { class: 'table-title', title: table.displayName });
      const expanded = !folded.has(id);
      const rowId = `${prefix}-rows-${index++}`;
      const toggle = iconButton(icons.chevronDown, t(expanded ? 'collapse' : 'expand', name), () => {
        if (expanded) folded.add(id);
        else folded.delete(id);
        if (expanded && selected?.id === id && selected.column !== undefined) selected = null;
        render();
        cardNodes.get(id)?.querySelector('.column-toggle')?.focus({ preventScroll: true });
      }, {
        class: 'column-toggle', 'aria-expanded': String(expanded), 'aria-controls': rowId,
      });
      const key = groupKey(table);
      const membership = groupName(key);
      const split = proposed && suggestions.groups.get(key)?.kind === 'split';
      const added = proposed && !split && suggestions.tables.get(id).status === 'suggested';
      const tag = element('span', { class: 'tag membership-tag', id: rowId + '-tag', title: membership });
      if (split) {
        tag.classList.add('membership-split');
        tag.append(element('span', { 'aria-hidden': 'true' }, proposalGroupName(suggestions.groups.get(key), model, display, t, { compact: true })),
          element('span', { class: 'proposal-sr' }, membership));
      } else tag.textContent = membership;
      if (added) tag.classList.add('proposal-tag', 'membership-added');
      if (added) tag.append(element('span', { class: 'proposal-sr' }, ' · ' + t('proposalSuggested')));
      tableButton.setAttribute('aria-describedby', tag.id);
      if (proposed) node.dataset.proposalTable = card.external ? 'adjacent' : 'member';
      node.append(element('header', {}, tableButton, tag, toggle));
      if (card.summary) {
        const expanded = expandedSummaries.has(id);
        const contents = summaryContents(card.summary, card.summaryClipped && !expanded);
        if (card.summaryClipped) {
          const toggleSummary = button('', () => {
            if (expanded) expandedSummaries.delete(id);
            else expandedSummaries.add(id);
            render();
            cardNodes.get(id)?.querySelector('.summary-toggle')?.focus({ preventScroll: true });
          }, {
            class: 'table-summary summary-toggle',
            'aria-expanded': String(expanded),
            'aria-label': t(expanded ? 'collapseSummary' : 'expandSummary', name),
          });
          toggleSummary.append(...contents);
          node.append(toggleSummary);
        } else {
          node.append(element('div', { class: 'table-summary' }, ...contents));
        }
      }
      const rows = element('div', { id: rowId });
      const renderedRows = new Map();
      for (const key of columns) {
        const column = table.columns.get(key);
        const mark = active && selected.column === key;
        const row = button('', () => select({ id, column: key }), {
          class: mark ? 'column highlighted' : 'column', title: column.name,
          'aria-pressed': String(mark),
        });
        row.append(element('span', { class: 'column-label' }, display(column)));
        if (column.primary || column.foreign) {
          const badges = element('span', { class: 'badges' });
          if (column.primary) badges.append(element('span', { class: 'tag pk' }, 'PK'));
          if (column.foreign) badges.append(element('span', { class: 'tag fk' }, 'FK'));
          row.append(badges);
        }
        rows.append(row);
        renderedRows.set(key, row);
      }
      node.append(rows);
      if (card.external) node.append(element('div', { class: 'boundary-info' }, t('outsideColumns')));
      stage.append(node);
      cardNodes.set(id, node);
      rowNodes.set(id, renderedRows);
    }
  }

  function markTable(selection, active) {
    if (!selection) return;
    cardNodes.get(selection.id)?.classList.toggle('active', active);
    listEntry(selection.id)?.setAttribute('aria-current', String(active));
    const row = rowNodes.get(selection.id)?.get(selection.column);
    if (row) {
      row.classList.toggle('highlighted', active);
      row.setAttribute('aria-pressed', String(active));
    }
  }

  function setSelection(table, edgeId) {
    markTable(selected, false);
    selected = table;
    selectedEdge = edgeId;
    markTable(selected, true);

    // Preserve the DDL order within each group, with highlighted paths painted last.
    const ordered = edgesInPaintOrder();
    let next = null;
    for (let i = ordered.length - 1; i >= 0; i--) {
      const edge = ordered[i];
      const group = edgeNodes.get(edge.id);
      const active = isActive(edge);
      const style = edgeClass(active);
      if (group.getAttribute('class') !== style) {
        group.setAttribute('class', style);
        group.firstElementChild.setAttribute('marker-end', `url(#${prefix}-${active ? 'active' : 'normal'})`);
      }
      const pressed = String(selectedEdge === edge.id);
      if (group.getAttribute('aria-pressed') !== pressed) group.setAttribute('aria-pressed', pressed);
      if (group.nextElementSibling !== next) group.parentNode.insertBefore(group, next);
      next = group;
    }
  }

  function selectionAnchor() {
    if (!selected) return null;
    return rowNodes.get(selected.id)?.get(selected.column) ?? cardNodes.get(selected.id)?.querySelector('.table-title');
  }

  function selectEdge(id) {
    setSelection(null, selectedEdge === id ? null : id);
    renderPopup();
    edgeNodes.get(id)?.focus({ preventScroll: true });
  }

  function select(value, reveal = false) {
    setSelection(value, null);
    openedFromList = reveal;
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
    const view = canvas.getBoundingClientRect();
    if (box.left < view.left || box.right > view.right || box.top < view.top || box.bottom > view.bottom) {
      pan = { x: 22 - card.offsetLeft * zoom, y: 22 - card.offsetTop * zoom };
      applyView();
    }
  }

  function listEntry(id) {
    return [...list.children].find(node => node.dataset.table === id);
  }

  function closePopup(returnFocus = false) {
    const { id, column } = selected;
    setSelection(null, null);
    renderPopup();
    if (returnFocus) {
      const control = openedFromList ? listEntry(id) :
        rowNodes.get(id)?.get(column) ?? cardNodes.get(id)?.querySelector('.table-title');
      control?.focus({ preventScroll: true });
    }
  }

  function renderPopup() {
    popup.replaceChildren();
    if (selectedEdge !== null) {
      const edge = visibleEdges.find(item => item.id === selectedEdge);
      if (edge) renderEdgePopup(edge);
      return;
    }
    const anchor = selectionAnchor();
    if (!anchor) return;
    const table = model.tables.get(selected.id);
    const column = table.columns.get(selected.column);
    const item = column ?? table;
    const card = element('section', { class: 'popover', 'aria-label': t('details') });
    const body = element('div', { class: 'popover-body' });
    const primary = display(item);
    const secondary = language === 'physical' ? item.meta.localName : column?.name ?? table.displayName;
    body.append(element('header', {},
      element('strong', {}, primary),
      iconButton(icons.close, t('closeDetails'), () => closePopup(true), { class: 'close' }),
    ));
    if (secondary && secondary !== primary) {
      body.append(element(language === 'physical' ? 'div' : 'code', { class: 'secondary-name' }, secondary));
    }
    if (proposed && !column) {
      const entry = suggestions.tables.get(table.id);
      body.append(proposalEvidence(entry, suggestions.groups.get(entry.group), model, display, t));
    }
    if (item.meta.comment) body.append(element('p', {}, item.meta.comment));
    const examples = sampleValues(item.meta);
    if (examples.length) body.append(sampleBlock(t('sample'), examples));
    if (column) body.append(element('dl', {},
      element('dt', {}, t('dataType')),
      element('dd', {}, `${column.type || '—'} · ${column.nullable ? t('nullable') : 'NOT NULL'}`),
    ));
    mountPopup(card, body);
  }

  function renderEdgePopup(edge) {
    const reference = model.tables.get(edge.to);
    const dependent = model.tables.get(edge.from);
    const title = t(edge.fromColumns.length > 1 ? 'compositeForeignKey' : 'foreignKey');
    const card = element('section', { class: 'popover relation-popover', 'aria-label': title });
    const body = element('div', { class: 'popover-body' },
      element('header', {}, element('strong', {}, title),
        iconButton(icons.close, t('closeDetails'), () => selectEdge(edge.id), { class: 'close' })),
    );
    const heading = element('tr', {},
      element('th', { scope: 'col', title: reference.displayName }, display(reference)),
      element('th', { scope: 'col', title: dependent.displayName }, display(dependent)),
    );
    const kind = edgeNodes.get(edge.id).dataset.proposalEdge;
    if (kind) {
      body.append(element('p', {}, t(kind === 'internal' ? 'proposalInternal' : kind === 'crossing' ? 'proposalCrossing' : 'proposalContext')));
    }
    const rows = edge.toColumns.map((name, i) => {
      const target = edge.fromColumns[i];
      return element('tr', {},
        element('td', { title: name }, display(reference.columns.get(name))),
        element('td', { title: target }, display(dependent.columns.get(target))),
      );
    });
    body.append(element('table', { 'aria-label': t('columnMapping') }, element('thead', {}, heading), element('tbody', {}, ...rows)));
    mountPopup(card, body);
  }

  function mountPopup(card, body) {
    const tail = svg('svg', { class: 'popover-tail', viewBox: '0 0 10 16', 'aria-hidden': 'true', focusable: 'false' });
    tail.append(svg('path', { d: 'M 10 0 L 1 8 L 10 16' }));
    card.append(body, tail);
    popup.append(card);
    positionPopup();
  }

  function positionPopup() {
    const position = popup.firstElementChild;
    if (!position) return;
    const edgeLine = selectedEdge === null ? null : edgeNodes.get(selectedEdge)?.querySelector('.edge-line');
    const matrix = edgeLine?.getScreenCTM();
    const point = matrix && edgeLine.getPointAtLength(edgeLine.getTotalLength() / 2).matrixTransform(matrix);
    const row = point ? new DOMRect(point.x, point.y, 0, 0) : selectionAnchor()?.getBoundingClientRect();
    if (!row) return;
    const frame = viewport.getBoundingClientRect();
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
    const selectedCard = selected && cardNodes.get(selected.id).getBoundingClientRect();
    const bottom = (selectedCard?.bottom ?? row.bottom) - frame.top + 12;
    const beside = Math.max(8, Math.min(maxX, (selectedCard?.left ?? row.left - width / 2) - frame.left));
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

  function showEditor() {
    dialogTitle.textContent = t('editDdl');
    const input = element('textarea', { 'aria-label': 'DDL', spellcheck: 'false', wrap: 'off' });
    input.value = currentInput.sql;
    const error = element('p', { class: 'ddl-editor-error', role: 'alert', hidden: '' });
    const submit = element('button', { type: 'submit' }, t('applyDdl'));
    const form = element('form', { class: 'ddl-editor' }, input, error, element('footer', {}, submit));
    form.addEventListener('submit', event => {
      event.preventDefault();
      input.removeAttribute('aria-invalid');
      error.hidden = true;
      try {
        setDDL({ ...currentInput, sql: input.value }, problem => {
          error.textContent = errorMessage(problem);
          error.hidden = false;
          input.setAttribute('aria-invalid', 'true');
        });
        dialog.close();
      } catch (problem) {
        if (error.hidden) throw problem;
        input.focus();
      }
    });
    dialogBody.replaceChildren(form);
    dialog.showModal();
    input.focus();
  }

  function showSource(source) {
    dialogTitle.textContent = `${sourceName.textContent || 'DDL'} · ${t('lineLabel', source.line)}`;
    dialogBody.replaceChildren(element('pre', {}, source.text));
    if (!dialog.open) dialog.showModal();
  }

  function showDiagnostics() {
    dialogTitle.textContent = t('issues');
    dialogBody.replaceChildren(...model.diagnostics.map(({ key, values, source }) =>
      element('p', {}, t(key, ...values), ' ', button(t('lineLabel', source.line), () => showSource(source))),
    ));
    if (!dialog.open) dialog.showModal();
  }

  function applyView() {
    stage.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;
    viewport.style.backgroundPosition = `${pan.x}px ${pan.y}px`;
    zoomValue.textContent = Math.round(zoom * 100) + '%';
    positionPopup();
  }

  function zoomBy(factor) {
    const x = canvas.clientWidth / 2;
    const y = canvas.clientHeight / 2;
    zoomAt(zoom * factor, { x, y }, { x: (x - pan.x) / zoom, y: (y - pan.y) / zoom });
  }

  function zoomAt(scale, target, anchor) {
    zoom = clamp(scale, 0.15, 1.8);
    pan = { x: target.x - anchor.x * zoom, y: target.y - anchor.y * zoom };
    applyView();
  }

  function calculateFit(minimum) {
    if (!layout?.nodes.size) return;
    const nodes = [...layout.nodes.entries()];
    const left = Math.min(...nodes.map(([, node]) => node.x)) - 52;
    const top = Math.min(...nodes.map(([id, node]) => node.y - selfLoopHeadroom(layout.loopSpace, id))) - 38;
    const right = Math.max(...nodes.map(([id, node]) =>
      node.x + cardWidth + Math.max(52, (layout.loopSpace.get(id) ?? 0) + 8),
    ));
    const bottom = Math.max(...nodes.map(([id, node]) => node.y + cards.get(id).metrics.height)) + 38;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    zoom = Math.max(minimum, Math.min(1, (width - 14) / (right - left), (height - 55) / (bottom - top)));
    pan = { x: -left * zoom, y: -top * zoom };
    // At the minimum readable zoom the top-left corner of a large graph can be empty.
    const hasVisibleTitle = nodes.some(([, node]) =>
      (node.x - left) * zoom < width && (node.y - top) * zoom < height - 44);
    if (!hasVisibleTitle) {
      const first = nodes.reduce((best, entry) => {
        const a = best[1], b = entry[1];
        return b.x < a.x || (b.x === a.x && b.y < a.y) ? entry : best;
      });
      const [id, node] = first;
      pan.y = (38 + selfLoopHeadroom(layout.loopSpace, id) - node.y) * zoom;
    }
  }

  function fit() {
    calculateFit(0.15);
    applyView();
  }

  let drag = null;
  let draggedPointer = null;
  let edgeFrame = 0;
  const touches = new Map();
  let pinch = null;

  function pinchGeometry(first, second) {
    const frame = canvas.getBoundingClientRect();
    return {
      center: { x: (first.x + second.x) / 2 - frame.left, y: (first.y + second.y) / 2 - frame.top },
      distance: Math.hypot(first.x - second.x, first.y - second.y),
    };
  }

  function startPinch() {
    clearDrag();
    const ids = [...touches.keys()];
    const { center, distance } = pinchGeometry(...touches.values());
    pinch = {
      ids, distance: Math.max(1, distance), scale: zoom,
      anchor: { x: (center.x - pan.x) / zoom, y: (center.y - pan.y) / zoom },
    };
    for (const id of ids) canvas.setPointerCapture(id);
  }

  canvas.addEventListener('pointerdown', event => {
    if (!model || event.button !== 0) return;
    if (event.pointerType === 'touch') {
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touches.size === 2) startPinch();
      if (touches.size > 1) return;
    }
    if (!event.isPrimary) return;
    draggedPointer = null;
    if (event.target.closest('.column-toggle')) return;
    const card = event.target.closest('.table-card');
    const id = card?.dataset.table;
    const origin = id ? layout.nodes.get(id) : pan;
    const frame = canvas.getBoundingClientRect();
    drag = {
      pointerId: event.pointerId, id, origin: { ...origin }, originPan: { ...pan },
      startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY,
      grabX: event.clientX - frame.left - (pan.x + origin.x * zoom),
      grabY: event.clientY - frame.top - (pan.y + origin.y * zoom),
      moved: false, lastFrame: null,
    };
  });

  canvas.addEventListener('pointermove', event => {
    if (touches.has(event.pointerId)) {
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinch) {
        const { center, distance } = pinchGeometry(...pinch.ids.map(id => touches.get(id)));
        zoomAt(pinch.scale * distance / pinch.distance, center, pinch.anchor);
        return;
      }
    }
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    const dx = drag.x - drag.startX;
    const dy = drag.y - drag.startY;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      if (drag.id) drag.edges = visibleEdges.filter(edge => edge.from === drag.id || edge.to === drag.id);
      canvas.setPointerCapture(event.pointerId);
      canvas.classList.add('dragging');
    }
    if (!drag.id) {
      pan = { x: drag.origin.x + dx, y: drag.origin.y + dy };
      applyView();
      return;
    }
    moveDraggedCard(canvas.getBoundingClientRect());
    if (!edgeFrame) edgeFrame = requestAnimationFrame(panAtEdge);
  });

  function moveDraggedCard(frame) {
    const { id, origin, originPan, x, y, startX, startY, grabX, grabY } = drag;
    const screenX = keepWithinCanvas(origin.x * zoom + originPan.x + x - startX,
      cardWidth * zoom, frame.width, grabX);
    const screenY = keepWithinCanvas(origin.y * zoom + originPan.y + y - startY,
      cards.get(id).metrics.height * zoom, frame.height, grabY);
    const position = { x: (screenX - pan.x) / zoom, y: (screenY - pan.y) / zoom };
    placements.set(id, position);
    // Moving a table is a layout edit shared by both views of this subsystem.
    for (const positions of [comparisonPins, ...worldPositions.values()]) {
      if (positions?.has(id)) Object.assign(positions.get(id), position);
    }
    layout.nodes.set(id, position);
    const node = cardNodes.get(id);
    node.style.left = position.x + 'px';
    node.style.top = position.y + 'px';
    for (const edge of drag.edges) positionEdge(edge, edgeNodes.get(edge.id));
    applyView();
  }

  function panAtEdge(now) {
    edgeFrame = 0;
    if (!drag?.id) return;
    const frame = canvas.getBoundingClientRect();
    const vx = edgeVelocity(drag.x, frame.left, frame.right);
    const vy = edgeVelocity(drag.y, frame.top, frame.bottom);
    if (!vx && !vy) {
      drag.lastFrame = null;
      return;
    }
    const elapsed = drag.lastFrame === null ? 16 : Math.min(32, now - drag.lastFrame);
    drag.lastFrame = now;
    pan = { x: pan.x + vx * elapsed, y: pan.y + vy * elapsed };
    moveDraggedCard(frame);
    edgeFrame = requestAnimationFrame(panAtEdge);
  }

  function clearDrag() {
    if (!drag) return;
    const { pointerId, moved, id } = drag;
    drag = null;
    if (moved) {
      draggedPointer = pointerId;
      if (id) savePlacements();
    }
    cancelAnimationFrame(edgeFrame);
    edgeFrame = 0;
    canvas.classList.remove('dragging');
    if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
  }

  function finishPointer(event) {
    if (event.type === 'lostpointercapture' && event.target !== canvas) return;
    if (touches.delete(event.pointerId) && pinch?.ids.includes(event.pointerId)) {
      pinch = null;
      draggedPointer = event.pointerId;
    }
    if (drag?.pointerId === event.pointerId) clearDrag();
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(name, finishPointer);
  }
  canvas.addEventListener('pointerleave', event => {
    if (event.pointerType !== 'touch' && !drag?.moved) finishPointer(event);
  });
  canvas.addEventListener('click', event => {
    if (draggedPointer === null || event.detail === 0) return;
    draggedPointer = null;
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true });
  canvas.addEventListener('click', event => {
    if (selectedEdge !== null && !event.target.closest('[data-edge], .table-card, .popover')) selectEdge(selectedEdge);
  });
  canvas.addEventListener('wheel', event => {
    if (!model || event.ctrlKey) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    pan = { x: pan.x - event.deltaX * unit, y: pan.y - event.deltaY * unit };
    applyView();
  }, { passive: false });
  canvas.addEventListener('keydown', event => {
    if (!model || event.target !== canvas) return;
    const step = 48;
    const movement = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[event.key];
    if (!movement) return;
    event.preventDefault();
    pan = { x: pan.x + movement[0], y: pan.y + movement[1] };
    applyView();
  });
  const resized = new ResizeObserver(positionPopup);
  resized.observe(viewport);
  sidebar.addEventListener('input', event => { if (event.target === search) renderList(); });
  schema.addEventListener('change', () => {
    const previous = selectedGroup;
    refreshSubsystems();
    setScope(selectedGroup === previous ? scope : 'all');
  });
  group.addEventListener('change', () => {
    selectedGroup = group.selectedOptions[0].dataset.key;
    setScope('group');
    if (drawer.open) drawer.close();
  });
  external.addEventListener('change', () => {
    saveSettings();
    render();
  });
  shell.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || dialog.open) return;
    if (selectedEdge !== null) selectEdge(selectedEdge);
    else if (selected) closePopup(true);
  });
  shell.lang = locale;
  localeSelect.addEventListener('change', () => {
    locale = localeSelect.value;
    saveSettings();
    shell.lang = locale;
    for (const update of translations) update();
    updateMenuButton();
    refreshSubsystems();
    labelIconButton(diagnosticsButton, t('issueCount', model?.diagnostics.length ?? 0));
    if (currentError) reportError(currentError);
    render();
  });
  render();
  return {
    setDDL,
    destroy() {
      destroyed = true;
      clearDrag();
      resized.disconnect();
      narrow.removeEventListener('change', placeSidebar);
      shell.remove();
    },
  };
}
