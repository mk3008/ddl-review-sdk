import { expect, test as base } from '@playwright/test';
import metadata from '../package.json' with { type: 'json' };
import { diagramKey } from '../src/preferences.js';

const viewerTitle = `DDL Review v${metadata.version}`;

const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(() => {
      for (const mode of ['standalone', 'embedded']) {
        const key = 'ddl-review:v1:' + mode + ':settings';
        if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ locale: 'ja' }));
      }
    });
    await use(page);
  },
});

test('reviews a schema and opens a local SQL file without sending it over HTTP', async ({ page }) => {
  const errors = [];
  const sends = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  const openFile = page.getByRole('button', { name: 'ファイルを開く' });
  await expect(openFile.locator('.lucide-folder-open')).toBeVisible();
  await expect(openFile).toHaveText('');
  await expect(page.getByRole('button', { name: 'DDLを表示' }).locator('.lucide-file-code')).toBeVisible();
  await expect(page.locator('.source-name')).toBeHidden();
  await expect(page.locator('.graph-toolbar')).toHaveCount(0);
  const settings = page.locator('.viewer-settings summary');
  await expect(settings.locator('.lucide-settings')).toBeVisible();
  await expect(page.getByRole('button', { name: '物理名', exact: true })).toBeHidden();
  await settings.click();
  await expect(page.getByRole('button', { name: '物理名', exact: true })).toBeVisible();
  await page.getByRole('group', { name: 'サブシステム', exact: true }).getByRole('button', { exact: true, name: '予約' }).click();
  await page.locator('.table-card .column').filter({ hasText: '客室名' }).click();
  await expect(page.locator('.popover strong')).toHaveText('客室名');
  await expect(page.locator('.popover .secondary-name')).toHaveText('name');
  const [popupBox, tailBox] = await Promise.all([
    page.locator('.popover').boundingBox(),
    page.locator('.popover-tail').boundingBox(),
  ]);
  expect(tailBox).not.toBeNull();
  expect(tailBox.x < popupBox.x || tailBox.x + tailBox.width > popupBox.x + popupBox.width ||
    tailBox.y < popupBox.y).toBe(true);
  await page.getByRole('button', { name: '説明を閉じる' }).click();
  await page.getByRole('group', { name: 'サブシステム', exact: true }).getByRole('button', { exact: true, name: '滞在サポート' }).click();
  await expect(page.locator('.table-card')).toHaveCount(3);
  await expect(page.locator('.table-card.boundary')).toHaveCount(1);
  const boundary = page.getByRole('checkbox', { name: '範囲外の参照先' });
  await boundary.uncheck();
  await expect(page.locator('.table-card')).toHaveCount(2);
  await boundary.check();
  await page.getByRole('button', { name: '物理名' }).click();
  await page.getByRole('searchbox').fill('滞在中の依頼');
  await expect(page.locator('.table-entry')).toHaveText('requests');
  await page.getByRole('searchbox').fill('service.requests');
  await expect(page.locator('.table-entry')).toHaveCount(1);
  await page.locator('.table-card .table-title').filter({ hasText: 'requests' }).click();
  await expect(page.locator('.popover strong')).toHaveText('requests');
  await expect(page.locator('.column.highlighted')).toHaveCount(0);
  await page.getByRole('button', { name: '説明を閉じる' }).click();
  await page.locator('.table-card .column').filter({ hasText: 'reservation_id' }).click();
  await expect(page.locator('.popover')).toContainText('この依頼を受けた元の宿泊予約。');
  await expect(page.locator('.popover strong')).toHaveText('reservation_id');
  await expect(page.locator('.column.highlighted .column-label')).toHaveText(['reservation_id']);
  await expect(page.locator('.popover .secondary-name')).toHaveText('宿泊予約ID');
  await expect(page.locator('.edge-active .edge-label:visible')).toHaveCount(0);
  const [bubble, target] = await Promise.all([
    page.locator('.popover').boundingBox(),
    page.locator('.table-card.boundary').boundingBox(),
  ]);
  expect(bubble.x >= target.x + target.width || target.x >= bubble.x + bubble.width ||
    bubble.y >= target.y + target.height || target.y >= bubble.y + bubble.height).toBe(true);
  await expect(page.locator('.popover button')).toHaveCount(1);
  await page.getByRole('button', { name: 'DDLを表示', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'DDL', exact: true })).toHaveValue(/COMMENT ON COLUMN service.requests.reservation_id/);
  await page.getByRole('button', { name: '閉じる', exact: true }).click();
  const before = await page.locator('.edge-active .edge-line').getAttribute('d');
  await page.getByRole('button', { name: 'requestsの列を折りたたむ' }).click();
  await expect(page.getByRole('button', { name: 'requestsの列を展開する' })).toBeVisible();
  await expect(page.locator('.table-summary').filter({ hasText: '宿泊予約にひも付く依頼' })).toBeVisible();
  await expect(page.locator('.edge-line')).toHaveCount(2);
  expect(await page.locator('.edge-line').evaluateAll(paths => paths.map(path => path.getAttribute('d')))).not.toContain(before);
  await page.getByRole('button', { name: 'requestsの列を展開する' }).click();
  await expect(page.locator('.column').filter({ hasText: 'reservation_id' })).toBeVisible();
  await page.getByRole('button', { name: 'すべて', exact: true }).click();
  await expect(page.locator('.table-card')).toHaveCount(4);

  page.on('request', request => sends.push(request.url()));
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'ファイルを開く' }).click(),
  ]);
  await chooser.setFiles({
    name: 'example.sql', mimeType: 'application/sql',
    buffer: Buffer.from("create table demo (id int primary key); comment on table demo is '{\"localName\":\"<i>Example</i>\"}';"),
  });
  await expect(page.locator('.source-name')).toHaveText('example.sql');
  await page.getByRole('button', { name: '現地語名' }).click();
  await expect(page.locator('.table-title')).toHaveText('<i>Example</i>');
  await expect(page.locator('.table-title i')).toHaveCount(0);
  await page.getByRole('button', { name: '物理名' }).click();
  await page.locator('.table-card .column').filter({ hasText: 'id' }).click();
  await expect(page.locator('.popover strong')).toHaveText('id');
  await expect(page.locator('.popover .secondary-name')).toHaveCount(0);
  await page.locator('input[type=file]').setInputFiles({
    name: 'invalid.sql', mimeType: 'application/sql', buffer: Buffer.from('CREATE TABLE '),
  });
  await expect(page.getByRole('status')).toContainText('前回の図を表示しています。');
  await expect(page.locator('.source-name')).toHaveText('example.sql');
  expect(errors).toEqual([]);
  expect(sends).toEqual([]);
});

test('applies edited DDL locally and leaves the diagram intact on errors or cancel', async ({ page }) => {
  await page.goto('/');
  const requests = [];
  page.on('request', request => requests.push(request.url()));
  const show = page.getByRole('button', { name: 'DDLを表示' });
  const dialog = page.getByRole('dialog');
  const editor = dialog.getByRole('textbox', { name: 'DDL', exact: true });
  const apply = dialog.getByRole('button', { name: '適用', exact: true });
  const cards = page.locator('.table-card .table-title');

  await show.click();
  await expect(editor).toBeFocused();
  const previous = await cards.allTextContents();
  const broken = 'CREATE TABLE broken (';
  await editor.fill(broken);
  await apply.click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(editor).toHaveValue(broken);
  await expect(cards).toHaveText(previous);

  const next = 'CREATE TABLE review_entry (id INTEGER PRIMARY KEY);';
  await editor.fill(next);
  await apply.click();
  await expect(dialog).toBeHidden();
  await expect(cards).toHaveText(['review_entry']);
  await show.click();
  await expect(editor).toHaveValue(next);
  await editor.fill('CREATE TABLE discarded (id INTEGER);');
  await dialog.getByRole('button', { name: '閉じる', exact: true }).click();
  await expect(cards).toHaveText(['review_entry']);
  await show.click();
  await expect(editor).toHaveValue(next);
  expect(requests).toEqual([]);
});

