/**
 * Writes the FireTrace mark, wordmarks, favicon set, manifest icons, and
 * 1200×630 OG cards. Rasterising happens here with resvg. No image host.
 *
 *   node --experimental-strip-types scripts/build-brand.mjs
 *   node --experimental-strip-types scripts/build-brand.mjs --province "Huế" \
 *     --article-title "Mùa khô" --article-body "Điểm nhiệt trong tuần."
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { createRequire } from "node:module";
import { palette } from "../src/brand/palette.ts";

const require = createRequire(path.join(path.dirname(fileURLToPath(import.meta.url)), "../package.json"));
const { Resvg } = require("@resvg/resvg-js");

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(webRoot, "public");
const fontFiles = path.join(webRoot, "node_modules/@fontsource/be-vietnam-pro/files");

const lightMark = { tile: palette.ink, trace: palette.bgElevated, ember: palette.heat[4], core: palette.heat[0] };
const darkMark = { tile: palette.bg, trace: palette.ink, ember: palette.heat[4], core: palette.heat[0] };

const latinRange = "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";
const vietRange = "U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB";

function arg(name, fallback) {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : "";
  return value && !value.startsWith("--") ? value : fallback;
}

function woffToSfnt(buf) {
  if (buf.toString("ascii", 0, 4) !== "wOFF") throw new Error("expected a woff font");
  const flavor = buf.subarray(4, 8);
  const numTables = buf.readUInt16BE(12);
  const tables = [];
  for (let i = 0; i < numTables; i += 1) {
    const offset = 44 + i * 20;
    const tag = buf.toString("ascii", offset, offset + 4);
    const start = buf.readUInt32BE(offset + 4);
    const compLength = buf.readUInt32BE(offset + 8);
    const origLength = buf.readUInt32BE(offset + 12);
    const checksum = buf.readUInt32BE(offset + 16);
    const slice = buf.subarray(start, start + compLength);
    const data = compLength === origLength ? Buffer.from(slice) : inflateSync(slice);
    tables.push({ tag, data, checksum });
  }
  tables.sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
  const searchRange = 2 ** Math.floor(Math.log2(numTables)) * 16;
  const header = Buffer.alloc(12 + numTables * 16);
  flavor.copy(header, 0);
  header.writeUInt16BE(numTables, 4);
  header.writeUInt16BE(searchRange, 6);
  header.writeUInt16BE(Math.floor(Math.log2(numTables)), 8);
  header.writeUInt16BE(numTables * 16 - searchRange, 10);
  let cursor = header.length;
  const blobs = [header];
  tables.forEach((table, index) => {
    const record = 12 + index * 16;
    header.write(table.tag, record, 4, "ascii");
    header.writeUInt32BE(table.checksum >>> 0, record + 4);
    header.writeUInt32BE(cursor, record + 8);
    header.writeUInt32BE(table.data.length, record + 12);
    const pad = (4 - (table.data.length % 4)) % 4;
    blobs.push(table.data, Buffer.alloc(pad));
    cursor += table.data.length + pad;
  });
  return Buffer.concat(blobs);
}

function loadFonts() {
  const dir = mkdtempSync(path.join(tmpdir(), "firetrace-brand-"));
  const names = [
    "be-vietnam-pro-latin-400-normal",
    "be-vietnam-pro-vietnamese-400-normal",
    "be-vietnam-pro-latin-600-normal",
    "be-vietnam-pro-vietnamese-600-normal",
  ];
  const files = names.map((name) => {
    const ttf = path.join(dir, `${name}.ttf`);
    writeFileSync(ttf, woffToSfnt(readFileSync(path.join(fontFiles, `${name}.woff`))));
    return ttf;
  });
  return { dir, files };
}

function symbol({ tile, trace, ember, core }) {
  return `
    <rect width="64" height="64" rx="14" fill="${tile}"/>
    <path d="M10 47c6.5-1 11-7 15.5-12" fill="none" stroke="${trace}" stroke-width="4.25" stroke-linecap="round"/>
    <path fill="${ember}" d="M40 12c1.4 6.2 10.2 9.2 10.2 18.6A10.2 10.2 0 0 1 29.8 30.6c0-6 3.1-9.6 5-12.6.9 2.8 2.4 4.1 3.7 4.1-.2-4.6.2-8.2 1.5-10.1z"/>
    <path fill="${core}" d="M39.2 28.2c.8 2.2 2.8 3.6 2.8 6.2a3.8 3.8 0 0 1-7.6 0c0-2 .7-3.4 1.5-4.6.4 1.1 1.1 1.6 1.6 1.6.1-1.4.3-2.4.7-3.2z"/>
  `;
}

function markDocument(colors) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="FireTrace">
  ${symbol(colors)}
</svg>
`;
}

function escapeXml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function faceCss(weight, subset, range) {
  const file = path.join(fontFiles, `be-vietnam-pro-${subset}-${weight}-normal.woff2`);
  const data = readFileSync(file).toString("base64");
  return `@font-face{font-family:"Be Vietnam Pro";font-style:normal;font-weight:${weight};src:url("data:font/woff2;base64,${data}") format("woff2");unicode-range:${range};}`;
}

function embeddedFaces(weights, subsets = ["latin", "vietnamese"]) {
  return weights
    .flatMap((weight) =>
      subsets.map((subset) => faceCss(weight, subset, subset === "latin" ? latinRange : vietRange)),
    )
    .join("");
}

function raster(svg, width, fonts, background) {
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: width },
    background,
    font: { fontFiles: fonts, loadSystemFonts: false },
    textRendering: 2,
    shapeRendering: 2,
  });
  return resvg.render().asPng();
}

function textWidth(text, family, size, fonts) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="400"><text x="0" y="240" font-family="${family}" font-size="${size}">${escapeXml(text)}</text></svg>`;
  const box = new Resvg(svg, { font: { fontFiles: fonts, loadSystemFonts: false } }).getBBox();
  return box?.width ?? size * text.length * 0.5;
}

function ico(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let cursor = 6 + images.length * 16;
  const entries = images.map(({ size, png }) => {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(cursor, 12);
    cursor += png.length;
    return entry;
  });
  return Buffer.concat([header, ...entries, ...images.map((image) => image.png)]);
}

function iconSvg(size, { background, colors, scale }) {
  const mark = 64 * scale;
  const offset = (size - mark) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <rect width="${size}" height="${size}" fill="${background}"/>
    <g transform="translate(${offset} ${offset}) scale(${scale})">${symbol(colors)}</g>
  </svg>`;
}

function wordmarkSvg(colors, textFill, fonts) {
  const family = "Be Vietnam Pro SemiBold";
  const size = 36;
  const width = Math.ceil(textWidth("FireTrace", family, size, fonts));
  // The weight-600 face draws wider than the measured box. Leave room so the last e is not cut off.
  const viewWidth = 80 + width + 48;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewWidth} 64" role="img" aria-label="FireTrace">
  <style>${embeddedFaces([600], ["latin"])}</style>
  ${symbol(colors)}
  <text x="80" y="44" fill="${textFill}" font-family="Be Vietnam Pro" font-weight="600" font-size="${size}">FireTrace</text>
</svg>
`;
}

function ogDocument({ kicker, title, lines, fonts }) {
  const semi = "Be Vietnam Pro SemiBold";
  let titleSize = 64;
  while (titleSize > 40 && textWidth(title, semi, titleSize, fonts) > 1040) titleSize -= 2;
  const titleY = 318;
  const lineHeight = 40;
  const bodyStart = titleY + 78;
  const body = lines
    .map(
      (line, index) =>
        `<text x="72" y="${bodyStart + index * lineHeight}" fill="${palette.muted}" font-family="Be Vietnam Pro" font-size="28">${escapeXml(line)}</text>`,
    )
    .join("");
  const rampY = 536;
  const rampW = 168;
  const gap = 12;
  const ramp = palette.heat
    .map((color, index) => {
      const x = 72 + index * (rampW + gap);
      return `<rect x="${x}" y="${rampY}" width="${rampW}" height="28" rx="8" fill="${color}"/>`;
    })
    .join("");
  const lastX = 72 + 5 * (rampW + gap) + rampW;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img">
  <style>${embeddedFaces([400, 600])}</style>
  <rect width="1200" height="630" fill="${palette.bg}"/>
  <g transform="translate(72 64) scale(1.375)">${symbol(lightMark)}</g>
  <text x="184" y="124" fill="${palette.ink}" font-family="Be Vietnam Pro" font-weight="600" font-size="48">FireTrace</text>
  <text x="1128" y="116" fill="${palette.muted}" font-family="Be Vietnam Pro" font-size="20" text-anchor="end">firetrace.orangecloud.vn</text>
  <text x="72" y="248" fill="${palette.accent}" font-family="Be Vietnam Pro" font-weight="600" font-size="20" letter-spacing="3">${escapeXml(kicker)}</text>
  <text x="72" y="${titleY}" fill="${palette.ink}" font-family="Be Vietnam Pro" font-weight="600" font-size="${titleSize}">${escapeXml(title)}</text>
  ${body}
  ${ramp}
  <text x="72" y="${rampY + 56}" fill="${palette.muted}" font-family="Be Vietnam Pro" font-size="16">Thấp</text>
  <text x="${lastX}" y="${rampY + 56}" fill="${palette.muted}" font-family="Be Vietnam Pro" font-size="16" text-anchor="end">Cao</text>
</svg>
`;
}

function ogForResvg(svg) {
  return svg
    .replaceAll('font-family="Be Vietnam Pro" font-weight="600"', 'font-family="Be Vietnam Pro SemiBold"')
    .replaceAll('font-family="Be Vietnam Pro"', 'font-family="Be Vietnam Pro"');
}

function writePublic(rel, data) {
  const file = path.join(publicDir, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, data);
}

const fonts = loadFonts();
try {
  const mark = markDocument(lightMark);
  const markDark = markDocument(darkMark);
  writePublic("brand/mark.svg", mark);
  writePublic("brand/mark-dark.svg", markDark);
  writePublic("favicon.svg", mark);
  writePublic("brand/wordmark-light.svg", wordmarkSvg(lightMark, palette.ink, fonts.files));
  writePublic("brand/wordmark-dark.svg", wordmarkSvg(darkMark, palette.bgElevated, fonts.files));

  const iconFonts = fonts.files;
  const any192 = iconSvg(192, { background: palette.ink, colors: lightMark, scale: 2.4 });
  const any512 = iconSvg(512, { background: palette.ink, colors: lightMark, scale: 6.4 });
  const mask512 = iconSvg(512, { background: palette.bg, colors: lightMark, scale: 5 });
  writePublic("icons/icon-192.png", raster(any192, 192, iconFonts));
  writePublic("icons/icon-512.png", raster(any512, 512, iconFonts));
  writePublic("icons/icon-maskable-512.png", raster(mask512, 512, iconFonts));
  writePublic("apple-touch-icon.png", raster(iconSvg(180, { background: palette.ink, colors: lightMark, scale: 2.25 }), 180, iconFonts));
  const icoPng = (size) => raster(iconSvg(size, { background: palette.ink, colors: lightMark, scale: size / 80 }), size, iconFonts);
  writePublic("favicon.ico", ico([16, 32, 48].map((size) => ({ size, png: icoPng(size) }))));

  const cards = [
    {
      id: "home",
      kicker: "BẢN ĐỒ",
      title: "Nơi vệ tinh thấy nhiệt",
      lines: ["Mỗi điểm là chỗ vệ tinh thấy nhiệt,", "chưa phải cháy đã xác nhận."],
    },
    {
      id: "province",
      kicker: "TỈNH",
      title: arg("--province", "Đà Nẵng"),
      lines: [arg("--province-body", "Điểm nhiệt vệ tinh trong phạm vi tỉnh.")],
    },
    {
      id: "article",
      kicker: "GHI CHÉP",
      title: arg("--article-title", "Mùa khô và điểm nhiệt"),
      lines: [arg("--article-body", "Vệ tinh thấy nhiệt. Cháy được xác nhận ở nơi khác.")],
    },
  ];
  for (const card of cards) {
    const svg = ogDocument(card, fonts.files);
    writePublic(`og/${card.id}.svg`, svg);
    writePublic(`og/${card.id}.png`, raster(ogForResvg(svg), 1200, fonts.files, palette.bg));
  }

  const manifest = {
    name: "FireTrace",
    short_name: "FireTrace",
    description: "Nơi vệ tinh thấy nhiệt",
    lang: "vi",
    dir: "ltr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: palette.bg,
    theme_color: palette.bg,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  writePublic("site.webmanifest", `${JSON.stringify(manifest, null, 2)}\n`);
} finally {
  rmSync(fonts.dir, { recursive: true, force: true });
}
