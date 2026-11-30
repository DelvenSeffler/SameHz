'use strict';

/**
 * 生成 Google 能用的 favicon
 *
 * 搜索结果里的站点图标，Google 要求是正方形、边长为 48 的倍数的位图。
 * 只放 SVG 时很多情况下不显示（会退回默认地球图标）。
 *
 * 输出到 public/：
 *   favicon.ico            16/32/48 多尺寸，放根目录兜底
 *   favicon-48/96/144.png  48 的倍数，Google 首选
 *   apple-touch-icon.png   180×180，iOS 添加到主屏幕
 */

const { chromium } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const SRC = path.resolve('assets/icon.png');
const OUT = path.resolve('public');

/** 把若干 PNG 打包成 ICO（现代浏览器与 Google 都支持 PNG-in-ICO） */
function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  let offset = 6 + 16 * images.length;
  const entries = [];
  for (const image of images) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(image.size >= 256 ? 0 : image.size, 0);
    entry.writeUInt8(image.size >= 256 ? 0 : image.size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(image.buffer.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += image.buffer.length;
  }

  return Buffer.concat([header, ...entries, ...images.map((image) => image.buffer)]);
}

(async () => {
  if (!fs.existsSync(SRC)) {
    console.error('缺少源图 assets/icon.png，先跑 npm run icons');
    process.exit(1);
  }

  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const source = `data:image/png;base64,${fs.readFileSync(SRC).toString('base64')}`;

  const render = async (size) => {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<!doctype html><html><body style="margin:0;width:${size}px;height:${size}px;overflow:hidden">`
      + `<img src="${source}" width="${size}" height="${size}" style="display:block;width:${size}px;height:${size}px">`
      + '</body></html>',
      { waitUntil: 'load' },
    );
    return page.screenshot({ type: 'png', omitBackground: false });
  };

  const sizes = [16, 32, 48, 96, 144, 180, 192, 512];
  const pngs = {};
  for (const size of sizes) {
    pngs[size] = await render(size);
  }

  const write = (name, buffer) => {
    fs.writeFileSync(path.join(OUT, name), buffer);
    console.log('✓', name, `${buffer.length} B`);
  };

  write('favicon.ico', buildIco([
    { size: 16, buffer: pngs[16] },
    { size: 32, buffer: pngs[32] },
    { size: 48, buffer: pngs[48] },
  ]));

  // Google 首选 48 的倍数
  write('favicon-48.png', pngs[48]);
  write('favicon-96.png', pngs[96]);
  write('favicon-144.png', pngs[144]);
  write('apple-touch-icon.png', pngs[180]);
  write('favicon-192.png', pngs[192]);
  write('favicon-512.png', pngs[512]);

  await browser.close();
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
