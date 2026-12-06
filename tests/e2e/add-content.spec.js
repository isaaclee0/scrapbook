const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

// The fixture server serves static files. Supply the standalone form with one board.
const form = fs.readFileSync(path.join(__dirname, '../../templates/add_content.html'), 'utf8')
  .replace(/\{%.*?%\}/g, '').replace('{{ board.id }}', '9').replace('{{ board.name }}', 'Recipes');

for (const choice of ['Default Image', 'Solid Color']) {
  test(`standalone add saves the selected ${choice} when a page has no images`, async ({ page }) => {
    await page.route('**/add-content', route => route.fulfill({ contentType: 'text/html', body: form }));
    await page.route('**/scrape-website', route => route.fulfill({ json: { images: [] } }));
    await page.route('**/get-sections/9', route => route.fulfill({ json: [] }));
    await page.route('**/add-pin', route => route.fulfill({ json: { success: true } }));
    await page.route('**/board/9', route => route.fulfill({ body: 'Saved' }));
    await page.goto('/add-content');
    await page.getByLabel('Paste image, image URL, or website URL').fill('https://example.test/recipe');
    await page.getByText(choice, { exact: true }).click();
    if (choice === 'Solid Color') await page.getByRole('button', { name: 'Use Color' }).click();
    const title = page.getByLabel('Title', { exact: true });
    await expect(title).toBeVisible();
    await page.getByLabel('Board', { exact: true }).selectOption('9');
    await title.fill('Recipe');
    const save = page.getByRole('button', { name: 'Save', exact: true });
    await expect(save).toBeEnabled();
    const submitted = page.waitForRequest('**/add-pin');
    await save.click();
    const pin = (await submitted).postDataJSON();
    expect(pin.title).toBe('Recipe');
    if (choice === 'Solid Color') expect(pin.image_url).toMatch(/^data:image\/png;base64,/);
    else expect(pin.image_url).toBe('/static/images/default_pin.png');
    await expect(page).toHaveURL(/\/board\/9$/);
  });
}