test('toggles columns for the displayed tables and preserves folded state outside the diagram', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('group', { name: 'サブシステム', exact: true })
    .getByRole('button', { name: '予約', exact: true }).click();
  const open = page.getByRole('button', { name: '列をすべて開く', exact: true });
  const close = page.getByRole('button', { name: '列をすべて閉じる', exact: true });
  const cards = page.locator('.table-card');
  const rows = cards.locator('.column');
  await expect(cards).toHaveCount(3);
  await expect(close).toHaveText('');
  await expect(close).toHaveAttribute('title', '列をすべて閉じる');
  await expect(close.locator('svg.lucide-list-chevrons-down-up')).toBeVisible();
  await expect(cards.locator('.column-toggle[aria-expanded=true]')).toHaveCount(3);
  await expect(page.locator('.table-card.boundary .column-label')).toHaveText(['宿泊予約ID']);
  await page.getByRole('button', { name: '客室名', exact: true }).click();
  await expect(page.locator('.popover strong')).toHaveText('客室名');
  await close.press('Enter');
  await expect(open).toBeFocused();
  await expect(open).toHaveText('');
  await expect(open).toHaveAttribute('title', '列をすべて開く');
  await expect(open.locator('svg.lucide-list-chevrons-up-down')).toBeVisible();
  await expect(rows).toHaveCount(0);
  await expect(page.locator('.popover')).toHaveCount(0);
  await expect(page.locator('.edge-line')).toHaveCount(2);

  // The fourth, out-of-scope table retained its expanded columns. A mixed view opens the rest.
  await page.getByRole('button', { name: 'すべて', exact: true }).click();
  await expect(cards).toHaveCount(4);
  await expect(cards.locator('.column-toggle[aria-expanded=false]')).toHaveCount(3);
  await expect(rows.locator('.column-label')).toHaveText(['担当者ID', '担当者名']);
  await open.click();
  await expect(cards.locator('.column-toggle[aria-expanded=true]')).toHaveCount(4);
  await expect(rows).toHaveCount(11);
  await page.getByRole('button', { name: '客室の列を折りたたむ', exact: true }).click();
  await expect(open).toBeVisible();

  await page.setViewportSize({ width: 360, height: 364 });
  await expect(page.getByRole('dialog', { name: 'テーブル一覧' })).toBeHidden();
  await expect(open).toBeInViewport({ ratio: 1 });
  await expect(open.locator('svg.lucide-list-chevrons-up-down')).toBeVisible();
  const zoomIn = page.getByRole('button', { name: '拡大', exact: true });
  expect((await open.boundingBox()).width).toBe((await zoomIn.boundingBox()).width);
  await open.click();
  await expect(rows).toHaveCount(11);
  await close.click();
  await expect(rows).toHaveCount(0);
});

