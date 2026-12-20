import assert from "node:assert/strict";
import { identity, projectKeywords } from "../../../shared/identity.ts";
import { createRequire } from "node:module";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  contrastRatio,
  darkPalette,
  frpFill,
  hexRgb,
  palette,
  relativeLuminance,
  type BrandPalette,
} from "./palette.ts";
import { HEAT_LEVELS } from "../plain.ts";

const brandDir = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(brandDir, "../..");
const googleCss = ["fonts.", "googleapis.com"].join("");
const googleFiles = ["fonts.", "gstatic.com"].join("");

const tokenNames: Record<string, keyof BrandPalette | `heat.${number}`> = {
  "ft-bg": "bg",
  "ft-bg-elevated": "bgElevated",
  "ft-card": "card",
  "ft-surface": "surface",
  "ft-tint": "tint",
  "ft-tint-strong": "tintStrong",
  "ft-tint-soft": "tintSoft",
  "ft-track": "track",
  "ft-line": "line",
  "ft-line-warm": "lineWarm",
  "ft-ink": "ink",
  "ft-label": "label",
  "ft-muted": "muted",
  "ft-on-ink": "onInk",
  "ft-accent": "accent",
  "ft-accent-strong": "accentStrong",
  "ft-land": "land",
};

function block(css: string, selector: string): string {
  const start = css.indexOf(selector);
  assert.ok(start >= 0, selector);
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  return css.slice(open, close);
}

function declared(css: string, name: string): string {
  const match = css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
  assert.ok(match, name);
  return match[1].toLowerCase();
}

function textPairs(colors: { [K in keyof BrandPalette]: BrandPalette[K] extends string ? string : BrandPalette[K] }): [string, string][] {
  return [
    [colors.ink, colors.bg],
    [colors.ink, colors.card],
    [colors.ink, colors.surface],
    [colors.ink, colors.bgElevated],
    [colors.ink, colors.tint],
    [colors.ink, colors.tintStrong],
    [colors.ink, colors.tintSoft],
    [colors.muted, colors.bg],
    [colors.muted, colors.card],
    [colors.muted, colors.tint],
    [colors.label, colors.bg],
    [colors.label, colors.card],
    [colors.label, colors.tint],
    [colors.accent, colors.bg],
    [colors.accent, colors.card],
    [colors.accent, colors.surface],
    [colors.accentStrong, colors.bg],
    [colors.accentStrong, colors.card],
    [colors.accentStrong, colors.tint],
    [colors.onInk, colors.ink],
    [colors.onInk, colors.accentStrong],
  ];
}

/** Machado et al. 2009, severity 1, applied in linear light. */
const cvd = {
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};

function simulate(hex: string, matrix: number[]): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const linear = (value: number) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const compact = (value: number) => {
    const c = Math.min(1, Math.max(0, value));
    const encoded = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, encoded)) * 255);
  };
  const r = linear((n >> 16) & 255);
  const g = linear((n >> 8) & 255);
  const b = linear(n & 255);
  const toHex = (value: number) => compact(value).toString(16).padStart(2, "0");
  return `#${toHex(matrix[0] * r + matrix[1] * g + matrix[2] * b)}${toHex(matrix[3] * r + matrix[4] * g + matrix[5] * b)}${toHex(matrix[6] * r + matrix[7] * g + matrix[8] * b)}`;
}

test("css tokens match the palette", async () => {
  const css = await readFile(path.join(brandDir, "tokens.css"), "utf8");
  const light = block(css, ":root {");
  const dark = block(css, ':root[data-theme="dark"]');
  const auto = block(css, "@media (prefers-color-scheme: dark)");
  for (const [name, key] of Object.entries(tokenNames)) {
    assert.equal(declared(light, name), palette[key as keyof BrandPalette]);
    assert.equal(declared(dark, name), darkPalette[key as keyof BrandPalette]);
    assert.equal(declared(auto, name), darkPalette[key as keyof BrandPalette]);
  }
  palette.heat.forEach((hex, index) => {
    assert.equal(declared(light, `ft-heat-${index + 1}`), hex);
  });
  assert.match(light, /--bg:\s*var\(--ft-bg\)/);
  assert.match(light, /--accent:\s*var\(--ft-accent\)/);
});

test("text and heat marks meet WCAG AA", () => {
  for (const colors of [palette, darkPalette]) {
    for (const [fore, back] of textPairs(colors)) {
      assert.ok(contrastRatio(fore, back) >= 4.5, `${fore} on ${back} is ${contrastRatio(fore, back)}`);
    }
    for (const back of [colors.card, colors.surface, colors.bg, colors.track, colors.tintStrong, colors.ink]) {
      assert.ok(contrastRatio(colors.heat[4], back) >= 3, `heat-5 on ${back}`);
    }
    assert.ok(contrastRatio(colors.accent, colors.bg) >= 3);
  }
});

