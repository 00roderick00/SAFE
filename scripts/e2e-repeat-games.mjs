import { chromium } from 'playwright';

const base = process.env.LAYOUT_URL ?? 'http://127.0.0.1:5174';

async function solveRaid(page) {
  for (let i = 0; i < 5; i++) {
    const text = await page.locator('body').innerText();
    if (/Put it in your vault|Find another target|you won|you lost|vault sealed/i.test(text)) return text;
    await page.waitForFunction(() => {
      const text = document.body.innerText;
      if (/Put it in your vault|Find another target|you won|you lost|vault sealed/i.test(text)) return true;
      return Boolean(window.__safeLock?.moduleType) && Boolean(document.querySelector('.minigame-chrome'));
    }, null, { timeout: 15000 });
    if (/Put it in your vault|Find another target|you won|you lost|vault sealed/i.test(await page.locator('body').innerText())) {
      return page.locator('body').innerText();
    }
    const lock = await page.evaluate(() => window.__safeLock);
    console.log('raid lock', lock.moduleType, page.url());
    if (lock.moduleType === 'pattern') {
      await page.waitForTimeout(3600);
      for (const node of lock.answer) {
        await page.evaluate((index) => document.querySelector(`button[aria-label^="Pattern node ${index + 1}"]`)?.click(), node);
      }
      await page.getByRole('button', { name: 'Submit' }).click();
    } else if (lock.moduleType === 'keypad') {
      for (const digit of String(lock.answer)) await page.getByRole('button', { name: `Worn key ${digit}` }).click();
      await page.getByRole('button', { name: 'Check code' }).click();
    } else if (lock.moduleType === 'colorcode') {
      await page.waitForTimeout(800);
      const names = ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple'];
      for (const index of lock.answer) await page.getByRole('button', { name: new RegExp(`^${names[index]}`) }).click();
      await page.getByRole('button', { name: 'Submit' }).click();
    } else if (lock.moduleType === 'safedial') {
      for (const target of lock.answer) {
        for (let turn = 0; turn < 45; turn++) {
          const label = await page.locator('[aria-label^="Safe dial"]').getAttribute('aria-label');
          if (Number(label?.match(/at (\d+)/)?.[1]) === target) break;
          const body = await page.locator('body').innerText();
          const clockwise = body.includes(`Clockwise to ${target}`) && !body.includes(`Counterclockwise to ${target}`);
          await page.keyboard.press(clockwise ? 'ArrowRight' : 'ArrowLeft');
        }
      }
    } else {
      throw new Error(`no solver for ${lock.moduleType}`);
    }
    await page.waitForFunction(
      () => /Put it in your vault|Find another target|you won|you lost|vault sealed|Loading lock|Pattern Lock|Keypad|Safe Dial|Color Code/i.test(document.body.innerText),
      null,
      { timeout: 15000 },
    ).catch(() => undefined);
    await page.waitForTimeout(800);
  }
  return page.locator('body').innerText();
}

async function raidFromHome(page, cardIndex) {
  await page.goto(`${base}/heist`, { waitUntil: 'networkidle' });
  await page.locator('.dossier-card').nth(cardIndex).click();
  await page.getByRole('dialog').waitFor({ timeout: 8000 });
  await page.getByRole('button', { name: 'Raid', exact: true }).click();
  await page.waitForURL('**/attack', { timeout: 10000 });
  return solveRaid(page);
}

async function seedHome(page) {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('safe-first-session-v1', JSON.stringify({
      starterDone: true, lockFitted: true, raidsWon: 2, valuablesSeen: true, startedAt: Date.now(),
    }));
  });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Home' }).waitFor();
}