test('shows the mobile table menu in a drawer without narrowing the canvas', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto('/');
  const menu = page.locator('.page-header .menu-toggle');
  const drawer = page.getByRole('dialog', { name: 'テーブル一覧' });
  await expect(menu).toBeVisible();
  await expect(drawer).toBeHidden();
  const canvas = await page.locator('.graph-canvas').boundingBox();
  expect(canvas.width).toBe(390);

  await menu.click();
  await expect(drawer).toBeVisible();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await drawer.getByRole('button', { name: 'すべて', exact: true }).click();
  await drawer.getByRole('button', { name: '客室', exact: true }).click();
  await expect(drawer).toBeHidden();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.popover strong')).toHaveText('客室');
  await page.getByRole('button', { name: '全体表示' }).click();
  await expect(page.locator('.table-card')).toHaveCount(4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await menu.click();
  await drawer.getByRole('button', { name: 'テーブルメニューを閉じる' }).click();
  await expect(menu).toBeFocused();
  await page.setViewportSize({ width: 1000, height: 850 });
  await expect(menu).toBeVisible();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('complementary', { name: 'テーブル一覧' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'すべて', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

base('folds schema, scope and subsystems together while keeping tables and settings independent', async ({ page }) => {
  await page.goto('/');
  const headingButton = name => page.getByRole('heading').getByRole('button', { name, exact: true });
  const scope = headingButton('Diagram scope');
  const tables = headingButton('Tables');
  await expect(scope).toHaveAttribute('aria-expanded', 'true');
  await expect(tables).toHaveAttribute('aria-expanded', 'true');
  const scopePanel = page.locator('#' + await scope.getAttribute('aria-controls'));
  const tablePanel = page.locator('#' + await tables.getAttribute('aria-controls'));
  const search = tablePanel.getByRole('searchbox');
  const entries = tablePanel.locator('.table-entry');

  const schema = scopePanel.getByRole('combobox', { name: 'Schema', exact: true });
  const bySubsystem = scopePanel.getByRole('button', { name: 'Subsystem', exact: true });
  const subsystemList = scopePanel.getByRole('group', { name: 'Subsystem', exact: true });
  const selectedGroup = subsystemList.getByRole('button', { name: '滞在サポート', exact: true });
  await expect(scopePanel.getByRole('button', { name: 'All', exact: true })).toBeVisible();
  await expect(scopePanel.getByRole('button', { expanded: true })).toHaveCount(0);
  await schema.selectOption('service');
  await selectedGroup.click();
  await search.fill('依頼');
  await expect(entries).toHaveText(['滞在中の依頼']);
  await entries.click();
  const positions = () => page.locator('.graph-stage').evaluate(stage => ({
    transform: stage.style.transform,
    tables: Array.from(stage.querySelectorAll('.table-card'), card => [card.dataset.table, card.style.left, card.style.top]),
  }));
  const initialGraph = await positions();
  await scope.press('Enter');
  await expect(scopePanel).toBeHidden();
  await expect(scope).toHaveAttribute('aria-expanded', 'false');
  await expect(schema).toBeHidden();
  await expect(bySubsystem).toBeHidden();
  await expect(subsystemList).toBeHidden();
  await expect(entries).toHaveText(['滞在中の依頼']);
  await expect(page.locator('.viewer-settings summary')).toBeVisible();
  await expect(search).toHaveValue('依頼');
  await tables.press('Space');
  await expect(tablePanel).toBeHidden();
  await expect(tables).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await expect(page.locator('.popover strong')).toHaveText('滞在中の依頼');
  expect(await positions()).toEqual(initialGraph);

  await scope.click();
  await expect(schema).toHaveValue('service');
  await expect(bySubsystem).toHaveAttribute('aria-pressed', 'true');
  await expect(selectedGroup).toHaveAttribute('aria-pressed', 'true');
  await expect(tablePanel).toBeHidden();
  await tables.click();
  await expect(search).toHaveValue('依頼');
  await expect(entries).toHaveAttribute('aria-current', 'true');

  await page.setViewportSize({ width: 360, height: 364 });
  const open = page.getByRole('button', { name: 'Open table menu' });
  const drawer = page.getByRole('dialog', { name: 'Table list' });
  await open.click();
  await expect(drawer.getByRole('button', { name: 'Diagram scope', exact: true })).toBeInViewport();
  await scope.click();
  await drawer.getByRole('button', { name: 'Close table menu' }).click();
  await open.click();
  await expect(scopePanel).toBeHidden();
  await expect(entries).toBeVisible();
  const settings = drawer.locator('.viewer-settings summary');
  await settings.click();
  await expect(drawer.getByRole('combobox', { name: 'Language' })).toBeVisible();
  await expect(scopePanel).toBeHidden();
  await settings.click();
  await tables.click();
  await page.reload();
  await open.click();
  await expect(scope).toHaveAttribute('aria-expanded', 'false');
  await expect(tables).toHaveAttribute('aria-expanded', 'false');
  await tables.click();
  await expect(search).toBeVisible();
  await expect(scopePanel).toBeHidden();
});

base.describe('short touch drawer', () => {
  base.use({ viewport: { width: 360, height: 364 }, hasTouch: true });

  base('keeps the table list usable alongside many subsystems and open settings', async ({ page }) => {
    await page.goto('/');
    const sql = Array.from({ length: 28 }, (_, index) => {
      const table = `${index % 2 ? 'first_schema' : 'second_schema'}.item_${index}`;
      return `CREATE TABLE ${table} (id INT); COMMENT ON TABLE ${table} IS '{"subsystem":"Group ${index}"}';`;
    }).join('\n');
    await page.locator('input[type=file]').setInputFiles({
      name: 'groups.sql', mimeType: 'application/sql', buffer: Buffer.from(sql),
    });
    await page.getByRole('button', { name: 'Open table menu' }).click();
    const drawer = page.getByRole('dialog', { name: 'Table list' });
    await drawer.getByRole('button', { name: 'All', exact: true }).click();
    const settings = drawer.locator('.viewer-settings summary');
    await settings.click();
    await expect(drawer.getByRole('combobox', { name: 'Language' })).toBeVisible();
    const list = drawer.locator('.table-list');
    const entry = list.getByRole('button', { name: 'item_27', exact: true });
    expect((await list.boundingBox()).height).toBeGreaterThanOrEqual((await entry.boundingBox()).height);
    await drawer.getByRole('searchbox').fill('item_27');
    await entry.click({ timeout: 5000 });
    await expect(drawer).toBeHidden();
    await expect(page.locator('.popover strong')).toHaveText('item_27');
  });
});

base('only groups tables by declared subsystem and keeps undeclared FK children unassigned', async ({ page }) => {
  const sql = `
    CREATE TABLE parent (id integer PRIMARY KEY);
    COMMENT ON TABLE parent IS '{"subsystem":"pending"}';
    CREATE TABLE item (parent_id integer REFERENCES parent(id), line_no integer, PRIMARY KEY(parent_id, line_no));
  `;
  await page.goto('/');
  // Existing declared-subsystem placements are keyed by the unprefixed subsystem name.
  const scope = diagramKey(JSON.stringify(['', 'group', 'pending']), 'scope');
  const key = `ddl-review:v1:standalone:layout:${diagramKey(sql)}:${scope}`;
  await page.evaluate(key => localStorage.setItem(key, JSON.stringify([[0, 190, 120]])), key);
  await page.locator('input[type=file]').setInputFiles({
    name: 'groups.sql', mimeType: 'application/sql', buffer: Buffer.from(sql),
  });
  const group = page.getByRole('group', { name: 'Subsystem', exact: true });
  const list = page.locator('.table-entry');
  await expect(group.getByRole('button')).toHaveCount(2);
  await expect(group.getByRole('button', { name: 'pending', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(list).toHaveText(['parent']);
  const parentCard = page.locator('.table-card').filter({ has: page.getByRole('button', { name: 'parent', exact: true }) });
  await expect(parentCard).toHaveCSS('left', '190px');
  await expect(parentCard).toHaveCSS('top', '120px');
  await expect(page.getByRole('switch', { name: 'Subsystem proposals' })).toHaveCount(0);

  await group.getByRole('button', { name: 'Unassigned', exact: true }).click();
  await expect(list).toHaveText(['item']);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(list).toHaveText(['parent', 'item']);
  for (const [name, membership] of [['parent', 'pending'], ['item', 'Unassigned']]) {
    const card = page.locator('.table-card').filter({ has: page.getByRole('button', { name, exact: true }) });
    await expect(card.locator('.membership-tag')).toHaveText(membership);
  }
});

test('toggles the desktop menu and remembers its state across viewport changes', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 850 });
  await page.goto('/');
  const menu = page.locator('.page-header .menu-toggle');
  const sidebar = page.getByRole('complementary', { name: 'テーブル一覧' });
  const canvas = page.locator('.graph-canvas');
  await expect(menu).toHaveAccessibleName('テーブルメニューを閉じる');
  const headerTitle = page.getByRole('heading', { name: viewerTitle, exact: true });
  const [menuBox, titleBox] = await Promise.all([menu.boundingBox(), headerTitle.boundingBox()]);
  expect(titleBox.x - menuBox.x - menuBox.width).toBeCloseTo(9, 0);
  await expect(sidebar).toBeVisible();
  const openWidth = (await canvas.boundingBox()).width;

  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(menu).toHaveAccessibleName('テーブルメニューを開く');
  await expect(sidebar).toBeHidden();
  expect((await canvas.boundingBox()).width).toBeGreaterThan(openWidth);

  await page.setViewportSize({ width: 390, height: 850 });
  await expect(page.getByRole('dialog', { name: 'テーブル一覧' })).toBeHidden();
  await menu.click();
  await expect(page.getByRole('dialog', { name: 'テーブル一覧' })).toBeVisible();
  await page.setViewportSize({ width: 1100, height: 850 });
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(sidebar).toBeHidden();

  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await expect(sidebar).toBeVisible();
  expect((await canvas.boundingBox()).width).toBe(openWidth);
});

test.describe('mobile touch', () => {
  test.use({ viewport: { width: 390, height: 850 }, hasTouch: true, isMobile: true });

  test('zooms around the pinch midpoint and still pans with one finger', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: '全体表示' }).tap();
    const touch = await page.context().newCDPSession(page);
    const send = (type, touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints });
    const stage = page.locator('.graph-stage');
    const transform = () => stage.evaluate(node => {
      const matrix = new DOMMatrix(getComputedStyle(node).transform);
      const frame = node.parentElement.getBoundingClientRect();
      return { x: matrix.e + frame.left, y: matrix.f + frame.top, zoom: matrix.a };
    });
    const start = await transform();

    await send('touchStart', [{ x: 145, y: 310, id: 1 }]);
    await send('touchStart', [{ x: 145, y: 310, id: 1 }, { x: 245, y: 310, id: 2 }]);
    await send('touchMove', [{ x: 115, y: 310, id: 1 }, { x: 275, y: 310, id: 2 }]);
    await expect.poll(async () => (await transform()).zoom).toBeCloseTo(start.zoom * 1.6, 3);
    const spread = await transform();
    expect((195 - spread.x) / spread.zoom).toBeCloseTo((195 - start.x) / start.zoom, 2);
    expect((310 - spread.y) / spread.zoom).toBeCloseTo((310 - start.y) / start.zoom, 2);
    await send('touchMove', [{ x: 155, y: 310, id: 1 }, { x: 235, y: 310, id: 2 }]);
    await expect.poll(async () => (await transform()).zoom).toBeCloseTo(start.zoom * 0.8, 3);
    await send('touchEnd', []);
    await expect(page.locator('.popover')).toHaveCount(0);

    const settled = await transform();
    await send('touchStart', [{ x: 145, y: 310, id: 1 }]);
    await send('touchMove', [{ x: 205, y: 340, id: 1 }]);
    await send('touchEnd', []);
    await expect.poll(async () => (await transform()).x).toBeCloseTo(settled.x + 60, 1);
    expect((await transform()).zoom).toBe(settled.zoom);
  });
});

