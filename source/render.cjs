// Renders the profile images from cards.html into ../profile/assets.
//
//   node source/render.cjs               all images
//   env STILLS=1 node source/render.cjs  skip the animated banner
//
// Needs Playwright with Chromium ($PLAYWRIGHT, or a plain `require('playwright')`) and ffmpeg with libwebp for the animation.
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const quantize = require('./quantize.cjs');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const OUT = path.join(__dirname, '..', 'profile', 'assets');
const SIZES = [{ suffix: '', width: 900, scale: 1.5 }, { suffix: '-phone', width: 430, scale: 1.8 }];
const FPS = 15;
const QUALITY = 66;
const TABS = Math.min(4, os.cpus().length);
const size = (file) => Math.round(fs.statSync(file).size / 1024) + ' KB';

async function open(browser, width, scale) {
  const page = await browser.newPage({ viewport: { width, height: 1000 }, deviceScaleFactor: scale });
  await page.goto('file://' + path.join(__dirname, 'cards.html'));
  await page.evaluate(() => document.fonts.ready);
  return page;
}

async function animate(browser, card, { suffix, width, scale }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lucel-profile-'));
  const total = card.seconds * FPS;
  let next = 0;
  await Promise.all(Array.from({ length: TABS }, async () => {
    const page = await open(browser, width, scale);
    const el = await page.$('#' + card.id);
    while (next < total) {
      const n = next++;
      await page.evaluate((t) => window.frame(t), n / FPS);
      await el.screenshot({ path: path.join(dir, String(n).padStart(4, '0') + '.png'), omitBackground: true });
    }
    await page.close();
  }));
  const file = path.join(OUT, card.id + suffix + '.webp');
  const args = ['-y', '-v', 'error', '-framerate', String(FPS), '-i', path.join(dir, '%04d.png'), '-c:v', 'libwebp_anim', '-pix_fmt', 'yuva420p', '-quality', String(QUALITY), '-compression_level', '4', '-loop', '0', file];
  await new Promise((resolve, reject) => spawn('ffmpeg', args, { stdio: 'inherit' }).on('error', reject).on('close', (code) => (code ? reject(new Error('ffmpeg failed')) : resolve())));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(path.basename(file), total + ' frames', size(file));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  await Promise.all(SIZES.map(async (variant) => {
    const page = await open(browser, variant.width, 2);
    const cards = await page.$$eval('section.frame', (all) => all.map((s) => ({ id: s.id, phone: 'phone' in s.dataset, seconds: +s.dataset.loop || 0 })));
    for (const card of cards) {
      if (variant.suffix && !card.phone) continue;
      const file = path.join(OUT, card.id + variant.suffix + '.png');
      fs.writeFileSync(file, quantize(await (await page.$('#' + card.id)).screenshot({ type: 'png', omitBackground: true })));
      console.log(path.basename(file), size(file));
      if (card.seconds && !process.env.STILLS) await animate(browser, card, variant);
    }
  }));
  await browser.close();
})().catch((error) => { console.error(error.message); process.exit(1); });
