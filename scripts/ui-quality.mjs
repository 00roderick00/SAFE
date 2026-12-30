import { chromium } from 'playwright';

const base = process.env.LAYOUT_URL ?? 'http://127.0.0.1:5174';
const viewports = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
];
const screens = [
  { name: 'opening', path: '/', setup: 'fresh' },
  { name: 'home', path: '/', setup: 'home' },
  { name: 'targets', path: '/heist', setup: 'home' },
  { name: 'history', path: '/history', setup: 'home' },
  { name: 'upgrade', path: '/upgrade', setup: 'home' },
  { name: 'leaderboard', path: '/leaderboard', setup: 'home' },
  { name: 'picker', path: '/security/pick/0', setup: 'home' },
  { name: 'friends', path: '/friends', setup: 'home' },
  { name: 'profile', path: '/profile', setup: 'home' },
  { name: 'security', path: '/security', setup: 'home' },
  { name: 'duel', path: '/duel', setup: 'home' },
];

function inspect() {
  const overflow = [];
  const nodes = [...document.querySelectorAll('h1,h2,h3,p,strong,span,button,a,label,li,dt,dd,small')];
  for (const node of nodes) {
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
    if (node.classList.contains('sr-only')) continue;
    const text = (node.textContent || '').trim();
    if (!text) continue;
    const rect = node.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    const frame = document.getElementById('root')?.getBoundingClientRect() ?? { left: 0, right: window.innerWidth, top: 0, bottom: window.innerHeight };
    const visible = rect.right > frame.left + 2 && rect.left < frame.right - 2 && rect.bottom > frame.top + 2 && rect.top < frame.bottom - 2;
    if (!visible) continue;
    let clipped = false;
    for (let ancestor = node.parentElement; ancestor; ancestor = ancestor.parentElement) {
      const ancestorStyle = getComputedStyle(ancestor);
      const ancestorRect = ancestor.getBoundingClientRect();
      const clipsX = ancestorStyle.overflowX === 'hidden' || ancestorStyle.overflowX === 'auto' || ancestorStyle.overflowX === 'scroll' || ancestorStyle.overflowX === 'clip';
      if (clipsX && (rect.right > ancestorRect.right + 2 || rect.left < ancestorRect.left - 2) && rect.left >= ancestorRect.left - 2) {
        clipped = rect.left >= ancestorRect.right - 8 || rect.right <= ancestorRect.left + 8;
        if (clipped) break;
      }
    }
    if (clipped) continue;
    if (node.scrollWidth > node.clientWidth + 2 && style.overflowX !== 'visible' && style.overflow !== 'visible') {
      overflow.push(`text overflow: "${text.slice(0, 40)}" (${Math.round(node.scrollWidth)}>${Math.round(node.clientWidth)})`);
    }
    const parent = node.parentElement;
    if (parent) {
      const parentRect = parent.getBoundingClientRect();
      const parentOverflow = getComputedStyle(parent).overflowX;
      if (rect.right > parentRect.right + 3 && parentRect.width > 0 && parentOverflow !== 'visible' && parentOverflow !== 'auto' && parentOverflow !== 'scroll') {
        overflow.push(`escapes parent: "${text.slice(0, 40)}"`);
      }
    }
    if (rect.right > frame.right + 2 || rect.left < frame.left - 2) {
      overflow.push(`escapes frame: "${text.slice(0, 40)}"`);
    }
  }

  const visibleRect = (node) => {
    const rect = node.getBoundingClientRect();
    let left = rect.left;
    let right = rect.right;
    let top = rect.top;
    let bottom = rect.bottom;
    const frame = document.getElementById('root')?.getBoundingClientRect();
    if (frame) {
      left = Math.max(left, frame.left);
      right = Math.min(right, frame.right);
      top = Math.max(top, frame.top);
      bottom = Math.min(bottom, frame.bottom);
    }
    for (let ancestor = node.parentElement; ancestor; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      const clips = ['hidden', 'auto', 'scroll', 'clip'].includes(style.overflowX) || ['hidden', 'auto', 'scroll', 'clip'].includes(style.overflowY);
      if (!clips) continue;
      const ancestorRect = ancestor.getBoundingClientRect();
      left = Math.max(left, ancestorRect.left);
      right = Math.min(right, ancestorRect.right);
      top = Math.max(top, ancestorRect.top);
      bottom = Math.min(bottom, ancestorRect.bottom);
    }
    return { left, right, top, bottom, width: right - left, height: bottom - top };
  };

  const interactive = [...document.querySelectorAll('button, a[href], input, select, [role="button"]')]
    .filter((node) => {
      const style = getComputedStyle(node);
      const rect = visibleRect(node);
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 2 && rect.height > 2;
    });
  const overlaps = [];
  for (let i = 0; i < interactive.length; i++) {
    for (let j = i + 1; j < interactive.length; j++) {
      const a = interactive[i];
      const b = interactive[j];
      if (a.contains(b) || b.contains(a)) continue;
      const ra = visibleRect(a);
      const rb = visibleRect(b);
      const x = Math.max(0, Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left));
      const y = Math.max(0, Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top));
      if (x > 4 && y > 4) {
        overlaps.push(`overlap: "${(a.textContent || a.getAttribute('aria-label') || a.tagName).trim().slice(0, 24)}" ∩ "${(b.textContent || b.getAttribute('aria-label') || b.tagName).trim().slice(0, 24)}"`);
      }
    }
  }
  return { overflow, overlaps };
}

async function prepare(page, setup) {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate((mode) => {
    localStorage.clear();
    sessionStorage.clear();
    if (mode === 'home') {
      localStorage.setItem('safe-first-session-v1', JSON.stringify({
        starterDone: true, lockFitted: true, raidsWon: 2, valuablesSeen: true, startedAt: Date.now(),
      }));
    }
  }, setup);
}

const failures = [];
const browser = await chromium.launch();
for (const viewport of viewports) {
  const page = await browser.newPage({ viewport });
  for (const screen of screens) {
    await prepare(page, screen.setup);
    await page.goto(base + screen.path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    const result = await page.evaluate(inspect);
    for (const item of result.overflow) failures.push(`${viewport.name} ${screen.name}: ${item}`);
    for (const item of result.overlaps) failures.push(`${viewport.name} ${screen.name}: ${item}`);
  }
  await page.close();
}
await browser.close();

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log('ui quality ok');