test('embeds the bundled SDK with a host-supplied path and no file picker', async ({ page }) => {
  const bundleDirectory = new URL('../dist-sdk/', import.meta.url);
  const { fileURLToPath } = await import('node:url');
  await page.route('**/embedded', route => route.fulfill({
    contentType: 'text/html',
    body: '<div id="sdk"></div><link rel="stylesheet" href="/sdk.css"><script type="module" src="/host.js"></script>',
  }));
  await page.route('**/host.js', route => route.fulfill({
    contentType: 'application/javascript',
    body: `import {createDdlReviewViewer} from '/sdk.js';
      const viewer = createDdlReviewViewer(document.querySelector('#sdk'), {embedded:true, title:'ER', onClose: () => viewer.destroy()});
      viewer.setDDL({sql:'CREATE TABLE entries (id INTEGER PRIMARY KEY); ALTER TABLE entries ADD COLUMN label TEXT;', sourceName:'db/schema.sql', dialect:'sqlite'});
      `,
  }));
  for (const [url, file] of [['sdk.js', 'index.js'], ['sdk.css', 'style.css']]) {
    await page.route('**/' + url, route => route.fulfill({ path: fileURLToPath(new URL(file, bundleDirectory)) }));
  }
  const tableSection = page.getByRole('heading').getByRole('button', { name: 'テーブル', exact: true });
  await page.goto('/');
  await tableSection.click();
  await expect(tableSection).toHaveAttribute('aria-expanded', 'false');
  // Existing embedded installations may already have folded the old subsystem list.
  await page.evaluate(() => localStorage.setItem('ddl-review:v1:embedded:settings',
    JSON.stringify({ locale: 'ja', subsystemListOpen: false })));
  await page.goto('/embedded');
  await expect(tableSection).toHaveAttribute('aria-expanded', 'true');
  const scopeSection = page.getByRole('button', { name: '表示範囲', exact: true });
  await expect(scopeSection).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'すべて', exact: true })).toBeHidden();
  await scopeSection.click();
  await expect(page.getByRole('button', { name: 'すべて', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'ファイルを開く' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'DDLを表示' })).toHaveCount(0);
  await expect(page.locator('.source-name')).toHaveText('db/schema.sql');
  await expect(page.getByRole('heading', { name: 'ER', exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('未反映の ALTER TABLE');
  await page.getByRole('button', { name: '確認事項 1件' }).click();
  await page.getByRole('button', { name: '1行' }).click();
  await expect(page.getByRole('dialog')).toContainText('ADD COLUMN label TEXT');
  await expect(page.getByRole('textbox', { name: 'DDL', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '適用', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '閉じる', exact: true }).click();
  await expect(page.locator('.table-title')).toHaveText('entries');
  await page.getByRole('button', { name: '列をすべて閉じる', exact: true }).click();
  await expect(page.locator('.table-card .column')).toHaveCount(0);
  await page.getByRole('button', { name: '列をすべて開く', exact: true }).click();
  await expect(page.locator('.table-card .column-label')).toHaveText('id');
  await page.getByRole('button', { name: '初期ページに戻る' }).click();
  await expect(page.locator('.table-title')).toHaveCount(0);
});

test('lays out coarse tables first and drags cards and the canvas independently', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'すべて', exact: true }).click();
  const card = title => page.locator('.table-card').filter({
    has: page.getByRole('button', { name: title, exact: true }),
  });
  const room = card('客室');
  const booking = card('宿泊予約');
  const request = card('滞在中の依頼');
  const [initialRoom, initialBooking, initialRequest] = await Promise.all([
    room.boundingBox(), booking.boundingBox(), request.boundingBox(),
  ]);
  expect(initialRoom.x).toBeLessThan(initialBooking.x);
  expect(initialBooking.x).toBeLessThan(initialRequest.x);
  const linked = page.getByRole('button', { name: / · id → room_id$/ }).locator('.edge-line');
  const before = await linked.getAttribute('d');

  const title = await room.locator('.table-title').boundingBox();
  await page.mouse.move(title.x + 30, title.y + 12);
  await page.mouse.down();
  await page.mouse.move(title.x + 110, title.y + 82, { steps: 4 });
  await page.mouse.up();
  const movedRoom = await room.boundingBox();
  expect(movedRoom.x).toBeCloseTo(initialRoom.x + 80, 0);
  expect(movedRoom.y).toBeCloseTo(initialRoom.y + 70, 0);
  expect(await booking.boundingBox()).toEqual(initialBooking);
  expect(await linked.getAttribute('d')).not.toBe(before);
  await expect(page.locator('.popover')).toHaveCount(0);

  const canvas = await page.getByRole('region', { name: '関係図キャンバス' }).boundingBox();
  await page.mouse.move(canvas.x + 55, canvas.y + canvas.height - 110);
  await page.mouse.down();
  await page.mouse.move(canvas.x + 115, canvas.y + canvas.height - 145, { steps: 4 });
  await page.mouse.up();
  expect((await room.boundingBox()).x).toBeCloseTo(movedRoom.x + 60, 0);
  expect((await booking.boundingBox()).y).toBeCloseTo(initialBooking.y - 35, 0);
  await room.getByRole('button', { name: '客室名', exact: true }).click();
  await expect(page.locator('.popover strong')).toHaveText('客室名');
});

test('moves the selected relationship with its table and leaves other relationships intact', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'すべて', exact: true }).click();
  await page.locator('.viewer-settings summary').click();
  await page.getByRole('checkbox', { name: '多重度のキャプション', exact: true }).check();
  const edge = page.getByRole('button', { name: / · id → room_id$/ });
  await edge.press('Enter');
  await expect(edge.locator('.edge-label:visible')).toHaveText(['1', '0..N']);
  const diagram = await page.evaluateHandle(() => {
    const selected = document.querySelector('.edge-active');
    const unrelated = [...document.querySelectorAll('.edge')];
    return {
      controls: [...document.querySelectorAll('.edges, .edges *')],
      unrelated: unrelated.map(node => [node, node.outerHTML]),
      path: selected.querySelector('.edge-line').getAttribute('d'),
      sourceY: selected.querySelector('.edge-label').getAttribute('y'),
    };
  });
  const card = page.getByRole('article').filter({ has: page.getByRole('button', { name: '客室', exact: true }) });
  const title = await card.locator('.table-title').boundingBox();
  await page.mouse.move(title.x + 20, title.y + 12);
  await page.mouse.down();
  await page.mouse.move(title.x + 45, title.y + 50, { steps: 3 });
  await page.mouse.up();
  await expect(edge).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.relation-popover')).toBeVisible();
  const line = await edge.locator('.edge-line').getAttribute('d');
  expect(line).not.toBe(await diagram.evaluate(before => before.path));
  await expect(edge.locator('.edge-hit')).toHaveAttribute('d', line);
  expect(await edge.locator('.edge-label').first().getAttribute('y'))
    .not.toBe(await diagram.evaluate(before => before.sourceY));
  expect(await diagram.evaluate(before => before.controls.every(node => node.isConnected) &&
    before.unrelated.length > 0 && before.unrelated.every(([node, html]) => node.outerHTML === html))).toBe(true);
  await diagram.dispose();
});

