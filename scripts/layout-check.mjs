import { chromium } from 'playwright';

const base = process.env.LAYOUT_URL ?? 'http://127.0.0.1:5174';
const browser = await chromium.launch();
const clipped = [];
for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  const page = await browser.newPage({ viewport });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('safe-first-session-v1', JSON.stringify({ starterDone: true, lockFitted: true, raidsWon: 1, valuablesSeen: true, startedAt: Date.now() }));
  });
  for (const path of ['/', '/heist']) {
    await page.goto(base + path, { waitUntil: 'networkidle' });
    const found = await page.evaluate(() => [...document.querySelectorAll('button, h1, p, strong')].filter((node) => {
      const rect = node.getBoundingClientRect();
      return rect.width > 0 && (rect.right > window.innerWidth + 1 || rect.left < -1);
    }).map((node) => node.textContent?.trim().slice(0, 40)));
    clipped.push(...found.map((item) => `${viewport.width} ${path} ${item}`));
  }
  await page.close();
}
await browser.close();
if (clipped.length) {
  console.error('clipped', clipped);
  process.exit(1);
}
console.log('layout ok');
