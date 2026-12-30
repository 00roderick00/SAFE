import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.env.LAYOUT_URL ?? 'http://127.0.0.1:5174';
const out = process.env.SHOT_DIR ?? '/opt/cursor/artifacts/polish-final';
mkdirSync(`${out}/phone`, { recursive: true });
mkdirSync(`${out}/desktop`, { recursive: true });

const viewports = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
];

async function seedHome(page) {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('safe-first-session-v1', JSON.stringify({
      starterDone: true, lockFitted: true, raidsWon: 2, valuablesSeen: true, startedAt: Date.now(),
    }));
  });
}

async function settle(page) {
  await page.waitForFunction(() => {
    const text = document.body?.innerText ?? '';
    return !text.includes('Loading') && !document.querySelector('.animate-spin, [aria-busy="true"]');
  }, null, { timeout: 25000 });
  await page.waitForTimeout(600);
}

async function shot(page, dir, name) {
  await settle(page);
  const text = await page.locator('body').innerText();
  if (text.includes('Loading')) throw new Error(`Refusing to capture ${name}: still loading`);
  await page.screenshot({ path: `${dir}/${name}.png`, fullPage: false });
}

async function solve(page) {
  await page.waitForFunction(() => window.__safeLock?.moduleType, null, { timeout: 15000 });
  await page.waitForTimeout(1600);
  const lock = await page.evaluate(() => window.__safeLock);
  if (lock.moduleType === 'pattern') {
    await page.waitForTimeout(3600);
    await page.waitForSelector('.pattern-node:not([disabled])', { timeout: 15000 }).catch(() => undefined);
    for (const node of lock.answer) {
      await page.evaluate((index) => {
        document.querySelector(`button[aria-label^="Pattern node ${index + 1}"]`)?.click();
      }, node);
    }
    await page.getByRole('button', { name: 'Submit' }).click();
  } else if (lock.moduleType === 'keypad') {
    await page.getByLabel('Keypad minigame').waitFor({ timeout: 8000 });
    await page.waitForTimeout(2800);
    for (const digit of String(lock.answer)) {
      await page.getByRole('button', { name: `Worn key ${digit}` }).click();
    }
    await page.getByRole('button', { name: 'Check code' }).click();
  } else if (lock.moduleType === 'colorcode') {
    await page.getByRole('button', { name: 'Submit' }).waitFor({ timeout: 8000 });
    await page.waitForTimeout(3800);
    const names = ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple'];
    for (const index of lock.answer) {
      await page.getByRole('button', { name: new RegExp(`^${names[index]}`) }).click();
    }
    await page.getByRole('button', { name: 'Submit' }).click();
  } else if (lock.moduleType === 'safedial') {
    await page.getByRole('button', { name: 'Turn dial clockwise' }).waitFor({ timeout: 8000 });
    await page.waitForTimeout(4200);
    for (let step = 0; step < lock.answer.length; step++) {
      const target = lock.answer[step];
      for (let turn = 0; turn < 45; turn++) {
        const label = await page.locator('[aria-label^="Safe dial"]').getAttribute('aria-label');
        const current = Number(label?.match(/at (\d+)/)?.[1] ?? -1);
        if (current === target) break;
        const text = await page.locator('body').innerText();
        const clockwise = text.includes(`Clockwise to ${target}`) && !text.includes(`Counterclockwise to ${target}`);
        await page.keyboard.press(clockwise ? 'ArrowRight' : 'ArrowLeft');
      }
    }
  }
  await page.waitForTimeout(1400);
}