test('keeps a dragged card in view as the canvas opens beyond its top and right edges', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(viewerTitle);
  await expect(page.getByRole('heading', { name: viewerTitle, exact: true })).toBeVisible();
  const header = await page.locator('.page-header').boundingBox();
  expect(header.height).toBeLessThanOrEqual(44);
  await page.getByRole('button', { name: 'すべて', exact: true }).click();

  const room = page.locator('.table-card').filter({
    has: page.getByRole('button', { name: '客室', exact: true }),
  });
  const canvas = page.getByRole('region', { name: '関係図キャンバス' });
  const frame = await canvas.boundingBox();
  const stage = page.locator('.graph-stage');
  const translation = () => stage.evaluate(node => {
    const transform = new DOMMatrix(getComputedStyle(node).transform);
    return { x: transform.e, y: transform.f };
  });

  for (const edge of ['top', 'right']) {
    const initial = await translation();
    const title = await room.locator('.table-title').boundingBox();
    await page.mouse.move(title.x + 22, title.y + 12);
    await page.mouse.down();
    await page.mouse.move(edge === 'top' ? title.x + 22 : frame.x + frame.width - 2,
      edge === 'top' ? frame.y - 8 : title.y + 85, { steps: 6 });
    if (edge === 'top') {
      await expect.poll(async () => (await translation()).y).toBeGreaterThan(initial.y + 18);
    } else {
      await expect.poll(async () => (await translation()).x).toBeLessThan(initial.x - 18);
    }
    const position = await room.boundingBox();
    expect(position.y).toBeGreaterThanOrEqual(frame.y);
    expect(position.x + position.width).toBeLessThanOrEqual(frame.x + frame.width);
    await page.mouse.up();
    const settled = await translation();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await translation()).toEqual(settled);
  }
  await expect(page.locator('.popover')).toHaveCount(0);
});

test('switches UI language from the settings dropdown without changing DDL names', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.header-actions select')).toHaveCount(0);
  const settings = page.locator('.viewer-settings summary');
  const language = page.locator('.locale-setting select');
  await expect(language).toBeHidden();
  await settings.click();
  await expect(language).toHaveAccessibleName('言語');
  await expect(page.getByRole('button', { name: '表示範囲', exact: true })).toBeVisible();
  await expect(language.locator('option')).toHaveText(['日本語', 'English']);
  await expect(language).toHaveValue('ja');
  await expect(language).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(language).toHaveCSS('color', 'rgb(23, 36, 58)');

  await page.getByRole('group', { name: 'サブシステム', exact: true }).getByRole('button', { exact: true, name: '予約' }).click();
  await page.getByRole('button', { name: '予約者名', exact: true }).click();
  await language.selectOption('en');
  await expect(language).toHaveAccessibleName('Language');
  await expect(page.getByRole('button', { name: 'Diagram scope', exact: true })).toBeVisible();
  await expect(settings).toHaveText('Settings');
  await expect(page.locator('.ddl-review')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('button', { name: 'Open file' })).toBeVisible();
  const closeColumns = page.getByRole('button', { name: 'Collapse all columns', exact: true });
  await expect(closeColumns).toBeVisible();
  await expect(closeColumns).toHaveAttribute('title', 'Collapse all columns');
  await expect(page.getByRole('group', { name: 'Subsystem', exact: true }).getByRole('button', { pressed: true })).toHaveText('予約');
  await expect(page.locator('.popover strong')).toHaveText('予約者名');
  await expect(page.locator('.popover')).toContainText('Sample');

  await page.getByRole('button', { name: 'Physical name' }).click();
  await expect(page.locator('.popover strong')).toHaveText('guest_name');
  await language.selectOption('ja');
  await expect(language).toHaveAccessibleName('言語');
  await expect(settings).toHaveText('設定');
  await expect(page.getByRole('button', { name: 'ファイルを開く' })).toBeVisible();
  await expect(page.locator('.popover strong')).toHaveText('guest_name');
});

