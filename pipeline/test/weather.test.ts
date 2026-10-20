import { describe, expect, it } from "vitest";
import { GRID_RESOLUTION_DEG } from "../src/config.ts";
import { cellContaining, VIETNAM_GRID } from "../src/weather/grid.ts";

describe("Vietnam 0.25° grid", () => {
  it("covers inland cities and the island samples, and skips neighbouring countries", () => {
    expect(GRID_RESOLUTION_DEG).toBe(0.25);
    expect(VIETNAM_GRID.length).toBeGreaterThan(500);
    expect(VIETNAM_GRID.length).toBeLessThan(700);
    for (const cell of VIETNAM_GRID) {
      expect(Math.abs(cell.lat / 0.25 - Math.round(cell.lat / 0.25))).toBeLessThan(1e-6);
      expect(Math.abs(cell.lon / 0.25 - Math.round(cell.lon / 0.25))).toBeLessThan(1e-6);
    }
    expect(cellContaining(21.028, 105.834)?.id).toBe("c21.00_105.75");
    expect(cellContaining(16.054, 108.202)).toBeDefined();
    expect(cellContaining(10.823, 106.63)).toBeDefined();
    expect(cellContaining(16.5, 112)?.id).toBe("c16.50_112.00");
    expect(cellContaining(10, 114)?.id).toBe("c10.00_114.00");
    expect(cellContaining(10.22, 103.96)?.id).toBe("c10.25_104.00");
    expect(cellContaining(17.97, 102.63)).toBeUndefined();
    expect(cellContaining(11.557, 104.928)).toBeUndefined();
    expect(cellContaining(16, 110.5)).toBeUndefined();
  });
});
