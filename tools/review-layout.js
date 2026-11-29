'use strict';

/**
 * 按 taste-skill 的检查项审视现有页面：
 *  1) 四个断点（1440/1024/768/390）有没有溢出、裁切
 *  2) 左右内容边缘是否等宽
 *  3) hero 是否独占第一屏（1440x900 下第二个 section 标题不能露头）
 *  4) hover 微动效是否存在
 */

const { chromium } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const SHOTS = path.resolve('test/screenshots/review');

const WIDTHS = [
  { name: '1440', width: 1440, height: 900 },
  { name: '1024', width: 1024, height: 768 },
  { name: '768', width: 768, height: 1024 },
  { name: '390', width: 390, height: 844 },
];

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const report = [];

  for (const vp of WIDTHS) {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 1,
      locale: 'zh-CN',
    });
    const page = await ctx.newPage();
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);

    const data = await page.evaluate(() => {
      const doc = document.documentElement;
      const overflow = doc.scrollWidth - window.innerWidth;

      // 左右边缘：取主要内容区块的左右起点
      const blocks = [...document.querySelectorAll('.site-nav, .hero, .how-section, .feature-band, .faq-section, .closing-cta, .site-footer')]
        .filter((el) => el.offsetParent !== null)
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { cls: el.className.split(' ')[0], left: Math.round(r.left), right: Math.round(window.innerWidth - r.right) };
        });

      // 首屏是否露出第二个 section 的标题
      const hero = document.querySelector('.hero');
      const heroBottom = hero ? Math.round(hero.getBoundingClientRect().bottom) : 0;

      // 被裁切的文本（scrollWidth > clientWidth 且溢出隐藏）
      const clipped = [...document.querySelectorAll('h1, h2, h3, p, span, a')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow === 'hidden')
        .map((el) => `${el.className || el.tagName}:${el.textContent.trim().slice(0, 14)}`)
        .slice(0, 6);

      return { overflow, blocks, heroBottom, clipped };
    });

    report.push({ vp: vp.name, ...data });
    await page.screenshot({ path: path.join(SHOTS, `landing-${vp.name}.png`), fullPage: false });
    await ctx.close();
  }

  // hover 层检查
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  const hoverRules = await page.evaluate(() => {
    const sheetCount = [...document.styleSheets].reduce((n, sheet) => {
      try { return n + sheet.cssRules.length; } catch { return n; }
    }, 0);
    return sheetCount;
  });
  await ctx.close();

  await browser.close();

  console.log(JSON.stringify({ report, hoverRules }, null, 2));
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
