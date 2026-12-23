// Screenshots of every page on desktop and phone, plus a few real clicks (local run only).
// Usage: node scripts/shots.mjs <outDir> [baseUrl]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] || 'screenshots';
const BASE = process.argv[3] || 'http://localhost:8787';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const errors = [];

async function session(viewport, name) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, ...(viewport.width < 500 ? { isMobile: true, hasTouch: true } : {}) });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/401/.test(m.text()) && errors.push(`${name} console: ${m.text()}`));
  await page.goto(BASE + '/login');
  await page.screenshot({ path: `${out}/${name}-login.png` });
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel('Password', { exact: true }).fill('SuperPass123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(BASE + '/');
  await page.waitForSelector('text=Registrations, last 14 days');
  return { ctx, page };
}

const shot = async (page, name, full = false) => {
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: full });
};

// Desktop
{
  const { ctx, page } = await session({ width: 1440, height: 900 }, 'd');
  await shot(page, 'd-dashboard', true);

  await page.locator('nav:visible').getByRole('link', { name: /Approvals/ }).click();
  await page.waitForSelector('text=Pick a registration');
  await shot(page, 'd-approvals-empty');
  await page.locator('ul li a').first().click();
  await page.waitForSelector('text=Review note');
  await shot(page, 'd-approvals-detail');
  await page.getByRole('button', { name: /Areas of interest/ }).click();
  await shot(page, 'd-approvals-filter-open');
  await page.locator('label:has-text("Bioinformatics") input').check();
  await page.keyboard.press('Escape');
  await page.mouse.click(10, 10);
  await shot(page, 'd-approvals-filtered');
  await page.getByRole('button', { name: 'Approve' }).first().click();
  await page.waitForSelector('text=Approved');
  await shot(page, 'd-approvals-after-approve');

  await page.locator('nav:visible').getByRole('link', { name: /Sheets/ }).click();
  await page.waitForSelector('[data-cell]');
  await shot(page, 'd-sheets');
  // Edit a cell by typing: the Review note of row 1.
  const cols = await page.locator('thead th').allInnerTexts();
  const noteIdx = cols.findIndex((t) => t.includes('Review note')) - 1;
  await page.locator(`[data-cell="0:${noteIdx}"]`).click();
  await page.keyboard.type('Strong fit for agri-biotech track');
  await shot(page, 'd-sheets-editing');
  await page.keyboard.press('Enter');
  await page.waitForSelector('text=All changes saved');
  await page.locator('thead th button', { hasText: 'Areas of interest' }).click();
  await shot(page, 'd-sheets-colmenu');
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: /Committee members/ }).click();
  await page.waitForSelector('text=Committee members');
  await shot(page, 'd-sheets-members');
  await page.getByRole('tab', { name: /^Committees/ }).click();
  await shot(page, 'd-sheets-committees');

  await page.locator('nav:visible').getByRole('link', { name: /Committees/ }).click();
  await page.waitForSelector('text=Meals & Refreshments');
  await shot(page, 'd-committees', true);

  await page.locator('nav:visible').getByRole('link', { name: /Settings/ }).click();
  await page.waitForSelector('text=Team accounts');
  await shot(page, 'd-settings', true);
  await page.getByRole('button', { name: 'Add admin' }).click();
  await shot(page, 'd-settings-add-admin');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Your account' }).first().click();
  await shot(page, 'd-user-menu');
  await page.locator('nav:visible').getByRole('link', { name: /Dashboard/ }).click();
  await page.waitForSelector('text=Registrations, last 14 days');
  await shot(page, 'd-dashboard-after', true);
  await ctx.close();
}

// Tablet (rail on the right, narrower)
{
  const { ctx, page } = await session({ width: 900, height: 1100 }, 't');
  await shot(page, 't-dashboard');
  await page.goto(BASE + '/approvals');
  await page.waitForSelector('text=Approvals');
  await shot(page, 't-approvals');
  await ctx.close();
}

// Phone
{
  const { ctx, page } = await session({ width: 390, height: 844 }, 'm');
  await shot(page, 'm-dashboard', true);
  await page.locator('nav:visible').getByRole('link', { name: /Approvals/ }).click();
  await page.waitForSelector('ul li a');
  await shot(page, 'm-approvals');
  await page.locator('ul li a').nth(1).click();
  await page.waitForSelector('text=Review note');
  await shot(page, 'm-approvals-detail');
  await page.locator('nav:visible').getByRole('link', { name: /Sheets/ }).click();
  await page.waitForSelector('[data-cell]');
  await shot(page, 'm-sheets');
  await page.locator('nav:visible').getByRole('link', { name: /Committees/ }).click();
  await page.waitForSelector('text=Meals & Refreshments');
  await shot(page, 'm-committees');
  await ctx.close();
}

await browser.close();
console.log(errors.length ? `Page errors:\n${errors.join('\n')}` : 'No page errors');
