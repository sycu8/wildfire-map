import type { AhpScores } from "./ahp.ts";
import { AHP_ROWS } from "./ahp-grid.ts";

/** lon, lat, index, band, then the nine 1–5 scores. */
const INDEX_AT = 2;
const SCORE_AT = 4;

const BY_CELL = new Map<string, { index: number; scores: AhpScores }>();
for (const row of AHP_ROWS) {
  BY_CELL.set(key(row[0], row[1]), {
    index: row[INDEX_AT],
    scores: {
      forest: row[SCORE_AT],
      humidity: row[SCORE_AT + 1],
      elevation: row[SCORE_AT + 2],
      roads: row[SCORE_AT + 3],
      slope: row[SCORE_AT + 4],
      streams: row[SCORE_AT + 5],
      aspect: row[SCORE_AT + 6],
      fields: row[SCORE_AT + 7],
      settlements: row[SCORE_AT + 8],
    },
  });
}

function key(lon: number, lat: number): string {
  return `${lon.toFixed(2)},${lat.toFixed(2)}`;
}

export function ahpAt(lon: number, lat: number): { index: number; scores: AhpScores } | null {
  return BY_CELL.get(key(lon, lat)) ?? null;
}
