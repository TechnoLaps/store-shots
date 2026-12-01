import fs from 'node:fs';
import path from 'node:path';
import { pick } from './config.mjs';

const FONT_TYPES = { '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2' };
const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * Work out where the caption and the device go. Pure maths, so it can be tested without a browser.
 * Portrait canvases stack caption and device; landscape ones (e.g. the feature graphic) put them side by side,
 * with the caption on the reading side (left for LTR, right for RTL).
 */
export function frameLayout({ width, height, imageWidth, imageHeight, hasCaption, captionPosition = 'top', bezel = true, padding = null, rtl = false }) {
  const landscape = width > height * 1.2;
  const pad = padding ?? Math.round(Math.min(width, height) * 0.06);
  let area; // where the device must fit
  let caption = null;
  if (landscape) {
    const deviceShare = hasCaption ? 0.42 : 1;
    area = { w: Math.round(width * deviceShare) - (hasCaption ? pad : 2 * pad), h: height - 2 * pad };
  } else {
    const captionH = hasCaption ? Math.round(height * 0.2) : 0;
    area = { w: width - 2 * pad, h: height - 2 * pad - captionH - (hasCaption ? Math.round(pad / 2) : 0) };
    if (hasCaption) caption = { x: pad, w: width - 2 * pad, h: captionH, y: captionPosition === 'top' ? pad : height - pad - captionH };
  }
  const roughW = Math.min(area.w, (area.h * imageWidth) / imageHeight);
  const b = bezel ? Math.max(4, Math.round(roughW * 0.035)) : 0;
  const scale = Math.min((area.w - 2 * b) / imageWidth, (area.h - 2 * b) / imageHeight);
  const screen = { w: Math.round(imageWidth * scale), h: Math.round(imageHeight * scale) };
  const device = { w: screen.w + 2 * b, h: screen.h + 2 * b, bezel: b };

  if (landscape) {
    const deviceOnRight = !rtl;
    device.y = Math.round((height - device.h) / 2);
    device.x = !hasCaption ? Math.round((width - device.w) / 2) : deviceOnRight ? width - pad - device.w : pad;
    if (hasCaption) {
      const cw = width - device.w - 3 * pad;
      caption = { y: pad, h: height - 2 * pad, w: cw, x: deviceOnRight ? pad : device.x + device.w + pad };
    }
  } else {
    device.x = Math.round((width - device.w) / 2);
    if (!hasCaption) device.y = Math.round((height - device.h) / 2);
    else {
      // The device hugs the far edge; the caption gets all the room that is left (at least the reserved 20%).
      const gap = Math.round(pad / 2);
      const captionH = height - 2 * pad - gap - device.h;
      if (captionPosition === 'top') {
        caption.y = pad;
        caption.h = captionH;
        device.y = pad + captionH + gap;
      } else {
        device.y = pad;
        caption.y = pad + device.h + gap;
        caption.h = captionH;
      }
    }
  }
  return { landscape, pad, device, screen, caption };
}

/** The HTML page Chrome renders into a framed image. */
export function frameHtml({ frame, lang, theme, rtl, caption, image, imageWidth, imageHeight }) {
  const { width, height } = frame.size;
  const layout = frameLayout({ width, height, imageWidth, imageHeight, hasCaption: !!caption, captionPosition: frame.captionPosition, bezel: frame.bezel, padding: frame.padding, rtl });
  const { device, screen, caption: box } = layout;

  let fontFamily = pick(frame.font, lang);
  let fontFace = '';
  const fontFile = frame.fontFile && (typeof frame.fontFile === 'string' ? frame.fontFile : pick(frame.fontFile, lang));
  if (fontFile) {
    const type = FONT_TYPES[path.extname(fontFile).toLowerCase()] ?? 'font/ttf';
    fontFace = `@font-face { font-family: "store-shots-caption"; src: url(data:${type};base64,${fs.readFileSync(fontFile).toString('base64')}); }`;
    fontFamily = `"store-shots-caption", ${fontFamily}`;
  }
  const fontSize = frame.fontSize ?? Math.round(Math.min(width, height) * (layout.landscape ? 0.075 : 0.068));
  const radius = device.bezel ? Math.round(device.bezel * 2.6) : Math.round(screen.w * 0.045);
  const screenRadius = device.bezel ? Math.round(device.bezel * 1.6) : radius;
  const text = caption ? escapeHtml(caption).replace(/\n/g, '<br>') : '';

  return `<!doctype html>
<html lang="${escapeHtml(lang)}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>
${fontFace}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${width}px; height: ${height}px; overflow: hidden; }
body { background: ${pick(frame.background, theme)}; position: relative; }
.caption { position: absolute; left: ${box?.x ?? 0}px; top: ${box?.y ?? 0}px; width: ${box?.w ?? 0}px; height: ${box?.h ?? 0}px;
  display: flex; align-items: center; justify-content: center; text-align: center; overflow: hidden;
  color: ${pick(frame.color, theme)}; font-family: ${fontFamily}; font-weight: ${frame.fontWeight}; font-size: ${fontSize}px; line-height: 1.2; }
${layout.landscape ? '.caption { justify-content: flex-start; text-align: start; }' : ''}
.device { position: absolute; left: ${device.x}px; top: ${device.y}px; width: ${device.w}px; height: ${device.h}px;
  padding: ${device.bezel}px; border-radius: ${radius}px; background: ${device.bezel ? pick(frame.bezelColor, theme) : 'transparent'};
  box-shadow: 0 ${Math.round(device.h * 0.02)}px ${Math.round(device.h * 0.05)}px rgba(0,0,0,.35); }
.device img { display: block; width: ${screen.w}px; height: ${screen.h}px; border-radius: ${screenRadius}px; }
</style></head><body>
${caption ? `<div class="caption"><div class="text">${text}</div></div>` : ''}
<div class="device"><img src="${image}" alt=""></div>
<script>
  // Shrink the caption until it fits its box (long translations, three-line captions).
  window.__fit = async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
    const box = document.querySelector('.caption');
    if (!box) return;
    let size = parseFloat(getComputedStyle(box).fontSize);
    while ((box.scrollHeight > box.clientHeight || box.scrollWidth > box.clientWidth) && size > 12) {
      size -= 2;
      box.style.fontSize = size + 'px';
    }
  };
</script></body></html>`;
}

/** Render one framed image with Chrome. `page` is a spare tab of the same browser. */
export async function renderFrame(page, { frame, lang, theme, rtl, caption, screenshot, imageWidth, imageHeight, file }) {
  const image = `data:image/png;base64,${Buffer.from(screenshot).toString('base64')}`;
  await page.setViewport({ width: frame.size.width, height: frame.size.height, deviceScaleFactor: 1 });
  await page.setContent(frameHtml({ frame, lang, theme, rtl, caption, image, imageWidth, imageHeight }), { waitUntil: 'load' });
  await page.evaluate(() => window.__fit());
  await page.screenshot({ path: file });
}
