import { expect, test } from '@playwright/test';

const ddl = `
CREATE TABLE purchase (id integer PRIMARY KEY);
COMMENT ON TABLE purchase IS '{"subsystem":"Orders","localName":"Purchase"}';
CREATE TABLE shipment (id integer PRIMARY KEY);
COMMENT ON TABLE shipment IS '{"subsystem":"Shipping","localName":"Shipment"}';
CREATE TABLE product (id integer PRIMARY KEY);
CREATE TABLE purchase_line (
  purchase_id integer REFERENCES purchase(id), line_no integer,
  product_id integer REFERENCES product(id), PRIMARY KEY (purchase_id, line_no)
);
COMMENT ON COLUMN purchase_line.purchase_id IS '{"localName":"Purchase key"}';
CREATE TABLE shipment_line (
  shipment_id integer REFERENCES shipment(id), line_no integer,
  product_id integer REFERENCES product(id), PRIMARY KEY (shipment_id, line_no)
);`;

async function loadDDL(page, sql = ddl) {
  await page.locator('input[type=file]').setInputFiles({
    name: 'schema.sql', mimeType: 'application/sql', buffer: Buffer.from(sql),
  });
  await expect(page.locator('.source-name')).toHaveText('schema.sql');
}

const preview = page => page.getByRole('switch', { name: 'Subsystem proposals', exact: true });
const subsystem = page => page.getByRole('group', { name: 'Subsystem', exact: true });
const row = (page, name) => subsystem(page).getByRole('button').filter({
  has: page.getByText(name, { exact: true }),
});
const card = (page, name) => page.locator('.table-card').filter({
  has: page.getByRole('button', { name, exact: true }),
});

async function graphPosition(page) {
  return page.locator('.graph-stage').evaluate(stage => ({
    transform: stage.style.transform,
    tables: Object.fromEntries([...stage.querySelectorAll('.table-card')].map(card =>
      [card.dataset.table, [card.style.left, card.style.top]])),
  }));
}

test('switches the membership of one subsystem and explains the change without editing DDL', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await loadDDL(page);
  const orders = row(page, 'Orders');
  await orders.click();
  await expect(preview(page)).not.toBeChecked();
  await expect(subsystem(page).locator('.subsystem-status')).toHaveCount(0);
  await expect(page.locator('.table-entry')).toHaveText(['Purchase']);
  await expect(card(page, 'purchase_line')).toHaveClass(/boundary/);

  await page.getByRole('button', { name: 'Zoom out' }).click();
  const before = await graphPosition(page);
  await preview(page).focus();
  await page.keyboard.press('Space');
  await expect(preview(page)).toBeChecked();
  await expect(orders).toHaveAttribute('aria-pressed', 'true');
  await expect(orders.locator('.subsystem-status')).toHaveText('Changed');
  await expect(row(page, 'Undecided').locator('.subsystem-status')).toHaveCount(0);
  await expect(page.locator('.table-entry')).toHaveText(['Purchase', 'purchase_line']);
  await expect(card(page, 'purchase_line')).not.toHaveClass(/boundary/);
  await expect(card(page, 'product')).toHaveClass(/boundary/);
  const during = await graphPosition(page);
  expect(during.transform).toBe(before.transform);
  for (const [id, position] of Object.entries(before.tables)) expect(during.tables[id]).toEqual(position);

  await card(page, 'purchase_line').getByRole('button', { name: 'purchase_line', exact: true }).click();
  const evidence = page.locator('.popover .proposal-evidence');
  await expect(evidence).toContainText('Purchase key');
  await expect(evidence).toContainText(/primary key/i);
  await page.locator('.viewer-settings summary').click();
  await page.getByRole('button', { name: 'Physical name', exact: true }).click();
  await expect(evidence).toContainText('purchase_id');
  await expect(evidence).not.toContainText('Purchase key');
  await page.getByRole('button', { name: 'Local name', exact: true }).click();
  await page.locator('.viewer-settings summary').click();
  await page.getByRole('button', { name: 'Close details' }).click();

  await expect(page.locator('g[data-proposal-edge="internal"]')).toHaveCount(1);
  const crossing = page.locator('g[data-proposal-edge="crossing"]');
  await crossing.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.relation-popover')).toContainText(/boundar/i);
  await expect(page.getByRole('table', { name: 'Column mapping' }).getByRole('cell')).toHaveText(['id', 'product_id']);
  await preview(page).click();
  await expect(page.locator('.relation-popover, .edge-active')).toHaveCount(0);
  await expect(orders).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.table-entry')).toHaveText(['Purchase']);
  await expect(card(page, 'product')).toHaveCount(0);
  expect(await graphPosition(page)).toEqual(before);

  await page.getByRole('button', { name: 'Show DDL' }).click();
  await expect(page.getByRole('textbox', { name: 'DDL', exact: true })).toHaveValue(ddl);
});

