import { expect, test } from '@playwright/test';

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
  await page.getByRole('combobox', { name: 'サブシステム' }).selectOption('滞在サポート');
  await expect(page.locator('.table-card')).toHaveCount(3);
  await expect(page.locator('.table-card.boundary')).toHaveCount(1);
  const boundary = page.getByRole('button', { name: '範囲外の参照先' });
  await expect(boundary.locator('.lucide-layers-2')).toBeVisible();
  await boundary.click();
  await expect(boundary).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.table-card')).toHaveCount(2);
  await boundary.click();
  await page.getByRole('button', { name: '物理名' }).click();
  await page.getByRole('searchbox').fill('滞在中の依頼');
  await expect(page.locator('.table-entry')).toHaveText('requests');
  await page.getByRole('searchbox').fill('service.requests');
  await expect(page.locator('.table-entry')).toHaveCount(1);
  await page.locator('.table-card .column').filter({ hasText: 'reservation_id' }).click();
  await expect(page.locator('.popover')).toContainText('この依頼を受けた元の宿泊予約。');
  await expect(page.locator('.popover strong')).toHaveText('reservation_id');
  await expect(page.locator('.popover .secondary-name')).toHaveText('宿泊予約ID');
  await expect(page.locator('.edge-active .edge-label')).toHaveText(['0..N', '1']);
  const [bubble, target] = await Promise.all([
    page.locator('.popover').boundingBox(),
    page.locator('.table-card.boundary').boundingBox(),
  ]);
  expect(bubble.x >= target.x + target.width || target.x >= bubble.x + bubble.width ||
    bubble.y >= target.y + target.height || target.y >= bubble.y + bubble.height).toBe(true);
  await page.getByRole('button', { name: /コメント ·/ }).click();
  await expect(page.getByRole('dialog')).toContainText('COMMENT ON COLUMN service.requests.reservation_id');
  await page.getByRole('button', { name: '閉じる', exact: true }).click();
  const before = await page.locator('.edge-active .edge-line').getAttribute('d');
  await page.getByRole('button', { name: 'requestsの列を折りたたむ' }).click();
  await expect(page.getByRole('button', { name: 'requestsの列を展開する' })).toBeVisible();
  await expect(page.locator('.table-sample').filter({ hasText: '追加のタオル' })).toBeVisible();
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

test('fits a compact display without overflowing the page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto('/');
  await page.getByRole('button', { name: 'すべて', exact: true }).click();
  await page.getByRole('button', { name: '全体表示' }).click();
  await expect(page.locator('.table-card')).toHaveCount(4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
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
      const viewer = createDdlReviewViewer(document.querySelector('#sdk'), {openFile:false});
      viewer.setDDL({sql:'CREATE TABLE entries (id int PRIMARY KEY);', sourceName:'db/schema.sql'});
      document.body.addEventListener('click', event => {
        if (event.target.id === 'unmount') viewer.destroy();
      });
      document.body.insertAdjacentHTML('beforeend','<button id="unmount">Unmount</button>');`,
  }));
  for (const [url, file] of [['sdk.js', 'index.js'], ['sdk.css', 'style.css']]) {
    await page.route('**/' + url, route => route.fulfill({ path: fileURLToPath(new URL(file, bundleDirectory)) }));
  }
  await page.goto('/embedded');
  await expect(page.getByRole('button', { name: 'ファイルを開く' })).toHaveCount(0);
  await expect(page.locator('.source-name')).toHaveText('db/schema.sql');
  await expect(page.locator('.table-title')).toHaveText('entries');
  await page.getByRole('button', { name: 'Unmount' }).click();
  await expect(page.locator('.table-title')).toHaveCount(0);
});
