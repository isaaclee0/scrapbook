const { test, expect } = require('@playwright/test');
const { execFileSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const path = require('node:path');

let views;
test.beforeAll(() => {
  const python = existsSync('.venv/bin/python') ? '.venv/bin/python' : 'python3';
  views = JSON.parse(execFileSync(python, [path.join(__dirname, 'fixtures/render-pin-move.py')], {
    encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe']
  }));
});

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, route => route.abort());
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('home display mode closes the details gaps immediately and darkens the toolbar area', async ({ page }) => {
  await page.route('**/', route => route.fulfill({contentType: 'text/html', body: views.home}));
  const pins = Array.from({ length: 16 }, (_, i) => ({
    id: i + 1, title: 'Recipe', board_id: 9, board_name: 'Recipes', image_url: '/static/images/logo.png'
  }));
  await page.route('**/api/random-pins?*', route => route.fulfill({json: {success: true, pins, total: pins.length}}));
  await page.goto('/');
  await page.getByRole('button', {name: 'Pins', exact: true}).click();
  await expect(page.locator('#homePinsGrid.masonry-ready .pin-card')).toHaveCount(pins.length);
  async function gap() {
    return page.locator('#homePinsGrid').evaluate(grid => {
      const column = grid.querySelectorAll('[data-parallax-col="0"]');
      return column[1].offsetTop - column[0].offsetTop - column[0].offsetHeight;
    });
  }
  const normalGap = await gap();
  await page.getByRole('button', {name: 'Display', exact: true}).click();
  expect(await gap()).toBe(normalGap);
  const imageGap = await page.locator('#homePinsGrid').evaluate(grid => {
    const column = grid.querySelectorAll('[data-parallax-col="0"] .image-container');
    return column[1].getBoundingClientRect().top - column[0].getBoundingClientRect().bottom;
  });
  expect(Math.round(imageGap)).toBe(normalGap);
  const dark = 'rgb(26, 26, 46)';
  await expect(page.locator('#appContent')).toHaveCSS('background-color', dark);
  await expect(page.locator('#mainNav')).toHaveCSS('background-color', dark);
  await page.reload();
  await expect(page.locator('#homePinsGrid.masonry-ready')).toBeVisible();
  expect(await gap()).toBe(normalGap);
  await page.getByRole('button', {name: 'Normal', exact: true}).click();
  expect(await gap()).toBe(normalGap);
  await expect(page.locator('#appContent')).not.toHaveCSS('background-color', dark);
  await page.getByRole('button', {name: 'Display', exact: true}).click();
  await page.getByRole('button', {name: 'Boards', exact: true}).click();
  await expect(page.locator('#appContent')).not.toHaveCSS('background-color', dark);
});

for (const embedded of [true, false]) {
  test(`save a staged move and follow the toast from the ${embedded ? 'overlay' : 'standalone editor'}`, async ({ page }) => {
    const writes = [];
    const html = body => ({contentType: 'text/html', body});
    await page.route('**/board/9', route => route.fulfill(html(writes.length ? views.sourceAfter : views.source)));
    await page.route('**/board/10?highlight=42', route => route.fulfill(html(views.destination)));
    await page.route('**/pin/42', route => route.fulfill(html(views.standalone)));
    await page.route('**/pin/42?embedded=1&board_id=9*', route => route.fulfill(html(views.embedded)));
    await page.route('**/api/pin/42/images', route => route.fulfill({json: {success: true, images: []}}));
    await page.route('**/api/pin/42/card', route => route.fulfill({json: {success: true, pin: {id: 42, board_id: 10}}}));
    await page.route('**/get-sections/10', route => route.fulfill({json: [{id: 4, name: 'Bread'}]}));
    await page.route(/\/(move-pin(?:-to-section)?|update-pin)\/42$/, route => {
      writes.push(route.request().postDataJSON());
      return route.fulfill({json: {success: true, board_id: 10, board_name: 'Baking'}});
    });
    await page.addInitScript(() => localStorage.setItem('pinDisplayMode', 'display'));
    await page.goto(embedded ? '/board/9' : '/pin/42');
    if (embedded) await page.locator('#pin-42 a').first().click();
    const editor = embedded ? page.frameLocator('#pinOverlayFrame') : page;
    async function chooseDestination() {
      await editor.locator('.current-board').click();
      const option = editor.getByRole('button', {name: 'Baking', exact: true});
      await expect(option).toBeVisible();
      expect(await option.evaluate(button => button.offsetWidth)).toBe(
        await editor.locator('.board-list').evaluate(list => list.clientWidth));
      await option.click();
      await expect(editor.locator('.current-board')).toContainText('Baking');
      await editor.locator('.current-section').click();
      await expect(editor.locator('.section-list')).not.toContainText('Cakes');
      await editor.getByRole('button', {name: 'Bread', exact: true}).click();
      expect(writes).toEqual([]);
    }
    await chooseDestination();
    await editor.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(page).toHaveURL('/board/9');
    expect(writes).toEqual([]);
    if (embedded) await page.locator('#pin-42 a').first().click();
    else await page.goto('/pin/42');
    await expect(editor.locator('.current-section')).toContainText('Cakes');
    await chooseDestination();
    await editor.locator('.notes-textarea').fill('Try this');
    await editor.getByRole('button', {name: 'Save Changes'}).click();
    const toast = page.getByRole('link', {name: /Pin moved to Baking.*View pin/});
    await expect(toast).toBeVisible();
    await expect(page).toHaveURL('/board/9');
    await expect(page.locator('#pin-42')).toHaveCount(0);
    expect(writes).toEqual([{board_id: 10, section_id: 4, description: '', notes: 'Try this'}]);
    await toast.click();
    await expect(page.getByRole('heading', {name: 'Baking'})).toBeVisible();
    await expect(page.locator('#pinsGrid .pin-card').first()).toHaveAttribute('id', 'pin-42');
    await expect(page.locator('#pin-42')).toHaveClass(/highlighted/);
    await expect(page.locator('#appContent')).toHaveCSS('background-color', 'rgb(26, 26, 46)');
  });
}
