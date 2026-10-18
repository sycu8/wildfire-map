import assert from "node:assert/strict";
import test from "node:test";
import { insetLabelLines, placeInsetLabel } from "./inset-label.ts";

const TITLES = [
  ["Đặc khu Hoàng Sa (TP Đà Nẵng)", "Đặc khu Hoàng Sa", "(TP Đà Nẵng)"],
  ["Đặc khu Trường Sa (tỉnh Khánh Hòa)", "Đặc khu Trường Sa", "(tỉnh Khánh Hòa)"],
  ["Hoang Sa Special Zone (Da Nang)", "Hoang Sa Special Zone", "(Da Nang)"],
  ["Truong Sa Special Zone (Khanh Hoa)", "Truong Sa Special Zone", "(Khanh Hoa)"],
] as const;

test("zone inset titles wrap the parent onto a second line", () => {
  for (const [title, name, parent] of TITLES) {
    assert.deepEqual(insetLabelLines(title), [name, parent]);
  }
  assert.deepEqual(insetLabelLines("Đà Nẵng"), ["Đà Nẵng"]);
});

test("wrapped zone titles stay inside the inset at both island anchors", () => {
  const measure = (line: string, fontSize: number) => line.length * fontSize * 0.55;
  const canvas = { width: 280, height: 188 };
  const anchors = [
    { x: 20, y: 16 },
    { x: 180, y: 160 },
  ];
  for (const [title] of TITLES) {
    for (const anchor of anchors) {
      const placed = placeInsetLabel(title, anchor.x, anchor.y, canvas.width, canvas.height, measure);
      assert.deepEqual(placed.lines, insetLabelLines(title));
      assert.ok(placed.x >= 4, title);
      assert.ok(placed.x + placed.width <= canvas.width - 4, `${title} width`);
      assert.ok(placed.baseline > placed.fontSize * 0.5, title);
      const bottom = placed.baseline + (placed.lines.length - 1) * placed.lineHeight;
      assert.ok(bottom < canvas.height, `${title} height`);
    }
  }
});
