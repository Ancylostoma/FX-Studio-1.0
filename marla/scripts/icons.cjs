#!/usr/bin/env node
/** Draws every icon from apps/web/public/favicon.svg. Run by hand after changing it; needs Playwright. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const web = path.join(__dirname, '../apps/web');
const res = path.join(web, 'android/app/src/main/res');
const logo = fs.readFileSync(path.join(web, 'public/favicon.svg'), 'utf8');
const [, defs, glyph] = logo.match(/(<defs>.*<\/defs>)<rect[^>]*>(.*)<\/svg>/);

const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${defs}${body}</svg>`;
const scaled = (k) => `<g transform="translate(256 256) scale(${k}) translate(-256 -256)">${glyph}</g>`;
const full = (k) => svg(`<rect width="512" height="512" fill="url(#g)"/>${scaled(k)}`);
const round = svg(`<circle cx="256" cy="256" r="256" fill="url(#g)"/>${scaled(0.85)}`);
const front = svg(scaled(0.56));

const jobs = [
  [path.join(web, 'public/pwa-192.png'), 192, logo],
  [path.join(web, 'public/pwa-512.png'), 512, logo],
  [path.join(web, 'public/pwa-maskable-512.png'), 512, full(0.78)],
  [path.join(web, 'public/apple-touch-icon.png'), 180, full(1)],
  [path.join(__dirname, '../extension/icon.png'), 192, logo],
];
for (const [name, k] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
  jobs.push([path.join(res, `mipmap-${name}/ic_launcher.png`), 48 * k, logo], [path.join(res, `mipmap-${name}/ic_launcher_round.png`), 48 * k, round], [path.join(res, `mipmap-${name}/ic_launcher_foreground.png`), 108 * k, front]);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const draw = async (file, width, height, image, side, background) => {
    await page.setViewportSize({ width, height });
    await page.setContent(`<style>*{margin:0}body{width:${width}px;height:${height}px;display:grid;place-items:center;background:${background}}svg{width:${side}px;height:${side}px;display:block}</style>${image}`);
    await page.screenshot({ path: file, omitBackground: background === 'transparent' });
  };
  for (const [file, size, image] of jobs) await draw(file, size, size, image, size, 'transparent');
  for (const dir of fs.readdirSync(res)) {
    const file = path.join(res, dir, 'splash.png');
    if (!fs.existsSync(file)) continue;
    const png = fs.readFileSync(file); // keeps the size it had
    const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    await draw(file, w, h, logo, Math.round(Math.min(w, h) * 0.32), '#01040f');
  }
  await browser.close();
})();
