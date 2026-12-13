const assert = require('node:assert/strict');
const { once } = require('node:events');
const { mkdirSync } = require('node:fs');
const { chromium } = require('playwright');
const { createApp } = require('../src/app');
const { openDatabase } = require('../src/data/database');

const evidence = 'docs/evidence';
const testDate = '2027-01-19';
const now = () => Date.parse('2027-01-18T12:00:00Z');

async function tabTo(page, selector) {
  for (let count = 0; count < 60; count++) {
    await page.keyboard.press('Tab');
    const found = await page.evaluate(target => document.activeElement.matches(target), selector);
    if (found) {
      const visible = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle !== 'none');
      assert.equal(visible, true, `Keyboard focus outline missing on ${selector}`);
      return;
    }
  }
  assert.fail(`Could not reach ${selector} with Tab`);
}

async function contrastAndWidth(page, width) {
  const measured = await page.evaluate(() => {
    const rgb = color => color.match(/[\d.]+/g).map(Number);
    const luminance = color => rgb(color).slice(0, 3).map(channel => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
    const ratios = [];
    for (const element of document.querySelectorAll('body *')) {
      if (!element.getClientRects().length || ![...element.childNodes].some(node =>
        node.nodeType === Node.TEXT_NODE && node.textContent.trim())) continue;
      const foreground = getComputedStyle(element).color;
      let background = 'rgb(255, 255, 255)';
      for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
        const color = getComputedStyle(ancestor).backgroundColor;
        if ((rgb(color)[3] ?? 1) === 1) {
          background = color;
          break;
        }
      }
      const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
      ratios.push((values[0] + 0.05) / (values[1] + 0.05));
    }
    return { width: document.documentElement.scrollWidth, contrast: Math.min(...ratios) };
  });
  assert.ok(measured.width <= width, `Horizontal overflow at ${width}px`);
  assert.ok(measured.contrast >= 4.5, `Contrast at ${width}px is ${measured.contrast}`);
  return measured.contrast;
}

async function run(browser, url, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, locale: 'en-US' });
  await page.clock.setFixedTime(new Date(now()));
  page.setDefaultTimeout(5000);
  const contrast = [];
  const errors = [];
  const resources = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('requestfinished', request => {
    const path = new URL(request.url()).pathname;
    if (path === '/halls' || path === '/api/halls' || path.startsWith('/assets/')) {
      resources.push([path, Math.round(request.timing().startTime), Math.round(request.timing().responseEnd)]);
    }
  });
  try {
    await page.goto(`${url}/register`);
    contrast.push(await contrastAndWidth(page, width));
    await tabTo(page, 'input[name=email]');
    await page.keyboard.type(`width-${width}@example.test`);
    await tabTo(page, 'input[name=password]');
    await page.keyboard.type('example password only');
    await tabTo(page, 'form[action="/register"] button');
    await page.keyboard.press('Enter');
    await page.waitForURL('**/halls');
    await page.getByText('3 halls found.').waitFor();
    contrast.push(await contrastAndWidth(page, width));
    if (width === 380) {
      const start = resources.find(([path]) => path === '/halls')[1];
      const waterfall = resources.filter(([, time]) => time >= start)
        .map(([path, time, duration]) => [path, time - start, duration]);
      console.log('Catalog waterfall (path, start ms, duration ms):', JSON.stringify(waterfall));
    }

    await tabTo(page, '#model-search textarea');
    await page.keyboard.insertText('Зала за 30 души с проектор във вторник следобед');
    await tabTo(page, '#model-search input');
    await page.keyboard.press('Space');
    await tabTo(page, '#model-search button');
    await page.keyboard.press('Enter');
    await page.getByText('Checking availability…').waitFor();
    if (width === 380) await page.screenshot({ path: `${evidence}/model-loading.png` });
    await page.getByText(/could not complete/).waitFor();
    if (width === 380) await page.screenshot({ path: `${evidence}/model-failure.png` });
    await tabTo(page, '#model-search input');
    await page.keyboard.press('Space');
    await tabTo(page, '#model-search button');
    await page.keyboard.press('Enter');
    await page.getByText(/No slots match/).waitFor();
    if (width === 380) await page.screenshot({ path: `${evidence}/model-empty.png` });
    await tabTo(page, '#model-search input');
    await page.keyboard.press('Space');
    await tabTo(page, '#model-search button');
    await page.keyboard.press('Enter');
    await page.locator('#model-results a').waitFor();
    if (width === 380) await page.screenshot({ path: `${evidence}/model-results.png` });
    await tabTo(page, '#model-results a');
    await page.keyboard.press('Enter');
    await page.waitForURL(`**/halls/1?date=${testDate}`);
    const firstSlot = page.locator('#results button').first();
    await firstSlot.waitFor();
    contrast.push(await contrastAndWidth(page, width));
    await tabTo(page, '#results li:first-child button');
    await page.keyboard.press('Enter');
    await page.getByText(/Booking confirmed/).waitFor();
    if (width === 380) await page.screenshot({ path: `${evidence}/booking-confirmed.png` });

    await tabTo(page, 'a[href="/bookings"]');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Cancel booking' }).waitFor();
    contrast.push(await contrastAndWidth(page, width));
    await tabTo(page, '#results button');
    await page.keyboard.press('Enter');
    await page.getByText('Booking cancelled.').waitFor();
    await tabTo(page, 'form[action="/logout"] button');
    await page.keyboard.press('Enter');
    await page.waitForURL('**/login');
    await tabTo(page, 'input[name=email]');
    await page.keyboard.type(`width-${width}@example.test`);
    await tabTo(page, 'input[name=password]');
    await page.keyboard.type('example password only');
    await tabTo(page, 'form[action="/login"] button');
    await page.keyboard.press('Enter');
    await page.waitForURL('**/halls');
    await tabTo(page, 'form[action="/logout"] button');
    await page.keyboard.press('Enter');
    await page.waitForURL('**/login');
    assert.deepEqual(errors, []);
    console.log(`${width}px: keyboard flow passed, no horizontal overflow, text contrast ≥ ${Math.min(...contrast).toFixed(2)}:1`);
  } finally {
    await page.close();
  }
}

async function main() {
  mkdirSync(evidence, { recursive: true });
  const db = openDatabase(':memory:');
  let attempts = 0;
  const app = createApp(db, {
    now,
    modelClient: {
      async extract() {
        const scenario = ++attempts % 3;
        if (scenario === 1) {
          await new Promise(resolve => setTimeout(resolve, 750));
          throw new Error('Simulated model error.');
        }
        return { date: testDate, minCapacity: scenario === 2 ? 300 : 30,
          equipment: ['Projector'], startMinute: 720, endMinute: 1080 };
      },
    },
  });
  const server = app.listen(0, '127.0.0.1');
  let browser;
  try {
    await once(server, 'listening');
    browser = await chromium.launch({ channel: 'chrome' });
    console.log(`Tool: Playwright / Chrome ${browser.version()}, computed CSS and WCAG relative luminance`);
    for (const width of [380, 768, 1280]) {
      await run(browser, `http://127.0.0.1:${server.address().port}`, width);
    }
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
    db.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