const browser = await chromium.launch();
for (const viewport of viewports) {
  const dir = `${out}/${viewport.name}`;
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  const page = await context.newPage();

  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload({ waitUntil: 'networkidle' });
  await shot(page, dir, '01-opening');

  await page.getByRole('button', { name: 'Crack this vault' }).click();
  await page.waitForURL('**/attack');
  await page.getByText('Loading lock').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => undefined);
  await page.locator('.minigame-chrome').waitFor({ timeout: 15000 });
  await page.waitForTimeout(2200);
  const firstType = await page.evaluate(() => window.__safeLock?.moduleType);
  await shot(page, dir, `02-lock-${firstType || 'first'}`);
  await solve(page);
  await page.getByRole('button', { name: /Put it in your vault|Find another target/ }).waitFor({ timeout: 15000 });
  await shot(page, dir, '03-win');
  await page.getByRole('button', { name: 'Put it in your vault' }).click();
  await shot(page, dir, '04-fit-lock');
  await page.getByRole('button', { name: 'Put it on the vault' }).click();
  await page.getByRole('heading', { name: 'Home' }).waitFor({ timeout: 15000 });
  await page.locator('.tactical-vault__svg').waitFor({ timeout: 15000 });
  await page.waitForFunction(() => (document.querySelector('.tactical-vault')?.getBoundingClientRect().width ?? 0) >= 220, null, { timeout: 15000 });
  await shot(page, dir, '05-home');

  await page.goto(`${base}/history`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'History' }).waitFor({ timeout: 20000 });
  await shot(page, dir, '14-history');
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Home' }).waitFor({ timeout: 15000 });
  await page.locator('.tactical-vault__svg').waitFor({ timeout: 15000 });

  await page.getByRole('button', { name: 'More vault actions' }).click();
  await page.getByRole('dialog', { name: 'More vault actions' }).waitFor();
  await shot(page, dir, '06-more-sheet');
  await page.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Raid next vault' }).click();
  await page.waitForURL('**/heist', { timeout: 15000 });
  await page.getByRole('heading', { name: 'Choose a target' }).waitFor({ timeout: 15000 });
  await page.locator('.dossier-card').first().waitFor();
  await shot(page, dir, '07-targets');
  await page.locator('.dossier-card').nth(1).click();
  await page.getByRole('dialog').waitFor();
  await page.getByRole('button', { name: 'Raid', exact: true }).waitFor();
  await page.waitForTimeout(500);
  await shot(page, dir, '08-raid-confirm');
  await page.getByRole('button', { name: 'Raid', exact: true }).click();
  await page.waitForURL('**/attack');
  await page.waitForTimeout(2200);
  const seen = new Set();
  for (let i = 0; i < 4; i++) {
    const text = await page.locator('body').innerText();
    if (/you won|you lost|vault sealed|full breach|put it in your vault|find another target/i.test(text) && !/lock \d/i.test(text.split('\n').slice(0, 8).join(' '))) {
      break;
    }
    await page.getByText('Loading lock').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => undefined);
    await page.locator('.minigame-chrome').waitFor({ timeout: 15000 });
    const type = await page.evaluate(() => window.__safeLock?.moduleType);
    if (type && !seen.has(type)) {
      seen.add(type);
      await shot(page, dir, `09-lock-${type}`);
    }
    if (/you won|full breach|you lost|vault sealed/i.test(text)) break;
    await solve(page);
    await page.waitForTimeout(1800);
  }
  const outcome = await page.locator('body').innerText();
  if (/you won|full breach/i.test(outcome)) await shot(page, dir, '10-second-win');
  const leave = page.getByRole('button', { name: /Find another target|Put it in your vault/ });
  if (await leave.count()) await leave.click();

  await seedHome(page);
  await page.goto(`${base}/heist`, { waitUntil: 'networkidle' });
  await page.locator('.dossier-card').first().click();
  await page.getByRole('button', { name: 'Raid', exact: true }).waitFor();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Raid', exact: true }).click();
  await page.waitForURL('**/attack');
  await page.waitForTimeout(1800);
  await page.getByText('Loading lock').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => undefined);
  await page.locator('.minigame-chrome').waitFor({ timeout: 15000 });
  await page.getByText(/Repeat \d+ nodes|Color Code|Safe Dial|Keypad/).first().waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: /Find another target|Leave heist/ }).waitFor({ timeout: 70000 });
  await shot(page, dir, '11-loss');

  await seedHome(page);
  for (const [path, name] of [
    ['/', '12-home'],
    ['/heist', '13-targets'],
    ['/upgrade', '15-upgrade'],
    ['/leaderboard', '16-leaderboard'],
    ['/friends', '18-friends'],
    ['/profile', '19-profile'],
    ['/security', '20-security'],
    ['/security/pick/0', '21-picker'],
  ]) {
    await page.goto(base + path, { waitUntil: 'networkidle' });
    await page.getByRole('heading').first().waitFor({ timeout: 20000 });
    if (path === '/') {
      await page.locator('.tactical-vault__svg').waitFor({ timeout: 15000 });
      await page.waitForFunction(() => (document.querySelector('.tactical-vault')?.getBoundingClientRect().width ?? 0) >= 220, null, { timeout: 15000 });
    }
    if (path === '/heist') await page.getByRole('heading', { name: 'Choose a target' }).waitFor({ timeout: 15000 });
    await shot(page, dir, name);
  }

  await page.goto(`${base}/security?test=sequence`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Security' }).waitFor({ timeout: 20000 });
  await settle(page);
  await page.locator('.defense-test-modal').waitFor({ timeout: 20000 });
  await page.getByText(/Sequence 1/).waitFor({ timeout: 15000 });
  await page.locator('.minigame-chrome, .safe-dial-game, .pattern-board, .keypad-game, .color-code-game').first().waitFor({ timeout: 15000 });
  await page.waitForFunction(() => !document.body.innerText.includes('Loading'), null, { timeout: 15000 });
  await shot(page, dir, '22-security-test');
  await context.close();
}
await browser.close();
console.log('captured', out);