test('draws cardinalities at both ends and toggles their numeric captions on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 364 });
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({
    name: 'cardinalities.sql', mimeType: 'application/sql',
    buffer: Buffer.from(`
      CREATE TABLE parent (id INTEGER PRIMARY KEY);
      CREATE TABLE detail (parent_id INTEGER NOT NULL REFERENCES parent(id));
      CREATE TABLE profile (parent_id INTEGER UNIQUE REFERENCES parent(id));
      CREATE TABLE example (parent_id INTEGER REFERENCES parent(id));
      CREATE UNIQUE INDEX example_key ON example ((parent_id + 1));
    `),
  });
  const relations = page.locator('.edges [data-edge]');
  await expect(relations).toHaveCount(3);
  const expected = [
    ['parent → detail · id → parent_id', '1', '0..N'],
    ['parent → profile · id → parent_id', '0..1', '0..1'],
    ['parent → example · id → parent_id', '0..1', '?'],
  ];
  const endpoints = () => relations.evaluateAll(edges => edges.map(edge => {
    const line = edge.querySelector('.edge-line');
    const symbols = ['marker-start', 'marker-end'].map(attribute => {
      const match = line.getAttribute(attribute)?.match(/^url\(#(.+)\)$/);
      return match && document.getElementById(match[1])?.dataset.multiplicity;
    });
    return [edge.getAttribute('aria-label'), ...symbols];
  }));
  expect(await endpoints()).toEqual(expected);
  const marker = multiplicity => page.locator(`.edges marker[data-multiplicity="${multiplicity}"]`);
  const barCount = glyph => glyph.locator('path').evaluateAll(paths => paths.filter(path => {
    const box = path.getBBox();
    return box.width === 0 && box.height > 0;
  }).length);
  expect(await barCount(marker('1'))).toBe(2);
  expect(await barCount(marker('0..1'))).toBe(1);
  await expect(marker('0..1').locator('circle')).toHaveCount(1);
  await expect(marker('0..N').locator('circle')).toHaveCount(1);
  // A vertical slice near the card must cross the upper, middle and lower prongs.
  const prongs = await marker('0..N').locator('path').evaluate(path => {
    const { x, y, width, height } = path.getBBox();
    let strokes = 0;
    let inside = false;
    for (let i = -5; i <= 105; i++) {
      const sample = new DOMPoint(x + 0.8 * width, y + height * i / 100);
      const hit = path.isPointInStroke(sample);
      if (hit && !inside) strokes++;
      inside = hit;
    }
    return strokes;
  });
  expect(prongs).toBe(3);
  const uncertain = page.getByRole('button', { name: expected[2][0], exact: true });
  await expect(uncertain).toHaveAccessibleDescription(/parent.*0件または1件.*example.*判定不能/);
  await expect(relations.locator('.edge-label:visible')).toHaveCount(0);

  await page.locator('.page-header .menu-toggle').click();
  const menu = page.getByRole('dialog', { name: 'テーブル一覧' });
  await menu.locator('.viewer-settings summary').click();
  const captions = menu.getByRole('checkbox', { name: '多重度のキャプション', exact: true });
  await expect(captions).not.toBeChecked();
  await captions.check();
  await menu.getByRole('button', { name: 'テーブルメニューを閉じる' }).click();
  for (const [name, start, end] of expected) {
    const edge = page.getByRole('button', { name, exact: true });
    await expect(edge.locator('.edge-label:visible')).toHaveText([start, end]);
  }
  expect(await endpoints()).toEqual(expected);

  await page.locator('.page-header .menu-toggle').click();
  await captions.uncheck();
  await menu.getByRole('button', { name: 'テーブルメニューを閉じる' }).click();
  await expect(relations.locator('.edge-label:visible')).toHaveCount(0);
  expect(await endpoints()).toEqual(expected);
});

test('anchors single-column keys to rows and composite keys to table headers', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({
    name: 'references.sql', mimeType: 'application/sql',
    buffer: Buffer.from(`
      CREATE TABLE category (
        id INTEGER PRIMARY KEY,
        label TEXT,
        parent_id INTEGER REFERENCES category(id)
      );
      COMMENT ON TABLE category IS '{"comment":"文書や備品を分類します。親カテゴリを設定すると、分類を階層で管理できます。親カテゴリが空欄の項目は最上位の分類として表示されます。","sample":["Example category", "Another category"]}';
      COMMENT ON COLUMN category.label IS '{"sample":["First", 0, false, null, {"name":"Example"}]}';
      CREATE TABLE entry (
        tenant_id INTEGER NOT NULL,
        id INTEGER NOT NULL,
        label TEXT,
        parent_id INTEGER,
        PRIMARY KEY (tenant_id, id),
        FOREIGN KEY (tenant_id, parent_id) REFERENCES entry(tenant_id, id)
      );
      CREATE TABLE note (
        entry_tenant INTEGER,
        entry_id INTEGER,
        FOREIGN KEY (entry_tenant, entry_id) REFERENCES entry(tenant_id, id)
      );
      COMMENT ON TABLE note IS '短い説明';
    `),
  });
  await expect(page.locator('.table-card')).toHaveCount(3);
  await expect(page.locator('.table-summary').getByText('短い説明')).toBeVisible();
  await expect(page.getByRole('button', { name: 'noteの概要を展開する' })).toHaveCount(0);
  const card = page.locator('.table-card').filter({ has: page.getByRole('button', { name: 'category', exact: true }) });
  const summary = card.getByRole('button', { name: 'categoryの概要を展開する' });
  const summaryText = '文書や備品を分類します。親カテゴリを設定すると、分類を階層で管理できます。親カテゴリが空欄の項目は最上位の分類として表示されます。';
  await expect(summary).toHaveText(summaryText);
  await expect(summary.locator('.summary-text')).toBeVisible();
  const visibleLines = text => text.evaluate(node => node.clientHeight / parseFloat(getComputedStyle(node).lineHeight));
  expect(await visibleLines(summary.locator('.summary-text'))).toBe(1);
  await expect(card).not.toContainText('Example category');
  const row = card.locator('.column[title=id]');
  const before = (await row.boundingBox()).y;
  await summary.click();
  const expanded = card.getByRole('button', { name: 'categoryの概要を折りたたむ' });
  await expect(expanded).toBeFocused();
  await expect(expanded).toHaveText(summaryText);
  await expect(expanded).toHaveAttribute('aria-expanded', 'true');
  expect(await visibleLines(expanded.locator('.summary-text'))).toBeGreaterThan(1);
  expect(await expanded.locator('.summary-text').evaluate(node => node.clientHeight === node.scrollHeight)).toBe(true);
  expect((await row.boundingBox()).y).toBeGreaterThan(before);
  await expanded.click();
  await expect(summary).toHaveAttribute('aria-expanded', 'false');
  expect(await visibleLines(summary.locator('.summary-text'))).toBe(1);
  expect((await row.boundingBox()).y).toBeCloseTo(before, 0);
  await card.getByRole('button', { name: 'category', exact: true }).click();
  await expect(page.locator('.popover .sample-block li')).toHaveText(['Example category', 'Another category']);
  await page.getByRole('button', { name: '説明を閉じる' }).click();
  const graph = await page.evaluate(() => {
    const transform = document.querySelector('.graph-stage').getBoundingClientRect();
    const edges = [...document.querySelectorAll('.edges [data-edge]')];
    return edges.map(edge => {
      const title = edge.getAttribute('aria-label').split(' · ')[1].replaceAll(', ', '\n');
      const table = title.startsWith('id ') ? 'category' : 'entry';
      const card = [...document.querySelectorAll('.table-card')].find(card => card.querySelector('.table-title').textContent === table);
      const box = card.getBoundingClientRect();
      const scale = box.width / card.offsetWidth;
      const top = (box.top - transform.top) / scale;
      const right = (box.right - transform.left) / scale;
      const left = right - card.offsetWidth;
      const rows = Object.fromEntries([...card.querySelectorAll('.column')].map(row => [
        row.title,
        (row.getBoundingClientRect().top + row.getBoundingClientRect().height / 2 - transform.top) / (card.getBoundingClientRect().width / card.offsetWidth),
      ]));
      const paths = [...edge.querySelectorAll('.edge-line')].map(path => ({
        start: path.getPointAtLength(0).y,
        startX: path.getPointAtLength(0).x,
        end: path.getPointAtLength(path.getTotalLength()).y,
        endX: path.getPointAtLength(path.getTotalLength()).x,
        beforeEnd: path.getPointAtLength(path.getTotalLength() - 5).y,
        crest: path.getBBox().y,
      }));
      const header = card.querySelector('header').getBoundingClientRect();
      const headerY = (header.top + header.height / 2 - transform.top) / (card.getBoundingClientRect().width / card.offsetWidth);
      return { title, rows, top, left, right, headerY, paths };
    });
  });
  const single = graph.find(edge => edge.title === 'id → parent_id');
  expect(single.paths).toHaveLength(1);
  expect(single.paths[0].start).toBeCloseTo(single.rows.id, 0);
  expect(single.paths[0].startX).toBeCloseTo(single.right, 0);
  expect(single.paths[0].end).toBeCloseTo(single.top, 0);
  expect(single.paths[0].endX).toBeGreaterThan(single.left);
  expect(single.paths[0].endX).toBeLessThan(single.right);
  expect(single.paths[0].crest).toBeLessThan(single.top - 30);
  expect(single.paths[0].beforeEnd).toBeLessThan(single.paths[0].end);

  const controls = await page.evaluateHandle(() =>
    [...document.querySelectorAll('.table-entry, .table-card, .column, [data-edge]')],
  );
  const edgeOrder = () => page.locator('.edges [data-edge]').evaluateAll(nodes => nodes.map(node => node.dataset.edge));
  const initialOrder = await edgeOrder();
  await card.locator('.column[title=label]').click();
  const popup = page.locator('.popover .sample-block');
  await expect(popup.locator('.sample-caption')).toHaveText('サンプル');
  await expect(popup.locator('li')).toHaveText(['First', '0', 'false', 'null', '{"name":"Example"}']);
  await expect(popup.locator('li').nth(1)).toHaveCSS('border-top-width', '0px');
  await expect(popup.locator('li').nth(1)).toHaveCSS('margin-top', '3px');
  await page.getByRole('button', { name: '説明を閉じる' }).click();

  const composite = graph.find(edge => edge.title === 'tenant_id → tenant_id\nid → parent_id');
  expect(composite.paths).toHaveLength(1);
  expect(composite.paths[0].start).toBeCloseTo(composite.headerY - 1, 0);
  expect(composite.paths[0].end).toBeCloseTo(composite.top, 0);

  const crossTable = graph.find(edge => edge.title === 'tenant_id → entry_tenant\nid → entry_id');
  expect(crossTable.paths).toHaveLength(1);
  expect(crossTable.paths[0].start).toBeCloseTo(crossTable.headerY - 1, 0);

  await page.locator('.table-card').filter({ has: page.getByRole('button', { name: 'entry', exact: true }) })
    .locator('.column[title=tenant_id]').click();
  await expect(page.locator('.column.highlighted .column-label')).toHaveText(['tenant_id']);
  await expect(page.locator('.edge-active')).toHaveCount(2);
  await page.getByRole('button', { name: '説明を閉じる' }).click();

  const relation = page.getByRole('button', { name: /^entry → note · / });
  const selfRelation = page.getByRole('button', { name: /^entry → entry · / });
  const nearLine = await relation.locator('.edge-hit').evaluate(path => {
    const halfway = path.getTotalLength() / 2;
    const matrix = path.getScreenCTM();
    const point = path.getPointAtLength(halfway).matrixTransform(matrix);
    const next = path.getPointAtLength(halfway + 1).matrixTransform(matrix);
    const dx = next.x - point.x;
    const dy = next.y - point.y;
    const length = Math.hypot(dx, dy);
    return [point.x - 12 * dy / length, point.y + 12 * dx / length];
  });
  await page.mouse.click(...nearLine);
  await expect(relation).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.column.highlighted')).toHaveCount(0);
  await expect(relation).toBeFocused();
  expect((await edgeOrder()).at(-1)).toBe(await relation.getAttribute('data-edge'));
  await expect(relation).toHaveCSS('outline-style', 'none');
  await expect(relation.locator('.edge-line')).toHaveCSS('stroke-width', '2.7px');
  await expect(selfRelation).toHaveClass(/edge-muted/);
  await expect(page.locator('.edge-active')).toHaveCount(1);
  const mapping = page.getByRole('table', { name: '列の対応' });
  await expect(mapping.getByRole('columnheader')).toHaveText(['entry', 'note']);
  await expect(mapping.getByRole('cell')).toHaveText(['tenant_id', 'entry_tenant', 'id', 'entry_id']);
  await expect(mapping).not.toContainText('→');
  await expect(relation.locator('title')).toHaveCount(0);
  await selfRelation.focus();
  await page.keyboard.press('Enter');
  await expect(selfRelation).toHaveAttribute('aria-pressed', 'true');
  await expect(relation).toHaveClass(/edge-muted/);
  await expect(selfRelation).toHaveCSS('outline-style', 'none');
  await expect(selfRelation.locator('.edge-line')).toHaveCSS('stroke-width', '2.7px');
  await expect(mapping.getByRole('cell')).toHaveText(['tenant_id', 'tenant_id', 'id', 'parent_id']);
  await expect(page.locator('.edge-active')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(mapping).toHaveCount(0);
  await expect(page.locator('.edge-active, .edge-muted')).toHaveCount(0);
  expect(await edgeOrder()).toEqual(initialOrder);
  expect(await controls.evaluate(nodes => nodes.every(node => node.isConnected))).toBe(true);
  await controls.dispose();

  // Sample the rendered curve backwards from its top-entry tangent, including loops with a long source lead.
  async function expectThreeQuarterCircle(relation) {
    const error = await relation.locator('.edge-line').evaluate(path => {
      const length = path.getTotalLength();
      const end = path.getPointAtLength(length);
      const box = path.getBBox();
      const radius = (box.x + box.width - end.x) / 2;
      const centerX = end.x + radius;
      const centerY = box.y + radius;
      const arcEnd = length - (end.y - centerY);
      let maxError = 0;
      for (let degrees = 0; degrees <= 270; degrees += 30) {
        const angle = degrees * Math.PI / 180;
        const point = path.getPointAtLength(arcEnd - radius * angle);
        const expectedX = centerX - radius * Math.cos(angle);
        const expectedY = centerY - radius * Math.sin(angle);
        maxError = Math.max(maxError, Math.hypot(point.x - expectedX, point.y - expectedY));
      }
      return maxError;
    });
    expect(error).toBeLessThan(0.5);
  }
  const categoryRelation = page.getByRole('button', { name: /^category → category · / });
  await expectThreeQuarterCircle(categoryRelation);
  await expectThreeQuarterCircle(selfRelation);
  await card.getByRole('button', { name: 'categoryの列を折りたたむ' }).click();
  await expectThreeQuarterCircle(categoryRelation);
  await page.getByRole('button', { name: 'entryの列を折りたたむ' }).click();
  await expectThreeQuarterCircle(selfRelation);
  await page.getByRole('button', { name: 'entryの列を展開する' }).click();
  await expectThreeQuarterCircle(selfRelation);
});

test('filters the table list and diagram by schema alongside subsystem and name', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({
    name: 'namespaces.sql', mimeType: 'application/sql',
    buffer: Buffer.from(`
      CREATE TABLE booking.rooms (id INTEGER PRIMARY KEY);
      CREATE TABLE service.rooms (id INTEGER PRIMARY KEY, booking_id INTEGER REFERENCES booking.rooms(id));
      CREATE TABLE service.requests (id INTEGER PRIMARY KEY);
      CREATE TABLE "Support.Ops".tasks (id INTEGER PRIMARY KEY);
      CREATE TABLE scratch (id INTEGER PRIMARY KEY);
      COMMENT ON TABLE booking.rooms IS '{"subsystem":"共通"}';
      COMMENT ON TABLE service.rooms IS '{"localName":"相談室","subsystem":"共通"}';
      COMMENT ON TABLE service.requests IS '{"subsystem":"申請"}';
    `),
  });
  const schema = page.getByRole('combobox', { name: 'スキーマ', exact: true });
  const selectedSubsystem = page.getByRole('group', { name: 'サブシステム', exact: true }).getByRole('button', { pressed: true });
  const titles = page.locator('.table-card .table-title');
  await expect(schema.locator('option')).toHaveText(['すべてのスキーマ', '"Support.Ops"', 'booking', 'public', 'service']);
  await expect(selectedSubsystem).toHaveText('共通');
  await expect(page.locator('.edge-line')).toHaveCount(1);

  await schema.selectOption('service');
  await expect(selectedSubsystem).toHaveText('共通');
  await expect(titles).toHaveText(['相談室']);
  await expect(page.locator('.edge-line')).toHaveCount(0);
  await page.getByRole('button', { name: 'すべて', exact: true }).click();
  await expect(titles).toHaveText(['相談室', 'requests']);
  await page.getByRole('searchbox').fill('相談室');
  await expect(page.locator('.table-entry')).toHaveText(['相談室']);
  await page.getByRole('searchbox').fill('service.rooms');
  await expect(page.locator('.table-entry')).toHaveText(['相談室']);
  await page.getByRole('searchbox').clear();

  await schema.selectOption('"Support.Ops"');
  await expect(titles).toHaveText(['tasks']);
  await schema.selectOption('public');
  await expect(titles).toHaveText(['scratch']);
  await schema.selectOption('');
  await expect(titles).toHaveCount(5);

  await page.locator('input[type=file]').setInputFiles({
    name: 'single.sql', mimeType: 'application/sql',
    buffer: Buffer.from('CREATE TABLE example (id INTEGER PRIMARY KEY);'),
  });
  await expect(schema).toBeHidden();
  await expect(titles).toHaveText(['example']);
});

