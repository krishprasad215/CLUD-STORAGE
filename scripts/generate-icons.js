import fs from "fs";
import zlib from "zlib";
import path from "path";

// CRC32 implementation for PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function createChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcPayload = Buffer.concat([typeBuf, data]);
  const crcVal = crc32(crcPayload);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crcVal, 0);

  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function createPNG(width, height, drawPixelFn) {
  // RGBA 8-bit, 4 bytes per pixel + 1 filter byte per row
  const rowStride = 1 + width * 4;
  const rawData = Buffer.alloc(height * rowStride);

  for (let y = 0; y < height; y++) {
    const rowOffset = y * rowStride;
    rawData[rowOffset] = 0; // Filter type 0 (None)
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = drawPixelFn(x, y, width, height);
      const pxOffset = rowOffset + 1 + x * 4;
      rawData[pxOffset] = r;
      rawData[pxOffset + 1] = g;
      rawData[pxOffset + 2] = b;
      rawData[pxOffset + 3] = a;
    }
  }

  const deflated = zlib.deflateSync(rawData, { level: 9 });

  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  return Buffer.concat([
    sig,
    createChunk("IHDR", ihdr),
    createChunk("IDAT", deflated),
    createChunk("IEND", Buffer.alloc(0)),
  ]);
}

// Crisp geometric renderer for Aegis Vault shield + lock icon
function aegisVaultPainter(x, y, width, height, isMaskable = false) {
  const nx = x / width;
  const ny = y / height;

  // Background dark obsidian gradient
  let bgR = 14 + (9 - 14) * ny;
  let bgG = 18 + (11 - 18) * ny;
  let bgB = 28 + (15 - 28) * ny;

  // Maskable uses full bleed background without rounded cutout
  const cornerR = isMaskable ? 0 : 0.22;
  const cx = nx - 0.5;
  const cy = ny - 0.5;

  // Rounded squircle mask for non-maskable
  if (!isMaskable) {
    const dx = Math.max(0, Math.abs(cx) - (0.5 - cornerR));
    const dy = Math.max(0, Math.abs(cy) - (0.5 - cornerR));
    if (Math.hypot(dx, dy) > cornerR) {
      return [0, 0, 0, 0];
    }
  }

  // Shield parameters (scale within safe-zone for maskable)
  const scale = isMaskable ? 0.72 : 0.86;
  const sx = (nx - 0.5) / scale + 0.5;
  const sy = (ny - 0.5) / scale + 0.5;

  let r = Math.round(bgR);
  let g = Math.round(bgG);
  let b = Math.round(bgB);
  let a = 255;

  // Concentric vault rings
  const distCenter = Math.hypot(sx - 0.5, sy - 0.5);
  if (
    Math.abs(distCenter - 0.38) < 0.003 ||
    Math.abs(distCenter - 0.3) < 0.003 ||
    Math.abs(distCenter - 0.22) < 0.003
  ) {
    r = Math.min(255, r + 24);
    g = Math.min(255, g + 28);
    b = Math.min(255, b + 36);
  }

  // Inside shield?
  // Shield top points: (0.24, 0.26) to (0.5, 0.16) to (0.76, 0.26)
  // Curves down to (0.5, 0.84)
  if (sx >= 0.22 && sx <= 0.78 && sy >= 0.16 && sy <= 0.86) {
    const shieldWidthAtY =
      sy < 0.26
        ? 0.26 + (sy - 0.16) * 2.8
        : sy < 0.55
          ? 0.28
          : 0.28 * Math.max(0, 1 - Math.pow((sy - 0.55) / 0.31, 1.8));

    const distFromCenter = Math.abs(sx - 0.5);

    if (distFromCenter <= shieldWidthAtY) {
      // Shield fill gradient
      const shieldT = (sy - 0.16) / 0.7;
      r = Math.round(36 + (17 - 36) * shieldT);
      g = Math.round(43 + (20 - 43) * shieldT);
      b = Math.round(58 + (28 - 58) * shieldT);

      // Amber inner accent contour
      const innerW = shieldWidthAtY - 0.024;
      if (Math.abs(distFromCenter - innerW) < 0.008 && sy >= 0.2) {
        // Gold/Amber border
        r = 245;
        g = 158;
        b = 11;
      }

      // Vault Lock body
      if (sx >= 0.39 && sx <= 0.61 && sy >= 0.44 && sy <= 0.64) {
        // Dark vault core
        r = 9;
        g = 11;
        b = 15;

        // Gold border of lock
        if (
          sx <= 0.405 ||
          sx >= 0.595 ||
          sy <= 0.455 ||
          sy >= 0.625
        ) {
          r = 245;
          g = 158;
          b = 11;
        }

        // Keyhole
        const dKey = Math.hypot(sx - 0.5, sy - 0.52);
        if (dKey < 0.022) {
          r = 251;
          g = 191;
          b = 36;
        } else if (Math.abs(sx - 0.5) < 0.012 && sy >= 0.53 && sy <= 0.58) {
          r = 251;
          g = 191;
          b = 36;
        }
      }

      // Lock shackle (curved arch above 0.44)
      if (sy >= 0.32 && sy <= 0.45) {
        const shackleR = Math.hypot(sx - 0.5, sy - 0.38);
        if (shackleR >= 0.05 && shackleR <= 0.076 && sy <= 0.44) {
          r = 251;
          g = 191;
          b = 36;
        }
      }
    }
  }

  return [r, g, b, a];
}

const publicDir = path.resolve(process.cwd(), "public");
if (!fs.existsSync(publicDir)) {
  fs.mkdirSync(publicDir, { recursive: true });
}

// 1. pwa-192x192.png
fs.writeFileSync(
  path.join(publicDir, "pwa-192x192.png"),
  createPNG(192, 192, (x, y, w, h) => aegisVaultPainter(x, y, w, h, false))
);

// 2. pwa-512x512.png
fs.writeFileSync(
  path.join(publicDir, "pwa-512x512.png"),
  createPNG(512, 512, (x, y, w, h) => aegisVaultPainter(x, y, w, h, false))
);

// 3. pwa-maskable-512x512.png (10-15% safe margin)
fs.writeFileSync(
  path.join(publicDir, "pwa-maskable-512x512.png"),
  createPNG(512, 512, (x, y, w, h) => aegisVaultPainter(x, y, w, h, true))
);

// 4. apple-touch-icon.png (180x180 for iOS Safari)
fs.writeFileSync(
  path.join(publicDir, "apple-touch-icon.png"),
  createPNG(180, 180, (x, y, w, h) => aegisVaultPainter(x, y, w, h, false))
);

// 5. favicon.ico (can be a 48x48 PNG embedded as ICO or 48x48 PNG)
// Standard browser fallback: write 48x48 PNG as favicon.ico (modern browsers accept PNG formatted .ico)
fs.writeFileSync(
  path.join(publicDir, "favicon.ico"),
  createPNG(48, 48, (x, y, w, h) => aegisVaultPainter(x, y, w, h, false))
);

console.log("PWA icon assets generated successfully in public/");
