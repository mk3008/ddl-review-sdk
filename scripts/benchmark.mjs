// Run after npm run build: node scripts/benchmark.mjs [baseline/dist-sdk] [candidate/dist-sdk]
// DDL_REVIEW_CHROMIUM overrides the browser, SAMPLES the rounds. MOBILE=1 emulates a phone (4× CPU throttle).
// ELEMENT_TIMING=1 also measures presentation of the first visible table title (n/a when none is visible).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const variants = process.argv.slice(2);
if (!variants.length) variants.push('dist-sdk');
const mobile = process.env.MOBILE === '1';
const viewport = mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 };
const samples = Number(process.env.SAMPLES ?? 9);
if (!Number.isInteger(samples) || samples < 1) throw new Error('SAMPLES must be a positive integer.');

const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="./style.css">
<style>body{margin:0}main{height:100vh}</style><main></main><script type="module">
import {createDdlReviewViewer} from './index.js';
window.makeViewer = () => createDdlReviewViewer(document.querySelector('main'), {embedded:true});
</script>`;

function fixture(topology) {
  const tables = 64;
  let edges = 0;
  function reference(target, required = false) {
    edges++;
    return `INTEGER${required ? ' NOT NULL' : ''} REFERENCES "entity_${target}" ("id")`;
  }
  const statements = [];
  for (let i = 0; i < tables; i++) {
    const group = i - i % 8;
    let parent = 'INTEGER';
    if (i % 8) parent = reference(group + Math.floor((i % 8 - 1) / 2), true);
    else if (i) parent = reference(i - 8);
    let related = 'INTEGER';
    if (i === 0) related = reference(0);
    if (topology === 'multiple-parents' && i >= 8 && i % 3 === 0) related = reference(Math.floor((i - 8) / 2));
    statements.push(`CREATE TABLE "entity_${i}" (
      "id" INTEGER PRIMARY KEY, "parent_id" ${parent}, "related_id" ${related},
      "label" TEXT NOT NULL, "description" TEXT, "status" TEXT NOT NULL DEFAULT 'open',
      "quantity" INTEGER NOT NULL DEFAULT 0, "created_at" TEXT NOT NULL
    );`);
  }
  return { sql: statements.join('\n'), tables, columns: tables * 8, edges };
}

// Runs in a new browser page with the SDK and stylesheet loaded, as in an embedded viewer.
// The second animation frame includes the first opportunity to paint after setDDL.
async function measure({ sql, tables, columns, edges, elementTiming }) {
  const viewer = window.makeViewer();
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  await document.fonts.ready;
  await frame();
  await frame();
  const start = performance.now();
  viewer.setDDL({ sql, dialect: 'sqlite' });
  const parsedAndRendered = performance.now();
  let observer;
  const entries = [];
  if (elementTiming) {
    observer = new PerformanceObserver(list => entries.push(...list.getEntries()));
    observer.observe({ type: 'element', buffered: true });
    for (const title of document.querySelectorAll('.table-title')) title.setAttribute('elementtiming', 'schema-title');
  }
  await frame();
  await frame();
  const painted = performance.now();
  let firstTitle;
  if (observer) {
    // Presentation reports arrive asynchronously. Stop before a sidebar reveal can move other titles into view.
    await new Promise(resolve => setTimeout(resolve, 250));
    entries.push(...observer.takeRecords());
    observer.disconnect();
    const visible = entries.filter(entry => entry.identifier === 'schema-title' && entry.renderTime >= start &&
      entry.intersectionRect.width > 0 && entry.intersectionRect.height > 0);
    firstTitle = visible.length ? Math.min(...visible.map(entry => entry.renderTime)) - start : null;
  }
  if (document.querySelectorAll('.table-card').length !== tables ||
      document.querySelectorAll('.column').length !== columns ||
      document.querySelectorAll('[data-edge]').length !== edges) throw new Error('Incomplete diagram.');

  function visibleColumn() {
    return [...document.querySelectorAll('.column')].find(row => {
      const { left, top, right, bottom } = row.getBoundingClientRect();
      return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight &&
        row.contains(document.elementFromPoint(left + 10, top + 5));
    });
  }
  let row = visibleColumn();
  if (!row) {
    const entry = document.querySelector('.table-entry');
    if (entry.closest('dialog:not([open])')) document.querySelector('.menu-toggle').click();
    entry.click();
    await frame();
    await frame();
    row = visibleColumn();
  }
  if (!row) throw new Error('No visible column after revealing the first table.');
  await frame();
  const click = performance.now();
  row.click();
  const selected = performance.now();
  await frame();
  await frame();
  const feedback = performance.now();
  if (!document.querySelector('.popover') || document.querySelectorAll('.column.highlighted').length !== 1) {
    throw new Error('Column selection failed.');
  }
  viewer.destroy();
  const result = { setDDL: parsedAndRendered - start, loadToFrame: painted - start, select: selected - click, selectToFrame: feedback - click };
  if (elementTiming) result.firstTitle = firstTitle;
  return result;
}

const bundles = await Promise.all(variants.map(async dir => ({
  js: await readFile(resolve(dir, 'index.js')), css: await readFile(resolve(dir, 'style.css')),
})));
const server = createServer((request, response) => {
  const match = /^\/(\d+)\/(index\.js|style\.css)?$/.exec(request.url);
  if (!match || !bundles[match[1]]) { response.writeHead(404).end(); return; }
  const bundle = bundles[match[1]];
  if (match[2] === 'index.js') response.writeHead(200, { 'Content-Type': 'text/javascript' }).end(bundle.js);
  else if (match[2] === 'style.css') response.writeHead(200, { 'Content-Type': 'text/css' }).end(bundle.css);
  else response.writeHead(200, { 'Content-Type': 'text/html' }).end(html);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.DDL_REVIEW_CHROMIUM, args: ['--disable-gpu'] });
  const device = mobile ? 'mobile emulation, 4× CPU throttle' : 'desktop';
  console.log(`Chromium ${browser.version()}, ${device}, ${viewport.width}×${viewport.height}, 2 warmups, ${samples} measured runs per build. Times in ms.`);
  for (const topology of ['tree', 'multiple-parents']) {
    const data = fixture(topology);
    const measurements = variants.map(() => []);
    for (let round = -2; round < samples; round++) {
      const order = variants.map((_, index) => index);
      if (round % 2) order.reverse();
      for (const index of order) {
        const page = await browser.newPage({ viewport, hasTouch: mobile, isMobile: mobile, deviceScaleFactor: mobile ? 2 : 1 });
        if (mobile) {
          const cdp = await page.context().newCDPSession(page);
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
        }
        await page.goto(`http://127.0.0.1:${server.address().port}/${index}/`);
        await page.waitForFunction(() => Boolean(window.makeViewer));
        const result = await page.evaluate(measure, { ...data, elementTiming: process.env.ELEMENT_TIMING === '1' });
        if (round >= 0) measurements[index].push(result);
        await page.close();
      }
    }
    console.log(`${topology}: ${data.tables} tables, ${data.columns} columns, ${data.edges} relationships`);
    const summary = [];
    for (const [index, rows] of measurements.entries()) {
      for (const [stat, fraction] of [['median', 0.5], ['p90', 0.9]]) {
        const record = { build: variants[index], stat };
        for (const field of Object.keys(rows[0])) {
          const sorted = rows.map(row => row[field]).filter(Number.isFinite).sort((a, b) => a - b);
          record[field] = sorted.length === rows.length ? +sorted[Math.ceil(fraction * rows.length) - 1].toFixed(1) : 'n/a';
        }
        summary.push(record);
      }
    }
    console.table(summary);
  }
} finally {
  await browser?.close();
  server.close();
}
