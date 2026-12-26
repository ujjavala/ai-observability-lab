import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const screenshotsDir = join(root, 'screenshots');
const baseUrl = process.env.SCREENSHOT_BASE_URL ?? 'http://127.0.0.1:4173';

await mkdir(screenshotsDir, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1200 },
    deviceScaleFactor: 1,
  });
  page.setDefaultTimeout(90_000);

  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => document.querySelectorAll('#projects .project-card').length === 4,
  );
  await page.locator('#projects').screenshot({
    path: join(screenshotsDir, 'dashboard-projects.png'),
    animations: 'disabled',
  });

  const pacemateCard = page.locator('#projects .project-card[data-project="pacemate"]');
  await pacemateCard.scrollIntoViewIfNeeded();
  await pacemateCard.locator('.evidence-disclosure > summary').click();
  await pacemateCard.locator('.evidence-disclosure[open]').waitFor();
  await pacemateCard.screenshot({
    path: join(screenshotsDir, 'pacemate-span-evidence.png'),
    animations: 'disabled',
  });

  const seerLoadButton = page.locator('#seer-load');
  await page.waitForFunction(() => {
    const button = document.querySelector('#seer-load');
    return button && !button.disabled && button.textContent.includes('Load unresolved issues');
  });
  await seerLoadButton.click();
  await page.waitForFunction(
    () => document.querySelectorAll('#seer-projects .seer-project').length === 4,
  );
  await page.locator('#seer-section').screenshot({
    path: join(screenshotsDir, 'seer-readiness.png'),
    animations: 'disabled',
  });

  console.log(`Captured dashboard screenshots in ${screenshotsDir}`);
  console.log(`Seer status: ${(await page.locator('#seer-status').innerText()).trim()}`);
} finally {
  await browser.close();
}
