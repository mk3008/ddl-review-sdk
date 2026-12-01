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

const preview = page => page.getByRole('switch', { name: 'Preview suggestions', exact: true });
const subsystem = page => page.getByRole('combobox', { name: 'Subsystem', exact: true });
const card = (page, name) => page.locator('.table-card').filter({
  has: page.getByRole('button', { name, exact: true }),
});

async function choose(subsystemSelect, name) {
  const option = subsystemSelect.getByRole('option', { name });
  const value = await option.evaluate(node => node.value);
  await subsystemSelect.selectOption(value);
  return value;
}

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
  const group = subsystem(page);
  await choose(group, /^Orders/);
  const currentGroup = await group.inputValue();
  await expect(preview(page)).not.toBeChecked();
  await expect(page.locator('.world-state')).toHaveText('Current');
  await expect(page.locator('.table-entry')).toHaveText(['Purchase']);
  await expect(card(page, 'purchase_line')).toHaveClass(/boundary/);

  await page.getByRole('button', { name: 'Zoom out' }).click();
  const before = await graphPosition(page);
  await preview(page).focus();
  await page.keyboard.press('Space');
  await expect(preview(page)).toBeChecked();
  await expect(page.locator('.world-state')).toHaveText('Proposed');
  await expect(group).toHaveValue(currentGroup);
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
  await expect(group).toHaveValue(currentGroup);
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

test('compares the public example from the diagram on mobile with the drawer closed', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?example=subsystems');
  const drawer = page.getByRole('dialog', { name: 'Table list' });
  await expect(drawer).toBeHidden();
  await expect(preview(page)).toBeVisible();
  await expect(preview(page)).not.toBeChecked();
  await page.getByRole('button', { name: 'Open table menu' }).click();
  const section = await choose(subsystem(page), /受注/);
  if (await drawer.isVisible()) await drawer.getByRole('button', { name: 'Close table menu' }).click();
  await preview(page).click();
  await expect(drawer).toBeHidden();
  await expect(card(page, '受注明細')).not.toHaveClass(/boundary/);
  await preview(page).click();
  await expect(card(page, '受注明細')).toHaveClass(/boundary/);
  await page.getByRole('button', { name: 'Open table menu' }).click();
  await expect(subsystem(page)).toHaveValue(section);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('previews a split of an existing subsystem and compares a subgroup with its original parent', async ({ page }) => {
  await page.goto('/?example=split');
  const group = subsystem(page);
  const summary = page.locator('.comparison-summary');
  const tags = page.locator('.table-card header .membership-tag');
  const editor = page.getByRole('textbox', { name: 'DDL', exact: true });
  await page.getByRole('button', { name: 'Show DDL' }).click();
  const original = await editor.inputValue();
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();

  await expect(preview(page)).not.toBeChecked();
  await expect(group.getByRole('option')).toHaveText(['販売']);
  await expect(tags).toHaveText(['販売', '販売', '販売', '販売']);
  const parent = await group.inputValue();
  await preview(page).click();
  await expect(group).toHaveValue(parent);
  await expect(group.getByRole('option')).toHaveCount(3);
  await expect(group.getByRole('option', { name: /販売.*請求.*proposed/ })).toHaveCount(1);
  await expect(summary).toContainText('2 proposed subgroups');
  await expect(page.locator('.table-entry')).toHaveCount(4);
  for (const [table, family] of [['受注', '受注'], ['受注明細', '受注'], ['請求', '請求'], ['請求明細', '請求']]) {
    await expect(card(page, table).locator('.membership-tag')).toContainText(family);
  }
  await expect(page.locator('g[data-proposal-edge="crossing"]')).toHaveCount(1);
  await card(page, '請求明細').getByRole('button', { name: '請求明細', exact: true }).click();
  const evidence = page.locator('.popover .proposal-evidence');
  await expect(evidence).toContainText('販売');
  await expect(evidence.getByRole('listitem')).toHaveText(/請求明細.*請求ID.*請求/);
  await page.getByRole('button', { name: 'Close details' }).click();

  const child = await choose(group, /販売.*受注.*proposed/);
  await expect(page.locator('.table-entry')).toHaveCount(2);
  await expect(page.locator('.table-entry', { hasText: /^受注$/ })).toBeVisible();
  await expect(page.locator('.table-entry', { hasText: /^受注明細$/ })).toBeVisible();

  // On a phone the same switch remains accessible with the table drawer closed.
  await page.setViewportSize({ width: 390, height: 844 });
  const drawer = page.getByRole('dialog', { name: 'Table list' });
  await expect(drawer).toBeHidden();
  await preview(page).click();
  await expect(summary).toHaveText('販売 · 4 tables');
  await expect(tags).toHaveText(['販売', '販売', '販売', '販売']);
  await page.getByRole('button', { name: 'Open table menu' }).click();
  await expect(group).toHaveValue(parent);
  await expect(group.getByRole('option')).toHaveText(['販売']);
  await drawer.getByRole('button', { name: 'Close table menu' }).click();

  await preview(page).click();
  await expect(page.locator('.table-card:not(.boundary)')).toHaveCount(2);
  await page.getByRole('button', { name: 'Open table menu' }).click();
  await expect(group).toHaveValue(child);
  await drawer.getByRole('button', { name: 'Close table menu' }).click();
  await page.getByRole('button', { name: 'Show DDL' }).click();
  await expect(editor).toHaveValue(original);
});

test('retains a proposed-only family when viewing its empty current membership', async ({ page }) => {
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
  if (!(await preview(page).isChecked())) await preview(page).click();
  await page.getByRole('button', { name: 'Subsystem', exact: true }).click();
  const group = subsystem(page);
  await choose(group, /notebook/);
  await expect(group.getByRole('option', { name: /Orders|Shipping/ })).toHaveCount(0);
  const family = await group.inputValue();
  await expect(page.locator('.table-entry')).toHaveText(['notebook', 'note']);
  await preview(page).click();
  await expect(group).toHaveValue(family);
  await expect(page.locator('.table-entry, .table-card')).toHaveCount(0);
  await preview(page).click();
  await expect(group).toHaveValue(family);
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
  await choose(subsystem(page), /Warehouse/);
  const warehouse = await subsystem(page).inputValue();
  await page.locator('.viewer-settings summary').click();
  await page.getByRole('checkbox', { name: 'References outside scope' }).uncheck();
  await page.locator('.viewer-settings summary').click();
  await expect(page.locator('.table-title')).toHaveText(['bin']);
  await preview(page).click();
  await expect(subsystem(page)).toHaveValue(warehouse);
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