test("heat ramp stays ordered for colour-vision deficiency", () => {
  const steps = palette.heat.map((hex) => relativeLuminance(hex));
  for (let i = 1; i < steps.length; i += 1) {
    assert.ok(steps[i - 1] - steps[i] >= 0.08, `step ${i} luminance gap`);
  }
  for (const matrix of Object.values(cvd)) {
    const simulated = palette.heat.map((hex) => relativeLuminance(simulate(hex, matrix)));
    for (let i = 1; i < simulated.length; i += 1) {
      assert.ok(simulated[i - 1] - simulated[i] >= 0.08, `simulated step ${i}`);
    }
  }
});

test("frp fills use the same three levels as the legend", () => {
  assert.deepEqual(frpFill(0).slice(0, 3), hexRgb(HEAT_LEVELS.low.color));
  assert.deepEqual(frpFill(7).slice(0, 3), hexRgb(HEAT_LEVELS.low.color));
  assert.deepEqual(frpFill(8).slice(0, 3), hexRgb(HEAT_LEVELS.medium.color));
  assert.deepEqual(frpFill(19.9).slice(0, 3), hexRgb(HEAT_LEVELS.medium.color));
  assert.deepEqual(frpFill(20).slice(0, 3), hexRgb(HEAT_LEVELS.high.color));
  assert.deepEqual(frpFill(49.9).slice(0, 3), hexRgb(HEAT_LEVELS.high.color));
  assert.deepEqual(frpFill(50).slice(0, 3), hexRgb(HEAT_LEVELS.high.color));
  assert.deepEqual(frpFill(80).slice(0, 3), frpFill(20).slice(0, 3));
});