async function pair(host, guest) {
  await host.goto(`${base}/duel`, { waitUntil: 'networkidle' });
  await guest.goto(`${base}/duel`, { waitUntil: 'networkidle' });
  await host.getByRole('button', { name: 'Show my code' }).click();
  await host.locator('[data-duel-code]').waitFor({ timeout: 15000 });
  const offer = await host.locator('[data-duel-code]').getAttribute('data-duel-code');
  await guest.getByRole('button', { name: 'Scan a friend’s code' }).click();
  await guest.getByLabel('Paste code').fill(offer ?? '');
  await guest.getByRole('button', { name: 'Use pasted code' }).click();
  await guest.locator('[data-duel-code]').waitFor({ timeout: 15000 });
  const answer = await guest.locator('[data-duel-code]').getAttribute('data-duel-code');
  await host.getByLabel('Paste code').fill(answer ?? '');
  await host.getByRole('button', { name: 'Use pasted reply' }).click();
  await host.getByText(/You 0\//).first().waitFor({ timeout: 20000 });
  await host.waitForTimeout(3500);
}

async function solveDuel(attacker, defender) {
  await attacker.locator('.minigame-chrome').waitFor({ timeout: 20000 });
  await defender.waitForFunction(() => window.__safeDuel?.locks?.length, null, { timeout: 15000 });
  const locks = await defender.evaluate(() => window.__safeDuel.locks);
  const cracked = Number((await attacker.locator('.duel-score span').first().innerText()).match(/(\d+)\//)?.[1] ?? 0);
  const current = locks[cracked];
  if (!current) throw new Error(`missing duel lock ${cracked}`);
  if (current.type === 'keypad') {
    for (const digit of current.answer.join('')) await attacker.getByRole('button', { name: `Worn key ${digit}` }).click();
    await attacker.getByRole('button', { name: 'Check code' }).click();
  } else if (current.type === 'pattern') {
    await attacker.waitForTimeout(3600);
    for (const node of current.answer) {
      await attacker.evaluate((cell) => document.querySelector(`button[aria-label^="Pattern node ${cell + 1}"]`)?.click(), node);
    }
    await attacker.getByRole('button', { name: 'Submit' }).click();
  } else if (current.type === 'safedial') {
    for (const step of current.answer) {
      for (let turn = 0; turn < 45; turn++) {
        const label = await attacker.locator('[aria-label^="Safe dial"]').getAttribute('aria-label');
        if (Number(label?.match(/at (\d+)/)?.[1]) === step.num) break;
        await attacker.keyboard.press(step.direction === 'cw' ? 'ArrowRight' : 'ArrowLeft');
      }
      await attacker.waitForTimeout(150);
    }
  } else {
    throw new Error(`no duel solver for ${current.type}`);
  }
  await attacker.waitForTimeout(900);
}

async function winDuel(host, guest) {
  for (let i = 0; i < 4; i++) {
    if (await host.getByText('You won the duel').count()) return;
    await solveDuel(host, guest);
  }
  await host.getByText('You won the duel').waitFor({ timeout: 15000 });
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.on('pageerror', (error) => { throw error; });

// First raid loss must not trap the player on a dead starter button.
await page.goto(base, { waitUntil: 'networkidle' });
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
await page.reload({ waitUntil: 'networkidle' });
await page.getByRole('button', { name: 'Crack this vault' }).click();
await page.waitForTimeout(22000);
await page.getByRole('button', { name: 'Find another target' }).click();
await page.getByRole('heading', { name: 'Home' }).waitFor({ timeout: 8000 });
const secondAfterLoss = await raidFromHome(page, 1);
if (!/Find another target|you won|you lost|vault sealed/i.test(secondAfterLoss)) {
  throw new Error('second raid after a starter loss did not finish');
}

// Win path, then another raid.
await page.goto(base, { waitUntil: 'networkidle' });
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
await page.reload({ waitUntil: 'networkidle' });
await page.getByRole('button', { name: 'Crack this vault' }).click();
await solveRaid(page);
await page.getByRole('button', { name: 'Put it in your vault' }).click();
await page.getByRole('button', { name: 'Put it on the vault' }).click();
await page.getByRole('heading', { name: 'Home' }).waitFor();
const secondAfterWin = await raidFromHome(page, 1);
if (!/Find another target|you won|you lost|vault sealed/i.test(secondAfterWin)) {
  throw new Error('second raid after a starter win did not finish');
}
const leave = page.getByRole('button', { name: /Find another target|Leave heist/ });
if (await leave.count()) await leave.click();

// Duel, rematch, then a fresh second duel.
const guestCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const guest = await guestCtx.newPage();
await seedHome(page);
await seedHome(guest);
await page.getByRole('button', { name: 'Duel a friend' }).click();
await guest.getByRole('button', { name: 'Duel a friend' }).click();
await pair(page, guest);
await winDuel(page, guest);
await page.getByRole('button', { name: 'Rematch' }).click();
await page.waitForTimeout(4000);
await winDuel(page, guest);
await page.locator('button.btn-secondary', { hasText: 'Back to vault' }).click();
await page.getByRole('heading', { name: 'Home' }).waitFor();

await seedHome(page);
await seedHome(guest);
await page.getByRole('button', { name: 'Duel a friend' }).click();
await guest.getByRole('button', { name: 'Duel a friend' }).click();
await pair(page, guest);
await page.getByText(/You 0\//).first().waitFor({ timeout: 20000 });
await guest.close();
await page.getByText('Connection lost').waitFor({ timeout: 20000 });
await page.getByRole('button', { name: 'Start again' }).click();
await page.getByRole('button', { name: 'Show my code' }).waitFor();
await page.getByLabel('Back to vault').click();
await page.getByRole('heading', { name: 'Home' }).waitFor();
const raidAfterDuel = await raidFromHome(page, 0);
if (!/Find another target|you won|you lost|vault sealed/i.test(raidAfterDuel)) {
  throw new Error('raid after a duel did not finish');
}

await guestCtx.close();
await browser.close();
console.log('repeat games e2e ok');
