import { chromium } from 'playwright';

const base = process.env.LAYOUT_URL ?? 'http://127.0.0.1:5174';
const viewports = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
];

async function solveCurrentLock(page) {
  await page.getByText('Loading lock').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => undefined);
  await page.waitForFunction(() => {
    const text = document.body.innerText;
    const type = window.__safeLock?.moduleType;
    if (!type) return false;
    if (/SAFE DIAL/.test(text)) return type === 'safedial';
    if (/KEYPAD|SMUDGE/.test(text)) return type === 'keypad';
    if (/COLOR CODE/.test(text)) return type === 'colorcode';
    if (/PATTERN/.test(text)) return type === 'pattern';
    return true;
  }, null, { timeout: 15000 }).catch(async (e) => { console.log('hook wait', await page.evaluate(() => window.__safeLock), (await page.locator('body').innerText()).slice(0,160)); throw e; });
  await page.waitForTimeout(1600);
  const lock = await page.evaluate(() => window.__safeLock);
  console.log('solving', lock?.moduleType, JSON.stringify(lock?.answer), page.url());
  if (!lock) throw new Error('lock hook missing');
  if (lock.moduleType === 'pattern') {
    await page.waitForTimeout(3600);
    await page.waitForSelector('.pattern-node:not([disabled])', { timeout: 15000, state: 'attached' }).catch(async (error) => {
      const stuck = await page.locator('body').innerText();
      console.log('pattern stuck', stuck.slice(0, 300));
      if (/you lost|vault sealed/i.test(stuck)) return;
      throw error;
    });
    if (/you lost|vault sealed/i.test(await page.locator('body').innerText())) return;
    for (const node of lock.answer) {
      await page.evaluate((index) => {
        const button = document.querySelector(`button[aria-label^="Pattern node ${index + 1}"]`);
        button?.click();
      }, node);
    }
    await page.getByRole('button', { name: 'Submit' }).click();
    console.log((await page.locator('body').innerText()).slice(0, 280));
  } else if (lock.moduleType === 'keypad') {
    await page.getByLabel('Keypad minigame').waitFor({ timeout: 8000 });
    await page.waitForTimeout(2800);
    console.log('slots before', await page.locator('.w-12.h-14').allTextContents());
    const digits = String(lock.answer);
    for (const digit of digits) {
      const worn = page.getByRole('button', { name: `Worn key ${digit}` });
      await page.getByRole('button', { name: `Worn key ${digit}` }).click();
    }
    await page.getByRole('button', { name: 'Check code' }).click();
    await page.waitForTimeout(2000);
    console.log('slots after', await page.locator('.w-12.h-14').allTextContents(), await page.evaluate(() => ({ submit: window.__submit, finished: window.__finished, attack: window.__attackResult })));
    console.log('keypad after', (await page.locator('body').innerText()).slice(0, 180));
  } else if (lock.moduleType === 'colorcode') {
    await page.getByRole('button', { name: 'Submit' }).waitFor({ timeout: 8000 });
    await page.waitForTimeout(3800);
    const names = ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple'];
    for (const index of lock.answer) {
      await page.getByRole('button', { name: new RegExp(`^${names[index]}`) }).click();
    }
    await page.getByRole('button', { name: 'Submit' }).click();
    console.log('color', (await page.locator('body').innerText()).slice(0, 220));
  } else if (lock.moduleType === 'safedial') {
    await page.getByRole('button', { name: 'Turn dial clockwise' }).waitFor({ timeout: 8000, state: 'visible' });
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
  } else {
    throw new Error(`no solver for ${lock.moduleType}`);
  }
  await page.waitForTimeout(1400);
}

async function playRaid(page) {
  for (let i = 0; i < 4; i++) {
    const text = await page.locator('body').innerText();
    if (/Put it in your vault|Find another target|Leave heist/.test(text)) return;
    const before = await page.evaluate(() => window.__safeLock?.seed);
    const lostAlready = await page.locator('body').innerText();
    if (/you lost|vault sealed/i.test(lostAlready)) return;
    await solveCurrentLock(page);
    await page.waitForTimeout(2500);
    await page.waitForFunction(() => /you won|you lost|vault sealed|full breach|lock 2|lock 3|safe dial|keypad|smudge|pattern lock|color code/i.test(document.body.innerText), null, { timeout: 20000 }).catch((error) => console.log('outcome wait', error.message));
    const after = await page.locator('body').innerText();
    console.log('post', page.url(), after.includes('Put it in your vault'), after.slice(0, 180));
    if (/you won|you lost|vault sealed|full breach/i.test(after)) return;
  }
}

async function run(viewport) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport });
  page.on('pageerror', (error) => console.log('pageerror', error.message));
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Crack this vault' }).click();
  await playRaid(page);
  await page.getByRole('button', { name: 'Put it in your vault' }).click();
  await page.getByRole('button', { name: 'Put it on the vault' }).click();
  await page.getByRole('button', { name: 'Raid next vault' }).click();
  await page.locator('.dossier-card').nth(1).click();
  await page.getByRole('button', { name: 'Raid', exact: true }).click();
  await page.waitForURL('**/attack', { timeout: 8000 }).catch(async () => {
    console.log('raid failed', (await page.locator('body').innerText()).slice(0, 300));
  });
  await page.waitForTimeout(1500);
  console.log('second raid url', page.url(), (await page.locator('body').innerText()).slice(0, 200));
  await playRaid(page);
  const second = page.getByRole('button', { name: /Find another target|Put it in your vault/ });
  if (await second.count()) await second.click();
  await page.goto(`${base}/heist`, { waitUntil: 'networkidle' });
  const soft = page.locator('.dossier-card').filter({ hasText: 'RedSpecter' }).first();
  await soft.click();
  console.log('dialog', await page.getByRole('dialog').count(), 'raid buttons', await page.getByRole('button', { name: 'Raid', exact: true }).count());
  await page.getByRole('dialog').waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Raid', exact: true }).click();
  await page.waitForTimeout(1000);
  console.log('after raid click', page.url(), (await page.locator('body').innerText()).slice(0, 500));
  console.log('demo', await page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('safe-demo-backend-v1')).attacks.map(a => ({id:a.id,status:a.status,target:a.defenderSafeId})))));
  await page.waitForURL('**/attack', { timeout: 8000 }).catch(async () => {
    console.log('third raid failed', (await page.locator('body').innerText()).slice(0, 400));
  });
  await playRaid(page);
  const third = page.getByRole('button', { name: /Find another target|Put it in your vault/ });
  if (await third.count()) await third.click();

  await page.evaluate(() => {
    const session = JSON.parse(localStorage.getItem('safe-first-session-v1') || '{}');
    session.startedAt = Date.now() - 25 * 3600_000;
    session.lockFitted = true;
    localStorage.setItem('safe-first-session-v1', JSON.stringify(session));
  });
  await page.goto(`${base}/heist`, { waitUntil: 'networkidle' });
  const expose = page.getByRole('button', { name: /Expose for/ });
  if (await expose.count()) await expose.click();
  await page.waitForTimeout(8000);
  await page.goto(`${base}/heist`, { waitUntil: 'networkidle' });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  const body = await page.locator('body').innerText();
  console.log('home after defence', body.slice(0, 400));
  const defended = /Attack repelled|Vault breached|Revenge|repelled|breached|TK earned|net loss/i.test(body);
  await browser.close();
  if (!defended) throw new Error(`${viewport.name}: defence result not shown`);
  console.log(`${viewport.name} first session ok`);
}

for (const viewport of viewports) {
  await run(viewport);
}
