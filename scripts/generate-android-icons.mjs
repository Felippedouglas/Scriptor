// Gera os ícones e telas de abertura do Android a partir do ícone SVG.
// Os PNGs gerados não ficam no repositório: são criados no CI (e podem
// ser criados localmente com `npm run icons:android`).
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const svg = path.join(root, 'apps/web/public/icons/icon.svg');
const res = path.join(root, 'apps/mobile/android/app/src/main/res');
const BG = { r: 11, g: 13, b: 16, alpha: 1 };

const mipmaps = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
for (const [density, size] of Object.entries(mipmaps)) {
  const dir = path.join(res, `mipmap-${density}`);
  await mkdir(dir, { recursive: true });
  await sharp(svg).resize(size, size).png().toFile(path.join(dir, 'ic_launcher.png'));
  await sharp(svg).resize(size, size).png().toFile(path.join(dir, 'ic_launcher_round.png'));
  const fg = Math.round(size * 2.25);
  await sharp(svg).resize(fg, fg).png().toFile(path.join(dir, 'ic_launcher_foreground.png'));
}

const splashes = {
  'drawable': [480, 320],
  'drawable-land-mdpi': [480, 320],
  'drawable-land-hdpi': [800, 480],
  'drawable-land-xhdpi': [1280, 720],
  'drawable-land-xxhdpi': [1600, 960],
  'drawable-land-xxxhdpi': [1920, 1280],
  'drawable-port-mdpi': [320, 480],
  'drawable-port-hdpi': [480, 800],
  'drawable-port-xhdpi': [720, 1280],
  'drawable-port-xxhdpi': [960, 1600],
  'drawable-port-xxxhdpi': [1280, 1920],
};
for (const [dir, [w, h]] of Object.entries(splashes)) {
  const out = path.join(res, dir);
  await mkdir(out, { recursive: true });
  const iconSize = Math.round(Math.min(w, h) * 0.4);
  const icon = await sharp(svg).resize(iconSize, iconSize).png().toBuffer();
  await sharp({ create: { width: w, height: h, channels: 4, background: BG } })
    .composite([{ input: icon, gravity: 'center' }])
    .png()
    .toFile(path.join(out, 'splash.png'));
}
console.log('Ícones Android gerados em', res);
