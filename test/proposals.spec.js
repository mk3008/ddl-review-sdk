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

const toggle = page => page.getByRole('button', { name: 'Subsystem suggestions', exact: true });
const choice = (page, name) => page.locator('.proposal-options').getByRole('button', { name: new RegExp(name) });

async function graphPosition(page) {
  return page.locator('.graph-stage').evaluate(stage => ({
    transform: stage.style.transform,
    tables: Object.fromEntries([...stage.querySelectorAll('.table-card')].map(card =>
      [card.dataset.table, [card.style.left, card.style.top]])),
  }));
}

test('reviews candidate membership and FK evidence in place without editing the DDL', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await loadDDL(page);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  const purchase = page.locator('.table-card').getByRole('button', { name: 'Purchase', exact: true });
  const header = await purchase.boundingBox();
  await page.mouse.move(header.x + 10, header.y + 8);
  await page.mouse.down();
  await page.mouse.move(header.x + 28, header.y + 29, { steps: 3 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Zoom out' }).click();
  const initial = await graphPosition(page);

  await toggle(page).click();
  await choice(page, 'Orders').click();
  const tags = page.locator('.proposal-tag');
  await expect(tags.filter({ hasText: 'Declared' })).toHaveCount(2);
  await expect(tags.filter({ hasText: 'Suggested' })).toHaveCount(2);
  await expect(tags.filter({ hasText: 'Undecided' })).toHaveCount(1);
  await expect(choice(page, 'Orders')).toContainText('2');
  await expect(choice(page, 'Shipping')).toContainText('2');
  await expect(choice(page, 'Undecided')).toContainText('1');
  await expect(page.locator('[data-proposal-edge="internal"]')).toHaveCount(1);
  await expect(page.locator('[data-proposal-edge="crossing"]')).toHaveCount(1);
  await expect(page.locator('[data-proposal-edge="other"]')).toHaveCount(2);
  expect(await graphPosition(page)).toEqual(initial);

  await page.locator('.table-card').getByRole('button', { name: 'purchase_line', exact: true }).click();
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
  const crossing = page.locator('g[data-proposal-edge="crossing"]');
  await crossing.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.relation-popover')).toContainText(/boundar/i);
  await expect(page.getByRole('table', { name: 'Column mapping' }).getByRole('cell')).toHaveText(['id', 'product_id']);
  await choice(page, 'Shipping').click();
  await expect(page.locator('.relation-popover, .edge-active')).toHaveCount(0);
  await expect(page.locator('[data-proposal-edge="internal"]')).toHaveAccessibleName(/Shipment.*shipment_line/);
  expect(await graphPosition(page)).toEqual(initial);
  await choice(page, 'Undecided').click();
  await expect(page.locator('[data-proposal-edge="crossing"]')).toHaveCount(2);
  await page.locator('.table-card').getByRole('button', { name: 'product', exact: true }).click();
  await expect(evidence).toContainText('purchase_line');
  await expect(evidence).toContainText('shipment_line');
  await toggle(page).click();
  await expect(page.locator('[data-proposal-edge]')).toHaveCount(0);
  await expect(page.locator('.proposal-tag')).toHaveCount(0);
  expect(await graphPosition(page)).toEqual(initial);

  await page.getByRole('button', { name: 'Show DDL' }).click();
  await expect(page.getByRole('textbox', { name: 'DDL', exact: true })).toHaveValue(ddl);
});

test('selects candidates from the mobile drawer and reopens it from the diagram', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await loadDDL(page);
  const drawer = page.getByRole('dialog', { name: 'Table list' });
  await page.getByRole('button', { name: 'Open table menu' }).click();
  await toggle(page).click();
  await choice(page, 'Shipping').click();
  await expect(drawer).toBeHidden();
  const current = page.locator('.proposal-current');
  await expect(current).toContainText('Shipping');
  const before = await graphPosition(page);
  await current.click();
  await expect(drawer).toBeVisible();
  await choice(page, 'Undecided').click();
  await expect(drawer).toBeHidden();
  await expect(current).toContainText('Undecided');
  expect(await graphPosition(page)).toEqual(before);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('recomputes suggestions for a replacement unlabelled schema', async ({ page }) => {
  await page.goto('/');
  await loadDDL(page);
  await toggle(page).click();
  await expect(choice(page, 'Orders')).toBeVisible();
  await loadDDL(page, `
    CREATE TABLE notebook (id integer PRIMARY KEY);
    CREATE TABLE note (notebook_id integer REFERENCES notebook(id), num integer, PRIMARY KEY (notebook_id, num));
    CREATE TABLE orphan (id integer PRIMARY KEY);
  `);
  await expect(page.locator('.table-title')).toHaveCount(3);
  if (!await page.locator('.proposal-options').isVisible()) await toggle(page).click();
  await expect(choice(page, 'Orders')).toHaveCount(0);
  await expect(choice(page, 'Shipping')).toHaveCount(0);
  await expect(choice(page, 'note')).toContainText('2');
  await expect(choice(page, 'Undecided')).toContainText('1');
});

test('temporarily expands a subsystem view in place and respects the schema filter', async ({ page }) => {
  await page.goto('/');
  await loadDDL(page, ddl + `
    CREATE SCHEMA stock;
    CREATE TABLE stock.bin (id integer PRIMARY KEY);
    COMMENT ON TABLE stock.bin IS '{"subsystem":"Warehouse"}';
    CREATE TABLE stock.bin_item (bin_id integer REFERENCES stock.bin(id), num integer, PRIMARY KEY (bin_id, num));
  `);
  const subsystem = page.getByRole('combobox', { name: 'Subsystem', exact: true });
  await subsystem.selectOption('Shipping');
  await expect(page.locator('.table-card')).toHaveCount(2);
  await page.getByRole('button', { name: 'Zoom out' }).click();
  const before = await graphPosition(page);

  await toggle(page).click();
  await expect(page.locator('.table-card')).toHaveCount(7);
  const during = await graphPosition(page);
  expect(during.transform).toEqual(before.transform);
  for (const [id, coordinates] of Object.entries(before.tables)) expect(during.tables[id]).toEqual(coordinates);
  await choice(page, 'Orders').click();
  await toggle(page).click();
  await expect(subsystem).toHaveValue('Shipping');
  expect(await graphPosition(page)).toEqual(before);

  await toggle(page).click();
  await page.getByRole('combobox', { name: 'Schema', exact: true }).selectOption('stock');
  await expect(choice(page, 'Orders')).toHaveCount(0);
  await expect(choice(page, 'Shipping')).toHaveCount(0);
  await expect(choice(page, 'Warehouse')).toContainText('2');
  await expect(page.locator('.table-card')).toHaveCount(2);
  await expect(page.locator('.proposal-tag')).toHaveCount(2);
});
