// Gera todos os ícones do Scriptor a partir do logo oficial
// (S dourado de tinta com pena sobre azul-marinho).
//
// O logo em alta resolução fica no repositório como texto base64
// (assets/logo.jpg.b64, 1024×1024) porque o envio ao GitHub é só de
// arquivos de texto; os PNGs/ICO/ICNS são gerados aqui, no CI e
// localmente, e não ficam versionados.
//
// Uso:
//   node scripts/generate-icons.mjs            web/PWA + fonte do desktop
//   node scripts/generate-icons.mjs --android  idem + ícones/splash Android
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const withAndroid = process.argv.includes('--android');

// Cor de fundo do logo (amostrada do canto da arte original).
const BG = { r: 2, g: 7, b: 33, alpha: 1 };
const BG_HEX = '#020721';

const b64 = await readFile(path.join(root, 'assets/logo.jpg.b64'), 'utf8');
const logo = Buffer.from(b64.replace(/\s/g, ''), 'base64');

/** Logo quadrado cheio (sem margem) no tamanho pedido. */
// PNG com paleta: o logo tem textura fotográfica e o PNG comum fica
// pesado; com paleta o visual do ícone se mantém e o arquivo encolhe.
const PNG = { palette: true, quality: 90, compressionLevel: 9 };
const full = (size) => sharp(logo).resize(size, size).png(PNG);
/** Logo com margem sobre o fundo azul-marinho (maskable/adaptativo). */
async function padded(size, fraction) {
  const inner = Math.round(size * fraction);
  const img = await sharp(logo).resize(inner, inner).png().toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: BG } })
    .composite([{ input: img, gravity: 'center' }])
    .png(PNG);
}

/* Web/PWA: favicon PNG, ícones do manifest e apple-touch-icon. */
const webIcons = path.join(root, 'apps/web/public/icons');
await mkdir(webIcons, { recursive: true });
await full(192).toFile(path.join(webIcons, 'icon-192.png'));
await full(512).toFile(path.join(webIcons, 'icon-512.png'));
await (await padded(512, 0.78)).toFile(path.join(webIcons, 'icon-maskable-512.png'));
await full(180).toFile(path.join(webIcons, 'apple-touch-icon.png'));
await full(32).toFile(path.join(webIcons, 'favicon-32.png'));

/* Fonte 1024×1024 para o `tauri icon` gerar ICO/ICNS/PNGs do desktop. */
await mkdir(path.join(root, 'assets'), { recursive: true });
await sharp(logo).resize(1024, 1024).png().toFile(path.join(root, 'assets/logo.png'));

if (withAndroid) {
  const res = path.join(root, 'apps/mobile/android/app/src/main/res');
  const mipmaps = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
  for (const [density, size] of Object.entries(mipmaps)) {
    const dir = path.join(res, `mipmap-${density}`);
    await mkdir(dir, { recursive: true });
    await full(size).toFile(path.join(dir, 'ic_launcher.png'));
    await full(size).toFile(path.join(dir, 'ic_launcher_round.png'));
    // Primeiro plano do ícone adaptativo: logo dentro da zona segura
    // (o Android recorta as bordas conforme o formato do aparelho).
    const fg = Math.round(size * 2.25);
    await (await padded(fg, 0.72)).toFile(path.join(dir, 'ic_launcher_foreground.png'));
  }
  const splashes = {
    drawable: [480, 320],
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
    const iconSize = Math.round(Math.min(w, h) * 0.42);
    const icon = await sharp(logo).resize(iconSize, iconSize).png().toBuffer();
    await sharp({ create: { width: w, height: h, channels: 4, background: BG } })
      .composite([{ input: icon, gravity: 'center' }])
      .png(PNG)
      .toFile(path.join(out, 'splash.png'));
  }
  console.log('Ícones Android gerados em', res);
}
console.log(`Ícones gerados a partir do logo (fundo ${BG_HEX}).`);