test('shows declared and proposed membership for every table in the same All view', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await loadDDL(page);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  const purchase = card(page, 'Purchase').getByRole('button', { name: 'Purchase', exact: true });
  const header = await purchase.boundingBox();
  await page.mouse.move(header.x + 10, header.y + 8);
  await page.mouse.down();
  await page.mouse.move(header.x + 28, header.y + 29, { steps: 3 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Zoom out' }).click();
  const before = await graphPosition(page);
  const tags = page.locator('.table-card header .membership-tag');
  await expect(tags.filter({ hasText: 'Unassigned' })).toHaveCount(3);
  await preview(page).click();
  await expect(tags.filter({ hasText: 'Orders' })).toHaveCount(2);
  await expect(tags.filter({ hasText: 'Shipping' })).toHaveCount(2);
  await expect(card(page, 'product').locator('.membership-tag')).toContainText('Undecided');
  await expect(page.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(await graphPosition(page)).toEqual(before);
  await card(page, 'product').getByRole('button', { name: 'product', exact: true }).click();
  const evidence = page.locator('.popover .proposal-evidence');
  await expect(evidence).toContainText('purchase_line');
  await expect(evidence).toContainText('shipment_line');
  await preview(page).click();
  await expect(tags.filter({ hasText: 'Unassigned' })).toHaveCount(3);
  await expect(evidence).toHaveCount(0);
  expect(await graphPosition(page)).toEqual(before);
});

test('switches the public example in the mobile drawer above the subsystem rows', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?example=subsystems');
  const drawer = page.getByRole('dialog', { name: 'Table list' });
  const open = page.getByRole('button', { name: 'Open table menu' });
  const close = drawer.getByRole('button', { name: 'Close table menu' });
  await expect(drawer).toBeHidden();
  await expect(preview(page)).toBeHidden();
  await open.click();
  const control = drawer.getByRole('switch', { name: 'Subsystem proposals' });
  await expect(control).not.toBeChecked();
  const toggleBox = await control.boundingBox();
  const listBox = await subsystem(page).boundingBox();
  expect(toggleBox.y + toggleBox.height).toBeLessThanOrEqual(listBox.y + 1);
  await control.click();
  await expect(drawer).toBeVisible();
  await expect(row(page, '受注').locator('.subsystem-status')).toHaveText('Changed');
  await row(page, '受注').click();
  if (await drawer.isVisible()) await close.click();
  await expect(card(page, '受注明細')).not.toHaveClass(/boundary/);
  await open.click();
  await control.click();
  await expect(row(page, '受注')).toHaveAttribute('aria-pressed', 'true');
  await close.click();
  await expect(card(page, '受注明細')).toHaveClass(/boundary/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('folds subsystem and table lists independently across desktop and mobile', async ({ page }) => {
  await page.goto('/?example=subsystems');
  const headingButton = name => page.getByRole('heading').getByRole('button', { name, exact: true });
  const subsystems = headingButton('Subsystems');
  const tables = headingButton('Tables');
  await expect(subsystems).toHaveAttribute('aria-expanded', 'true');
  await expect(tables).toHaveAttribute('aria-expanded', 'true');
  const subsystemPanel = page.locator('#' + await subsystems.getAttribute('aria-controls'));
  const tablePanel = page.locator('#' + await tables.getAttribute('aria-controls'));
  const search = tablePanel.getByRole('searchbox');
  const entries = tablePanel.locator('.table-entry');

  await preview(page).click();
  await row(page, '受注').click();
  await search.fill('明細');
  await expect(entries).toHaveText(['受注明細']);
  await entries.click();
  const initialGraph = await graphPosition(page);
  await subsystems.press('Enter');
  await expect(subsystemPanel).toBeHidden();
  await expect(subsystems).toHaveAttribute('aria-expanded', 'false');
  await expect(preview(page)).toBeChecked();
  await expect(search).toHaveValue('明細');
  await tables.press('Space');
  await expect(tablePanel).toBeHidden();
  await expect(tables).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await expect(page.locator('.popover strong')).toHaveText('受注明細');
  expect(await graphPosition(page)).toEqual(initialGraph);

  await subsystems.click();
  await expect(row(page, '受注')).toHaveAttribute('aria-pressed', 'true');
  await expect(tablePanel).toBeHidden();
  await tables.click();
  await expect(search).toHaveValue('明細');
  await expect(entries).toHaveAttribute('aria-current', 'true');

  await page.setViewportSize({ width: 390, height: 844 });
  const open = page.getByRole('button', { name: 'Open table menu' });
  const drawer = page.getByRole('dialog', { name: 'Table list' });
  await open.click();
  await subsystems.click();
  await drawer.getByRole('button', { name: 'Close table menu' }).click();
  await open.click();
  await expect(subsystemPanel).toBeHidden();
  await expect(entries).toBeVisible();
  await tables.click();
  await page.reload();
  await open.click();
  await expect(subsystems).toHaveAttribute('aria-expanded', 'false');
  await expect(tables).toHaveAttribute('aria-expanded', 'false');
  await tables.click();
  await expect(search).toBeVisible();
  await expect(subsystemPanel).toBeHidden();
});

test('shows the two resulting subsystems of a split and preserves the original DDL', async ({ page }) => {
  await page.goto('/?example=split');
  const group = subsystem(page);
  const tags = page.locator('.table-card header .membership-tag');
  const editor = page.getByRole('textbox', { name: 'DDL', exact: true });
  await page.getByRole('button', { name: 'Show DDL' }).click();
  const original = await editor.inputValue();
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();

  await expect(group.locator('.subsystem-name')).toHaveText(['販売']);
  await expect(tags).toHaveText(['販売', '販売', '販売', '販売']);
  await preview(page).click();
  await expect(group.getByRole('button')).toHaveCount(2);
  await expect(row(page, '販売')).toHaveCount(0);
  await expect(row(page, '請求').locator('.subsystem-status')).toHaveText('New');
  await expect(row(page, '受注').locator('.subsystem-status')).toHaveText('New');
  await row(page, '請求').click();
  await expect(page.locator('.table-entry')).toHaveText(['請求', '請求明細']);
  await expect(page.locator('g[data-proposal-edge="crossing"]')).toHaveCount(1);
  await card(page, '請求明細').getByRole('button', { name: '請求明細', exact: true }).click();
  const evidence = page.locator('.popover .proposal-evidence');
  await expect(evidence).toContainText('販売');
  await expect(evidence.getByRole('listitem')).toHaveText(/請求明細.*請求ID.*請求/);
  await page.getByRole('button', { name: 'Close details' }).click();

  const orders = row(page, '受注');
  await orders.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.table-entry')).toHaveText(['受注', '受注明細']);
  await preview(page).click();
  await expect(group.locator('.subsystem-name')).toHaveText(['販売']);
  await expect(row(page, '販売')).toHaveAttribute('aria-pressed', 'true');
  await expect(tags).toHaveText(['販売', '販売', '販売', '販売']);
  await preview(page).click();
  await expect(orders).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.table-card:not(.boundary)')).toHaveCount(2);
  await page.getByRole('button', { name: 'Show DDL' }).click();
  await expect(editor).toHaveValue(original);
});

test('lists the resulting groups after a split, a transfer and a merge', async ({ page }) => {
  await page.goto('/?example=proposals');
  const group = subsystem(page);
  await expect(group.getByRole('button')).toHaveCount(6);
  await expect(group.locator('.subsystem-status')).toHaveCount(0);
  await expect(row(page, '販売')).toBeVisible();
  await expect(row(page, '出荷明細管理')).toBeVisible();
  await preview(page).click();
  await expect(group.getByRole('button')).toHaveCount(6);
  await expect(row(page, '販売')).toHaveCount(0);
  await expect(row(page, '出荷明細管理')).toHaveCount(0);
  for (const [name, status] of [
    ['受注', 'New'], ['請求', 'New'], ['入荷', 'Changed'],
    ['在庫', 'Changed'], ['出荷', 'Changed'], ['商品', 'Unchanged'],
  ]) {
    await expect(row(page, name).locator('.subsystem-status')).toHaveText(status);
  }
  for (const [name, members] of [
    ['入荷', ['入荷', '入荷明細']], ['在庫', ['在庫']], ['出荷', ['出荷', '出荷明細']],
  ]) {
    await row(page, name).click();
    await expect(page.locator('.table-entry')).toHaveText(members);
  }
  await preview(page).click();
  await expect(row(page, '出荷明細管理')).toBeVisible();
  await row(page, '出荷').click();
  await expect(page.locator('.table-entry')).toHaveText(['出荷']);
});

test('lists an inferred family only in the proposed view when loading different DDL', async ({ page }) => {
  await page.goto('/');
  await loadDDL(page);
  await preview(page).click();
  await loadDDL(page, `
    CREATE TABLE notebook (id integer PRIMARY KEY);
    CREATE TABLE note (notebook_id integer REFERENCES notebook(id), num integer, PRIMARY KEY (notebook_id, num));
    CREATE TABLE orphan (id integer PRIMARY KEY);
  `);
  await expect(page.locator('.table-title')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await preview(page).click();
  await page.getByRole('button', { name: 'Subsystem', exact: true }).click();
  const group = subsystem(page);
  const family = row(page, 'notebook');
  await family.click();
  await expect(group.getByRole('button', { name: /Orders|Shipping/ })).toHaveCount(0);
  await expect(family.locator('.subsystem-status')).toHaveText('New');
  await expect(page.locator('.table-entry')).toHaveText(['notebook', 'note']);
  await preview(page).click();
  await expect(family).toHaveCount(0);
  await expect(group.locator('.subsystem-name')).toHaveText(['Unassigned']);
  await expect(page.locator('.table-entry')).toHaveCount(3);
  await preview(page).click();
  await expect(family).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.table-entry')).toHaveText(['notebook', 'note']);
});

test('honors schema, external-reference and name filters in both views', async ({ page }) => {
  await page.goto('/');
  await loadDDL(page, ddl + `
    CREATE SCHEMA stock;
    CREATE TABLE stock.bin (id integer PRIMARY KEY);
    COMMENT ON TABLE stock.bin IS '{"subsystem":"Warehouse"}';
    CREATE TABLE stock.bin_item (bin_id integer REFERENCES stock.bin(id), num integer, PRIMARY KEY (bin_id, num));
  `);
  await page.getByRole('combobox', { name: 'Schema', exact: true }).selectOption('stock');
  await page.getByRole('button', { name: 'Subsystem', exact: true }).click();
  const warehouse = row(page, 'Warehouse');
  await warehouse.click();
  await page.locator('.viewer-settings summary').click();
  await page.getByRole('checkbox', { name: 'References outside scope' }).uncheck();
  await page.locator('.viewer-settings summary').click();
  await expect(page.locator('.table-title')).toHaveText(['bin']);
  await preview(page).click();
  await expect(warehouse).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.table-title')).toHaveText(['bin', 'bin_item']);
  await page.getByRole('searchbox').fill('item');
  await expect(page.locator('.table-entry')).toHaveText(['bin_item']);
  await preview(page).click();
  await expect(page.locator('.table-entry')).toHaveCount(0);
  await expect(page.locator('.table-title')).toHaveText(['bin']);
});

test('expands neighboring detail tables without overlap and restores each view on repeated switches', async ({ page }) => {
  await page.goto('/');
  const columns = Array.from({ length: 12 }, (_, i) => `detail_${i} text`).join(', ');
  const details = ['line_a', 'line_b'].map(table => `CREATE TABLE ${table} (
    sale_id integer REFERENCES sale(id), num integer, ${columns}, PRIMARY KEY(sale_id, num));`);
  await loadDDL(page, `CREATE TABLE sale (id integer PRIMARY KEY);
    COMMENT ON TABLE sale IS '{"subsystem":"Sales"}'; ${details.join(' ')}`);
  const before = await graphPosition(page);
  await preview(page).click();
  const a = await card(page, 'line_a').boundingBox();
  const b = await card(page, 'line_b').boundingBox();
  expect(a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1).toBe(true);
  const after = await graphPosition(page);
  await preview(page).click();
  expect(await graphPosition(page)).toEqual(before);
  await preview(page).click();
  expect(await graphPosition(page)).toEqual(after);
});
