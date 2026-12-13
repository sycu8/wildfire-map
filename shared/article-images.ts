export type Illustration = { alt: string; caption: string };
export const illustrationCredit = "Tranh minh họa do Workers AI tạo.";

// Keep the reviewer and the reader on the same paragraph, even after a copy edit.
export function illustratedBlocks(text: string) {
  const blocks = text.trim().split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
  const starts: number[] = [];
  for (const [i, part] of blocks.entries()) {
    if (/^## Nguồn tham khảo$/i.test(part)) break;
    if (part.startsWith("## ")) starts.push(blocks[i+1] && !blocks[i+1].startsWith("## ") ? i+1 : i);
  }
  return blocks.map((part, i) => ({
    part,
    slot: i === starts[0] ? 1 : i === starts.at(-1) ? 2 : 0,
  }));
}