test("type is self-hosted Be Vietnam Pro with Vietnamese ranges", async () => {
  const css = await readFile(path.join(brandDir, "fonts.css"), "utf8");
  assert.match(css, /be-vietnam-pro-latin-400-normal\.woff2/);
  assert.match(css, /be-vietnam-pro-latin-600-normal\.woff2/);
  assert.match(css, /be-vietnam-pro-vietnamese-400-normal\.woff2/);
  assert.match(css, /be-vietnam-pro-vietnamese-600-normal\.woff2/);
  assert.match(css, /U\+1EA0-1EF9/);
  assert.match(css, /U\+0000-00FF/);
  assert.match(css, /font-display:\s*swap/g);
  assert.equal(css.includes(googleCss), false);
  const html = await readFile(path.join(webRoot, "index.html"), "utf8");
  assert.equal(html.includes(googleCss), false);
  assert.equal(html.includes(googleFiles), false);
  assert.match(html, /href="\/favicon\.svg"/);
  assert.match(html, /href="\/site\.webmanifest"/);
  assert.match(html, /og:image" content="https:\/\/chayrung\.vn\/og\/home\.png"/);
  assert.equal(html.match(/name="twitter:card"/g)?.length, 1);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
});

test("homepage metadata and share card use the project wording", async () => {
  const html = await readFile(path.join(webRoot, "index.html"), "utf8");
  assert.ok(html.includes(`<title>${identity.vi.title}</title>`));
  assert.ok(html.includes(`name="keywords" content="${projectKeywords.join(", ")}"`));
  for (const locale of Object.values(identity)) assert.ok(html.includes(`content="${locale.description}"`));
  const svg = await readFile(path.join(webRoot, "public/og/home.svg"), "utf8");
  assert.ok(svg.includes(identity.vi.tagline));
  const lines = Array.from(svg.matchAll(/<text [^>]+font-size="(\d+)" font-weight="800"[^>]*>([^<]+)<\/text>/g))
    .filter(([, size]) => Number(size) >= 64);
  assert.equal(lines.length, 2);
  assert.equal(lines.map(([, , line]) => line).join(" "), identity.vi.tagline);
});

test("map credits remain legible over both street and satellite imagery", async () => {
  const css = await readFile(path.join(webRoot, "src/styles.css"), "utf8");
  const rule = block(css, ".flat-credit, .credit-toggle, .credit-body");
  assert.match(rule, /background:\s*rgba\(255, 255, 255, \.94\)/);
  assert.match(rule, /color:\s*#163e36/);
  assert.match(block(css, ".flat-credit a {"), /color:\s*inherit/);
  // The translucent backing over pure black is the lowest contrast case.
  for (const ink of ["#163e36", "#004f88"]) {
    assert.ok(contrastRatio(ink, "#efefef") >= 4.5);
  }
});

test("favicon, manifest icons, and OG templates are the expected sizes", async () => {
  const pngSize = async (rel: string) => {
    const buf = await readFile(path.join(webRoot, "public", rel));
    assert.equal(buf.readUInt32BE(12), 0x49484452);
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  };
  const projectCard = await readFile(path.join(webRoot, "public/og/firetrace-about.jpg"));
  assert.equal(projectCard.readUInt16BE(0), 0xffd8);
  // Skip metadata (including embedded thumbnails) before reading SOF0 or SOF2.
  let frame = 2;
  while (frame + 9 <= projectCard.length) {
    const marker = projectCard.readUInt16BE(frame);
    if (marker === 0xffc0 || marker === 0xffc2) break;
    assert.ok(marker >= 0xff00 && marker !== 0xffda && marker !== 0xffd9);
    frame += 2 + projectCard.readUInt16BE(frame + 2);
  }
  assert.ok(frame + 9 <= projectCard.length, "the About card has a baseline or progressive JPEG frame");
  assert.equal(projectCard.readUInt16BE(frame + 5), 1419);
  assert.equal(projectCard.readUInt16BE(frame + 7), 1179);
  assert.deepEqual(await pngSize("og/home.png"), { w: 1200, h: 630 });
  assert.deepEqual(await pngSize("og/province.png"), { w: 1200, h: 630 });
  assert.deepEqual(await pngSize("og/article.png"), { w: 1200, h: 630 });
  assert.deepEqual(await pngSize("icons/icon-192.png"), { w: 192, h: 192 });
  assert.deepEqual(await pngSize("icons/icon-512.png"), { w: 512, h: 512 });
  assert.deepEqual(await pngSize("icons/icon-maskable-512.png"), { w: 512, h: 512 });
  assert.deepEqual(await pngSize("apple-touch-icon.png"), { w: 180, h: 180 });
  const ico = await readFile(path.join(webRoot, "public/favicon.ico"));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 3);
  const mark = await readFile(path.join(webRoot, "public/brand/mark.svg"), "utf8");
  assert.match(mark, new RegExp(palette.ink));
  assert.match(mark, new RegExp(palette.heat[4]));
  const wordmark = await readFile(path.join(webRoot, "public/brand/wordmark-light.svg"), "utf8");
  assert.match(wordmark, /FireTrace/);
  assert.match(wordmark, /font\/woff2/);
  assert.ok(wordmarkMargin(wordmark) >= 8, "the last letter of FireTrace needs space inside the wordmark");
  for (const name of ["home", "province", "article"]) {
    const svg = await readFile(path.join(webRoot, "public/og", `${name}.svg`), "utf8");
    assert.match(svg, /width="1200"/);
    assert.match(svg, /height="630"/);
    assert.match(svg, /U\+1EA0-1EF9/);
  }
  const manifest = JSON.parse(await readFile(path.join(webRoot, "public/site.webmanifest"), "utf8")) as {
    icons: { src: string; sizes: string; purpose: string }[];
    theme_color: string;
  };
  assert.equal(manifest.theme_color, palette.bg);
  assert.equal(manifest.icons.length, 3);
  assert.ok(manifest.icons.some((icon) => icon.purpose === "maskable"));
  const walked = await walk(path.join(webRoot, "src"));
  const hits: string[] = [];
  for (const file of [...walked, path.join(webRoot, "index.html")]) {
    if (!/\.(css|html|ts|mjs)$/.test(file)) continue;
    const text = await readFile(file, "utf8");
    if (text.includes(googleCss) || text.includes(googleFiles)) hits.push(file);
  }
  assert.deepEqual(hits, []);
});

function wordmarkMargin(svg: string): number {
  const { Resvg } = createRequire(path.join(webRoot, "package.json"))("@resvg/resvg-js") as {
    Resvg: new (svg: string, options: { fitTo: { mode: "height"; value: number } }) => {
      render: () => { width: number; height: number; pixels: Uint8Array };
    };
  };
  const rendered = new Resvg(svg, { fitTo: { mode: "height", value: 64 } }).render();
  let right = 0;
  for (let y = 0; y < rendered.height; y += 1) {
    for (let x = rendered.width - 1; x >= 0; x -= 1) {
      const alpha = rendered.pixels[(y * rendered.width + x) * 4 + 3] ?? 0;
      if (alpha > 12) {
        right = Math.max(right, x);
        break;
      }
    }
  }
  return rendered.width - 1 - right;
}

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}
