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
    const found = await page.evaluate((target) => document.activeElement.matches(target), selector);
    if (found) {
      const visible = await page.evaluate(
        () => getComputedStyle(document.activeElement).outlineStyle !== 'none',
      );
      assert.equal(visible, true, `Keyboard focus outline missing on ${selector}`);
      return;
    }
  }
  assert.fail(`Could not reach ${selector} with Tab`);
}

async function contrastAndWidth(page, width) {
  const measured = await page.evaluate(() => {
    const rgb = (color) => color.match(/[\d.]+/g).map(Number);
    const luminance = (color) =>
      rgb(color)
        .slice(0, 3)
        .map((channel) => {
          const value = channel / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        })
        .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
    const ratios = [];
    for (const element of document.querySelectorAll('body *')) {
      if (
        !element.getClientRects().length ||
        ![...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim())
      )
        continue;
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

async function checkPage(page, title) {
  assert.equal(await page.title(), `${title} | Hall Booking`);
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  const tree = await page.locator('main').ariaSnapshot();
  for (const control of await page.locator('input, textarea, select').all()) {
    if (!(await control.isVisible())) continue;
    const label = await control.evaluate((input) =>
      [...input.labels].map((item) => item.textContent.trim()).join(' '),
    );
    assert.ok(label, 'Every visible input needs an explicit label');
    assert.equal(await page.getByLabel(label, { exact: true }).count(), 1);
    assert.ok(tree.includes(label.replace(/\s+/g, ' ')), `Missing accessibility-tree label: ${label}`);
  }
  const smallTargets = await page
    .locator('a[href], button, input, textarea, select')
    .evaluateAll((elements) =>
      elements
        .filter((element) => element.getClientRects().length && !element.disabled)
        .flatMap((element) => {
          const target = element.matches('input[type=checkbox]') ? element.labels[0] : element;
          const { width, height } = target.getBoundingClientRect();
          return width >= 44 && height >= 44 ? [] : [element.outerHTML];
        }),
    );
  assert.deepEqual(smallTargets, []);
  const shifts = await page.evaluate(() => window.initialLayoutShift);
  assert.ok(shifts < 0.1, `Unexpected load layout shift on ${title}: ${shifts}`);
}

async function run(browser, url, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, locale: 'en-US' });
  await page.clock.setFixedTime(new Date(now()));
  page.setDefaultTimeout(5000);
  const contrast = [];
  const errors = [];
  const resources = [];
  await page.addInitScript(() => {
    window.initialLayoutShift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) window.initialLayoutShift += entry.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('requestfinished', (request) => {
    const path = new URL(request.url()).pathname;
    if (path === '/halls' || path === '/api/halls' || path.startsWith('/assets/')) {
      resources.push([
        path,
        Math.round(request.timing().startTime),
        Math.round(request.timing().responseEnd),
      ]);
    }
  });
  try {
    await page.goto(`${url}/register`);
    await checkPage(page, 'Register');
    contrast.push(await contrastAndWidth(page, width));
    await tabTo(page, 'input[name=email]');
    await page.keyboard.type(`width-${width}@example.test`);
    await tabTo(page, 'input[name=password]');
    await page.keyboard.type('example password only');
    await tabTo(page, 'form[action="/register"] button');
    await page.keyboard.press('Enter');
    await page.waitForURL('**/halls');
    await page.getByText('10 halls found.').waitFor();
    await checkPage(page, 'Hall catalog');
    contrast.push(await contrastAndWidth(page, width));
    if (width === 380) {
      const start = resources.find(([path]) => path === '/halls')[1];
      const waterfall = resources
        .filter(([, time]) => time >= start)
        .map(([path, time, duration]) => [path, time - start, duration]);
      console.log('Catalog waterfall (path, start ms, duration ms):', JSON.stringify(waterfall));
    }

    await tabTo(page, '#model-example');
    await page.keyboard.press('Enter');
    assert.equal(
      await page.locator('#model-search textarea').inputValue(),
      'A hall for 30 people with a projector tomorrow from 14:00 to 16:00.',
    );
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
    await page.getByText(/^Suggested criteria:.*verified against the booking database/).waitFor();
    if (width === 380) await page.screenshot({ path: `${evidence}/model-results.png` });
    await tabTo(page, '#model-results a');
    await page.keyboard.press('Enter');
    await page.waitForURL(`**/halls/1?date=${testDate}`);
    const firstSlot = page.locator('#results button').first();
    await firstSlot.waitFor();
    await checkPage(page, 'Hall details');
    contrast.push(await contrastAndWidth(page, width));
    await tabTo(page, '#results li:first-child button');
    await page.keyboard.press('Enter');
    await page.getByText(/Booking confirmed/).waitFor();
    if (width === 380) await page.screenshot({ path: `${evidence}/booking-confirmed.png` });

    await tabTo(page, 'a[href="/bookings"]');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Cancel booking' }).waitFor();
    await checkPage(page, 'My bookings');
    contrast.push(await contrastAndWidth(page, width));
    await tabTo(page, '#results button');
    await page.keyboard.press('Enter');
    await page.getByText('Booking cancelled.').waitFor();
    await tabTo(page, 'form[action="/logout"] button');
    await page.keyboard.press('Enter');
    await page.waitForURL('**/login');
    await checkPage(page, 'Sign in');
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
    console.log(
      `${width}px: keyboard flow passed, no horizontal overflow, text contrast ≥ ${Math.min(...contrast).toFixed(2)}:1`,
    );
  } finally {
    await page.close();
  }
}

async function checkListStates(browser, url) {
  const page = await browser.newPage({ viewport: { width: 380, height: 900 } });
  try {
    await page.goto(`${url}/register`);
    await page.getByLabel('Email').fill('ui-states@example.test');
    await page.getByLabel('Password').fill('example password only');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.getByText('10 halls found.').waitFor();
    await page.getByLabel('Minimum capacity').fill('999');
    await page.getByRole('button', { name: 'Find halls' }).click();
    await page.getByText(/No halls match these filters/).waitFor();
    await page.goto(`${url}/halls/1?date=2027-01-17`);
    await page.getByText(/No free times for this date/).waitFor();
    await page.goto(`${url}/bookings`);
    await page.getByText(/You have no bookings/).waitFor();

    for (const [screen, path] of [
      ['/halls', '/api/halls'],
      ['/halls/1', '/api/halls/1'],
      ['/bookings', '/api/bookings'],
    ]) {
      let release;
      const waiting = new Promise((resolve) => {
        release = resolve;
      });
      const match = (target) => target.pathname === path;
      await page.route(match, async (route) => {
        await waiting;
        await route.fulfill({ status: 503, contentType: 'text/html', body: '<p>Provider debug output</p>' });
      });
      try {
        await page.goto(url + screen, { waitUntil: 'domcontentloaded' });
        await page.getByText('Loading…', { exact: true }).waitFor();
        release();
        await page.getByText('The request could not be completed. Try again.').waitFor();
        assert.equal(await page.getByText('Provider debug output').count(), 0);
      } finally {
        release();
        await page.unroute(match);
      }
    }

    await page.goto(`${url}/login`);
    await page.getByLabel('Email').fill('ui-states@example.test');
    await page.getByLabel('Password').fill('incorrect password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page
      .getByRole('alert')
      .getByText(/Invalid email or password/)
      .waitFor();
    console.log('UI states passed: catalog, hall details, bookings, and invalid sign-in.');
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
          await new Promise((resolve) => setTimeout(resolve, 750));
          throw new Error('Simulated model error.');
        }
        return {
          date: testDate,
          minCapacity: scenario === 2 ? 300 : 30,
          equipment: ['Projector'],
          startMinute: 840,
          endMinute: 960,
        };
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
    await checkListStates(browser, `http://127.0.0.1:${server.address().port}`);
  } finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
