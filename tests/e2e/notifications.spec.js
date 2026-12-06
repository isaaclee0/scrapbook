const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const login = fs.readFileSync(path.join(__dirname, '../../templates/login.html'), 'utf8')
  .replace(/{{ url_for\('static', filename='([^']+)'(?:, v=VERSION)?\) }}/g, '/static/$1');

test('login shows validation errors, gives code instructions inline and redirects on success', async ({ page }) => {
  const browserPrompts = [];
  page.on('dialog', async dialog => { browserPrompts.push(dialog.type()); await dialog.dismiss(); });
  await page.route('**/login', route => route.fulfill({ contentType: 'text/html', body: login }));
  await page.route('**/auth/login', route => route.fulfill({ json: { success: true, redirect: '/signed-in' } }));
  await page.route('**/signed-in', route => route.fulfill({ body: 'Signed in' }));
  await page.goto('/login');
  const email = page.locator('#email');
  const notice = page.getByRole('dialog');
  const ok = notice.getByRole('button', { name: 'OK' });
  await email.fill('invalid');
  await page.getByRole('button', { name: 'Send Code' }).click();
  await expect(notice).toContainText('valid email address');
  await page.keyboard.press('Escape');
  await expect(email).toBeFocused();
  await email.fill('reader@example.test');
  await email.press('Enter');
  await expect(page.locator('#otpForm')).toContainText('reader@example.test');
  await expect(page.locator('#subtitle')).toContainText('Check your email');
  await expect(notice).toHaveCount(0);
  const code = page.locator('#otp');
  await expect(code).toBeFocused();
  await code.fill('12');
  await code.press('Enter');
  await expect(notice).toContainText('valid 6-digit code');
  await ok.click();
  await code.fill('123456');
  await code.press('Enter');
  await expect(page).toHaveURL(/\/signed-in$/);
  expect(browserPrompts).toEqual([]);
});

test('concurrent notices are each shown once and Escape preserves the underlying dialog', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/extension-handoff.html');
  await page.setContent('<dialog id="editor"><button>Save</button></dialog>');
  await page.addScriptTag({ url: '/static/js/notification-dialog.js' });
  await page.evaluate(() => {
    document.querySelector('#editor').showModal();
    showNotificationDialog('First message');
    showNotificationDialog('<second message>', 'success');
  });
  const notice = page.locator('dialog.scrappl-notice');
  await expect(notice).toHaveCount(1);
  await expect(notice).toContainText('First message');
  await page.keyboard.press('Escape');
  await expect(notice).toContainText('<second message>');
  await notice.getByRole('button', { name: 'OK' }).click();
  await expect(notice).toHaveCount(0);
  await expect(page.locator('#editor button')).toBeFocused();
});

test('extension settings acknowledge both save and reset inside the page', async ({ page }) => {
  await page.addInitScript(() => {
    window.chrome ??= {};
    window.chrome.storage = { local: { get: async () => ({}), set: async () => {}, remove: async () => {} } };
  });
  await page.goto('/chrome-extension/options.html');
  await page.getByLabel('Scrappl URL for development').fill('http://localhost:8000');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const notice = page.getByRole('dialog');
  await expect(notice).toContainText('Next capture will open http://localhost:8000.');
  await notice.getByRole('button', {name: 'OK'}).click();
  await page.getByRole('button', { name: 'Use Scrappl.com' }).click();
  await expect(notice).toContainText('Next capture will open https://scrappl.com.');
  await page.keyboard.press('Escape');
  await expect(notice).toHaveCount(0);
});

test('Enter in a board name field opens validation and Escape returns to editing', async ({ page }) => {
  const base = fs.readFileSync(path.join(__dirname, '../../templates/base.html'), 'utf8');
  const start = base.indexOf('// Handle Enter key in board/section name inputs');
  const shortcuts = base.slice(start, base.indexOf('</script>', start));
  await page.goto('/tests/e2e/fixtures/extension-handoff.html');
  await page.setContent('<div id="createBoardModal" style="display:flex"><input id="newBoardName"></div><div id="createSectionModal" hidden></div>');
  await page.addScriptTag({url: '/static/js/notification-dialog.js'});
  await page.evaluate(shortcuts => {
    window.createNewBoard = () => showNotificationDialog('Please enter a board name');
    window.hideCreateBoardDialog = () => { document.getElementById('createBoardModal').style.display = 'none'; };
    window.eval(shortcuts);
  }, shortcuts);
  await page.locator('#newBoardName').press('Enter');
  await expect(page.getByRole('dialog').getByRole('button', {name: 'OK'})).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#newBoardName')).toBeFocused();
});
