/**
 * Genera iconos de app con zona segura (evita recorte en Android/iOS).
 * Android adaptive icon: contenido visible ~66% del centro.
 * iOS: esquinas redondeadas ~22%.
 *
 * Uso: node scripts/fix-assets-png.js
 */
const path = require('path');
const fs = require('fs');

/** canvas = lado del PNG; contentScale = % del logo respecto al canvas (centrado) */
const ICON_SPECS = {
  'icon.png': { canvas: 1024, contentScale: 0.72 },
  'adaptive-icon.png': { canvas: 1024, contentScale: 0.56, transparent: true },
  'splash-icon.png': { canvas: 1024, contentScale: 0.68 },
  'notification-icon.png': { canvas: 96, contentScale: 0.62, transparent: true },
  'favicon.png': { canvas: 48, contentScale: 0.78 },
};

async function buildPaddedIcon(sharp, srcBuffer, { canvas, contentScale, transparent = false }) {
  const contentSize = Math.round(canvas * contentScale);
  const bg = transparent
    ? { r: 0, g: 0, b: 0, alpha: 0 }
    : { r: 255, g: 255, b: 255, alpha: 1 };

  const logo = await sharp(srcBuffer)
    .clone()
    .resize(contentSize, contentSize, { fit: 'contain', background: bg })
    .png()
    .toBuffer();

  return sharp({
    create: {
      width: canvas,
      height: canvas,
      channels: 4,
      background: bg,
    },
  })
    .composite([{ input: logo, gravity: 'center' }])
    .png({ compressionLevel: 9 });
}

async function main() {
  let sharp;
  try {
    sharp = require('sharp');
  } catch {
    console.error('Instale sharp: npm install --save-dev sharp');
    process.exit(1);
  }

  const assetsDir = path.join(__dirname, '..', 'assets');
  const logoPath = path.join(assetsDir, 'logo-credi-crece.png');
  const logoTmp = path.join(assetsDir, 'logo-credi-crece.tmp.png');

  await sharp(logoPath)
    .rotate()
    .png({ compressionLevel: 9 })
    .toFile(logoTmp);
  await fs.promises.rename(logoTmp, logoPath);
  console.log('OK logo-credi-crece.png → PNG válido');

  const srcBuffer = await sharp(logoPath).rotate().toBuffer();
  const meta = await sharp(srcBuffer).metadata();

  for (const [name, spec] of Object.entries(ICON_SPECS)) {
    const out = path.join(assetsDir, name);
    const pipeline = await buildPaddedIcon(sharp, srcBuffer, spec);
    await pipeline.toFile(out);
    const pct = Math.round(spec.contentScale * 100);
    console.log(`OK ${name} (${meta.width}x${meta.height} → ${spec.canvas}px, logo ${pct}% centrado)`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
