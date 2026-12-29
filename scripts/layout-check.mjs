import { chromium } from 'playwright';

const base = process.env.LAYOUT_URL ?? 'http://127.0.0.1:5174';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
await page.goto(base, { waitUntil: 'networkidle' });
const clipped = await page.evaluate(() => {
  const nodes = [...document.querySelectorAll('button, h1, p, strong')];
  return nodes.filter((node) => {
    const rect = node.getBoundingClientRect();
    return rect.width > 0 && (rect.right > window.innerWidth + 1 || rect.left < -1);
  }).map((node) => node.textContent?.trim().slice(0, 40));
});
await browser.close();
if (clipped.length) {
  console.error('clipped', clipped);
  process.exit(1);
}
console.log('layout ok');
