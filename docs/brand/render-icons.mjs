// Renders the EarthQuiz icon sizes from the master JPEG in headless Chromium (no image tools needed).
// node docs/brand/render-icons.mjs docs/brand/earthquiz-logo-master.jpg <outDir> 1010 1000 880
// (centre x, centre y, radius of the circle cut, in master pixels). Copy logo.webp (192 px, shown at 40–56 CSS px, sharp on 3× screens) to src/ui/, the rest to public/.
// The web app manifest's icons (public/manifest.webmanifest): favicon.png (192 px) and icon-512.png (the round logo),
// and icon-maskable-512.png (on paper, the logo inside the 80% safe circle that Android's masks keep).
import { chromium } from 'playwright';
import fs from 'node:fs';
const [, , src, outDir, cx, cy, r] = process.argv;
const img = 'data:image/jpeg;base64,' + fs.readFileSync(src).toString('base64');
const wordmark = 'data:image/webp;base64,' + fs.readFileSync(new URL('earthquiz-wordmark-master.webp', import.meta.url)).toString('base64');
const font = 'data:font/woff2;base64,' + fs.readFileSync(new URL('../../node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-normal.woff2', import.meta.url)).toString('base64');
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(`<style>@font-face{font-family:SS4;src:url(${font}) format('woff2');font-weight:200 900}</style><div style="font-family:SS4">x</div>`);
const out = await page.evaluate(async ({ img, wordmark, cx, cy, r }) => {
  await document.fonts.load('600 100px SS4');
  const im = new Image(); im.src = img; await im.decode();
  const probe = document.createElement('canvas'); probe.width = probe.height = 1;
  probe.getContext('2d').drawImage(im, 20, 20, 1, 1, 0, 0, 1, 1);
  const [pr, pg, pb] = probe.getContext('2d').getImageData(0, 0, 1, 1).data;
  const PAPER = `rgb(${pr},${pg},${pb})`; // the master's own paper tone, so no seam shows
  // Progressive halving for a clean downscale.
  const scaled = (sx, sy, sw, sh, size) => {
    let c = document.createElement('canvas'); c.width = sw; c.height = sh;
    c.getContext('2d').drawImage(im, sx, sy, sw, sh, 0, 0, sw, sh);
    while (c.width / 2 >= size) {
      const n = document.createElement('canvas'); n.width = Math.round(c.width / 2); n.height = Math.round(c.height / 2);
      const g = n.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, n.width, n.height); c = n;
    }
    const f = document.createElement('canvas'); f.width = size; f.height = size;
    const g = f.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, size, size);
    return f;
  };
  const crop = (pad = 1) => [cx - r * pad, cy - r * pad, 2 * r * pad, 2 * r * pad];
  const circle = (size, type = 'image/png') => {
    const s = scaled(...crop(), size);
    const c = document.createElement('canvas'); c.width = size; c.height = size;
    const g = c.getContext('2d');
    g.beginPath(); g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); g.clip();
    g.fillStyle = PAPER; g.fillRect(0, 0, size, size); g.drawImage(s, 0, 0);
    return c.toDataURL(type, 0.9);
  };
  const square = (size, pad) => {
    const c = document.createElement('canvas'); c.width = size; c.height = size;
    const g = c.getContext('2d'); g.fillStyle = PAPER; g.fillRect(0, 0, size, size);
    const inner = Math.round(size * pad);
    g.drawImage(scaled(...crop(), inner), (size - inner) / 2, (size - inner) / 2);
    return c.toDataURL('image/png');
  };
  // The picture shown when a link is shared: the name with the globe as its Q (WM, 29 Dec 2026), from WM's own picture,
  // as ui/Wordmark.tsx is traced for small sizes. Multiplied onto the paper, so its light lines are the paper's.
  const og = async () => {
    const name = new Image(); name.src = wordmark; await name.decode();
    const c = document.createElement('canvas'); c.width = 1200; c.height = 630;
    const g = c.getContext('2d'); g.fillStyle = PAPER; g.fillRect(0, 0, 1200, 630);
    g.imageSmoothingQuality = 'high'; g.globalCompositeOperation = 'multiply';
    const [x, y, w, h] = [134, 365, 1734, 396]; // the name in the picture, with the pin's foot
    g.drawImage(name, x, y, w, h, 120, 160, 960, (960 * h) / w);
    g.globalCompositeOperation = 'source-over';
    // The picture's whites aren't all quite white: what is nearly the paper becomes the paper, so no rim shows.
    const px = g.getImageData(0, 0, 1200, 630);
    for (let i = 0; i < px.data.length; i += 4) {
      if ([pr, pg, pb].every((v, k) => Math.abs(px.data[i + k] - v) < 16)) px.data.set([pr, pg, pb], i);
    }
    g.putImageData(px, 0, 0);
    g.fillStyle = '#66605c'; g.font = '400 50px SS4'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('Daily geography quizzes', 600, 456);
    return c.toDataURL('image/png');
  };
  return { logo: circle(192, 'image/webp'), fav32: circle(32), fav64: circle(192), apple: square(180, 0.86), og: await og(), preview: circle(512),
    icon512: circle(512), maskable: square(512, 0.76) };
}, { img, wordmark, cx: +cx, cy: +cy, r: +r });
await browser.close();
const save = (name, url) => fs.writeFileSync(`${outDir}/${name}`, Buffer.from(url.split(',')[1], 'base64'));
save('logo.webp', out.logo); save('favicon-32.png', out.fav32); save('favicon.png', out.fav64);
save('apple-touch-icon.png', out.apple); save('og-image.png', out.og); save('preview-512.png', out.preview);
save('icon-512.png', out.icon512); save('icon-maskable-512.png', out.maskable);
console.log('done');