base('defaults to English and restores settings and dragged tables in a reopened browser context', async ({ browser, baseURL }) => {
  const original = await browser.newContext({ baseURL });
  const page = await original.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: viewerTitle })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open repository on GitHub' })).toHaveAttribute('href', 'https://github.com/mk3008/ddl-review-sdk');
  await expect(page.getByRole('button', { name: 'Reset table layout' })).toBeDisabled();
  await page.locator('.viewer-settings summary').click();
  const language = page.getByRole('combobox', { name: 'Language' });
  await expect(language).toHaveValue('en');
  await page.getByRole('button', { name: 'Physical name', exact: true }).click();
  await page.getByRole('checkbox', { name: 'References outside scope' }).uncheck();
  const captions = page.getByRole('checkbox', { name: 'Cardinality captions', exact: true });
  await expect(captions).not.toBeChecked();
  await expect(page.locator('.edge-label:visible')).toHaveCount(0);
  await captions.check();
  await expect(page.locator('.edge-label:visible')).toHaveText(['1', '0..N']);
  await language.selectOption('ja');

  const card = p => p.locator('.table-card').filter({ has: p.getByRole('button', { name: 'rooms', exact: true }) });
  const position = p => card(p).evaluate(node => [node.style.left, node.style.top]);
  const before = await position(page);
  const box = await card(page).locator('.table-title').boundingBox();
  await page.mouse.move(box.x + 15, box.y + 12);
  await page.mouse.down();
  await page.mouse.move(box.x + 65, box.y + 52, { steps: 4 });
  await page.mouse.up();
  const dragged = await position(page);
  expect(dragged).not.toEqual(before);

  const storageState = await original.storageState();
  expect(JSON.stringify(storageState)).not.toContain('booking.rooms');
  await original.close();
  const reopened = await browser.newContext({ baseURL, storageState });
  try {
    const restored = await reopened.newPage();
    await restored.goto('/');
    expect(await position(restored)).toEqual(dragged);
    await restored.locator('.viewer-settings summary').click();
    await expect(restored.getByRole('combobox', { name: '言語' })).toHaveValue('ja');
    await expect(restored.getByRole('button', { name: '物理名', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(restored.getByRole('checkbox', { name: '範囲外の参照先' })).not.toBeChecked();
    const restoredCaptions = restored.getByRole('checkbox', { name: '多重度のキャプション', exact: true });
    await expect(restoredCaptions).toBeChecked();
    await expect(restored.locator('.edge-label:visible')).toHaveText(['1', '0..N']);
    await restoredCaptions.uncheck();
    await restored.getByRole('button', { name: 'テーブル配置を初期化' }).click();
    expect(await position(restored)).toEqual(before);
    await restored.reload();
    await expect(restored.locator('.edge-label:visible')).toHaveCount(0);
    await restored.locator('.viewer-settings summary').click();
    await expect(restoredCaptions).not.toBeChecked();
    expect(await position(restored)).toEqual(before);
    await expect(restored.getByRole('button', { name: 'テーブル配置を初期化' })).toBeDisabled();
  } finally {
    await reopened.close();
  }
});

test('keeps the same table in independent positions by subsystem across reloads', async ({ page }) => {
  await page.goto('/');
  const group = page.getByRole('group', { name: 'サブシステム', exact: true });
  const title = page.locator('.table-card .table-title[title="booking.reservations"]');
  const position = () => title.locator('../..').evaluate(node => [node.style.left, node.style.top]);
  const reset = page.getByRole('button', { name: 'テーブル配置を初期化' });
  async function move(by) {
    const before = await position();
    const { x, y } = await title.boundingBox();
    await page.mouse.move(x + 14, y + 10);
    await page.mouse.down();
    await page.mouse.move(x + 14 + by, y + 52, { steps: 4 });
    await page.mouse.up();
    const after = await position();
    expect(after).not.toEqual(before);
    return after;
  }
  await group.getByRole('button', { name: '予約', exact: true }).click();
  const first = await move(110);
  await group.getByRole('button', { name: '滞在サポート', exact: true }).click();
  await expect(reset).toBeDisabled();
  const second = await move(170);
  expect(second).not.toEqual(first);

  await page.reload();
  await group.getByRole('button', { name: '予約', exact: true }).click();
  expect(await position()).toEqual(first);
  await group.getByRole('button', { name: '滞在サポート', exact: true }).click();
  expect(await position()).toEqual(second);

  await page.getByRole('button', { name: 'すべて', exact: true }).click();
  await expect(reset).toBeDisabled();
  await page.getByRole('button', { name: 'サブシステム', exact: true }).click();
  expect(await position()).toEqual(second);
  await reset.click();
  await expect(reset).toBeDisabled();
  await group.getByRole('button', { name: '予約', exact: true }).click();
  expect(await position()).toEqual(first);
});

test('reports physical selections and reveals the same element from saved evidence', async ({ page }) => {
  const { fileURLToPath } = await import('node:url');
  await page.route('**/evidence-test', route => route.fulfill({ contentType: 'text/html',
    body: '<div id="sdk" style="height:600px"></div><link rel="stylesheet" href="/sdk.css"><script type="module" src="/host.js"></script>',
  }));
  await page.route('**/host.js', route => route.fulfill({ contentType: 'application/javascript', body: `
    import { createDdlReviewViewer } from '/sdk.js';
    window.events = [];
    window.viewer = createDdlReviewViewer(document.querySelector('#sdk'), {
      embedded: true, onSelectionChange(ref) { events.push(ref); }
    });
    viewer.setDDL({sql:
      "CREATE TABLE domains.customer (id INTEGER PRIMARY KEY); " +
      "CREATE TABLE sales.orders (customer_id INTEGER REFERENCES domains.customer(id));"});
  ` }));
  for (const [url, file] of [['sdk.js', 'index.js'], ['sdk.css', 'style.css']]) {
    await page.route('**/' + url, route => route.fulfill({ path: fileURLToPath(new URL('../dist-sdk/' + file, import.meta.url)) }));
  }
  await page.goto('/evidence-test');
  await page.locator('.table-title', { hasText: 'orders' }).click();
  expect(await page.evaluate(() => events.at(-1))).toEqual({ type: 'table', table: 'sales.orders' });
  await page.locator('.column', { hasText: 'customer_id' }).click();
  const column = await page.evaluate(() => events.at(-1));
  expect(column).toEqual({ type: 'column', table: 'sales.orders', column: 'customer_id' });
  await page.locator('[data-edge]').press('Enter');
  const edge = await page.evaluate(() => events.at(-1));
  expect(edge).toEqual({ type: 'foreignKey', table: 'sales.orders', columns: ['customer_id'],
    targetTable: 'domains.customer', targetColumns: ['id'] });
  await page.locator('select[id$="-schema"]').selectOption('domains');
  expect(await page.evaluate(() => events.at(-1))).toBeNull();
  expect(await page.evaluate(ref => viewer.highlightEvidence(ref), edge)).toBe(true);
  await expect(page.locator('[data-edge][aria-pressed=true]')).toHaveCount(1);
  expect(await page.evaluate(ref => viewer.highlightEvidence(ref), edge)).toBe(true);
  await expect(page.locator('[data-edge][aria-pressed=true]')).toHaveCount(1);
  await page.getByRole('button', { name: 'ordersの列を折りたたむ' }).click();
  expect(await page.evaluate(ref => viewer.highlightEvidence(ref), column)).toBe(true);
  await expect(page.locator('.column.highlighted')).toHaveText(/customer_id/);
  await page.evaluate(() => viewer.setDDL({ sql: 'CREATE TABLE sales.orders (id int);' }));
  expect(await page.evaluate(ref => viewer.highlightEvidence(ref), edge)).toBe(false);
  expect(await page.evaluate(ref => viewer.highlightEvidence(ref), column)).toBe(false);
  expect(await page.evaluate(() => events.at(-1))).toBeNull();
});

test('the standalone sample draws the exact paths and card positions published by the engine', async ({ page }) => {
  // The package export is loaded in Node, where browser globals are unavailable.
  const { parseSchema, layoutDiagram } = await import('ddl-review-sdk/engine');
  const sql = `CREATE TABLE plant (site int, id int, parent int, PRIMARY KEY (site, id),
    FOREIGN KEY (site, parent) REFERENCES plant(site, id));
    CREATE TABLE sample (site int, plant_id int, FOREIGN KEY (site, plant_id) REFERENCES plant(site, id));`;
  const model = parseSchema(sql);
  const diagram = layoutDiagram(model);
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({ name: 'plants.sql', mimeType: 'application/sql', buffer: Buffer.from(sql) });
  await expect(page.locator('.table-card')).toHaveCount(2);
  const cards = await page.locator('.table-card').evaluateAll(nodes => nodes.map(card =>
    [card.dataset.table, parseFloat(card.style.left), parseFloat(card.style.top)]));
  expect(cards).toEqual([...diagram.nodes].map(([id, node]) => [id, node.x, node.y]));
  for (const edge of model.edges) {
    const drawn = page.locator('[data-edge="' + edge.id + '"]');
    const route = diagram.route(edge.id);
    await expect(drawn.locator('.edge-line')).toHaveAttribute('d', route.d);
    expect(await drawn.locator('.edge-label').evaluateAll(labels => labels.map(label =>
      [Number(label.getAttribute('x')), Number(label.getAttribute('y'))]))).toEqual(route.labels);
  }
});
