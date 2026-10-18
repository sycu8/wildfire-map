/** Split a zone title so the parenthetical parent is its own line. */
export function insetLabelLines(text: string): string[] {
  const match = /^(.*\S)\s+(\([^)]+\))$/.exec(text.trim());
  if (!match?.[1] || !match[2]) return [text];
  return [match[1], match[2]];
}

export interface InsetLabelPlacement {
  lines: string[];
  fontSize: number;
  x: number;
  baseline: number;
  lineHeight: number;
  width: number;
}

/**
 * Place a zone label inside the inset bitmap.
 * The parenthetical wraps onto a second line, then the block shrinks and shifts
 * until every line sits inside the canvas.
 */
export function placeInsetLabel(
  text: string,
  anchorX: number,
  anchorY: number,
  canvasWidth: number,
  canvasHeight: number,
  measure: (line: string, fontSize: number) => number,
): InsetLabelPlacement {
  const lines = insetLabelLines(text);
  const maxWidth = Math.max(8, canvasWidth - 8);
  let fontSize = 22;
  const widest = (size: number) => Math.max(0, ...lines.map((line) => measure(line, size)));
  while (fontSize > 10 && widest(fontSize) > maxWidth) fontSize -= 1;
  const width = widest(fontSize);
  const lineHeight = Math.round(fontSize * 1.2);
  let x = anchorX + 6;
  if (x + width > canvasWidth - 4) x = canvasWidth - 4 - width;
  if (x < 4) x = 4;
  const ascent = Math.ceil(fontSize * 0.8);
  const descent = Math.ceil(fontSize * 0.25);
  let baseline = anchorY;
  if (baseline - ascent < 2) baseline = 2 + ascent;
  const bottom = baseline + (lines.length - 1) * lineHeight + descent;
  if (bottom > canvasHeight - 2) baseline -= bottom - (canvasHeight - 2);
  if (baseline - ascent < 2) baseline = 2 + ascent;
  return { lines, fontSize, x, baseline, lineHeight, width };
}
