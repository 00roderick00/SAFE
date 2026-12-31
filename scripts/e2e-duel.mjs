import { chromium } from 'playwright';

const base = process.env.LAYOUT_URL ?? 'http://127.0.0.1:5174';

async function seed(page) {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('safe-first-session-v1', JSON.stringify({
      starterDone: true, lockFitted: true, raidsWon: 2, valuablesSeen: true, startedAt: Date.now(),
    }));
  });
  await page.goto(`${base}/duel`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Duel' }).waitFor();
}

async function solveCurrent(attacker, defender) {
  await attacker.locator('.minigame-chrome').waitFor({ timeout: 20000 });
  await attacker.waitForTimeout(400);
  await defender.waitForFunction(() => window.__safeDuel?.locks?.length, null, { timeout: 15000 });
  const lock = await defender.evaluate(() => window.__safeDuel?.locks);
  const index = await attacker.evaluate(() => document.querySelectorAll('.duel-score span')[0]?.textContent ?? '');
  const cracked = Number(String(index).match(/(\d+)\//)?.[1] ?? 0);
  const current = lock?.[cracked];
  if (!current) throw new Error('missing duel lock');
  if (current.type === 'keypad') {
    const code = current.answer.join('');
    for (const digit of code) await attacker.getByRole('button', { name: `Worn key ${digit}` }).click();
    await attacker.getByRole('button', { name: 'Check code' }).click();
  } else if (current.type === 'pattern') {
    await attacker.waitForTimeout(3600);
    const pattern = current.answer;
    for (const node of pattern) {
      await attacker.evaluate((cell) => {
        document.querySelector(`button[aria-label^="Pattern node ${cell + 1}"]`)?.click();
      }, node);
    }
    await attacker.getByRole('button', { name: 'Submit' }).click();
  } else if (current.type === 'safedial') {
    for (const step of current.answer) {
      for (let turn = 0; turn < 45; turn++) {
        const label = await attacker.locator('[aria-label^="Safe dial"]').getAttribute('aria-label');
        const position = Number(label?.match(/at (\d+)/)?.[1] ?? -1);
        if (position === step.num) break;
        await attacker.keyboard.press(step.direction === 'cw' ? 'ArrowRight' : 'ArrowLeft');
      }
      await attacker.waitForTimeout(200);
    }
  }
  await attacker.waitForTimeout(800);
}

const browser = await chromium.launch();
const hostCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const guestCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const host = await hostCtx.newPage();
const guest = await guestCtx.newPage();
await seed(host);
await seed(guest);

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

await host.getByText('You 0/').first().waitFor({ timeout: 20000 });
await guest.getByText('You 0/').first().waitFor({ timeout: 20000 });
await host.waitForTimeout(3500);

for (let i = 0; i < 3; i++) {
  const hostDone = await host.getByText('You won the duel').count();
  if (hostDone) break;
  await solveCurrent(host, guest);
}
await host.getByText(/You won the duel|cracked first|Connection lost/).waitFor({ timeout: 20000 });
const hostWon = await host.getByText('You won the duel').count();
if (!hostWon) throw new Error('host did not win the duel');
await host.screenshot({ path: '/opt/cursor/artifacts/duel-live-result.png' });
await browser.close();
console.log('duel e2e ok');
