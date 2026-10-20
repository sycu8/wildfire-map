import { describe, expect, it } from "vitest";
import {
  AHP_CITATION,
  AHP_WEIGHTS,
  ahpBand,
  ahpIndex,
  aspectScore,
  elevationScore,
  fieldScore,
  forestScoreFromWorldcover,
  humidityScore,
  roadScore,
  settlementScore,
  slopeScore,
  streamScore,
} from "../src/risk/ahp.ts";

describe("Thạch 2017 AHP index", () => {
  it("uses the published weights and the Sơn La fit numbers", () => {
    const sum = Object.values(AHP_WEIGHTS).reduce((total, weight) => total + weight, 0);
    expect(sum).toBeCloseTo(1, 8);
    expect(AHP_WEIGHTS.forest).toBe(0.27);
    expect(AHP_WEIGHTS.aspect).toBe(0.16);
    expect(AHP_CITATION.consistency_ratio).toBe(0.065);
    expect(AHP_CITATION.r2).toBe(0.711);
    expect(AHP_CITATION.doi).toBe("10.25073/2588-1094/vnuees.4088");
  });

  it("scores each layer on 1 to 5 and weights them", () => {
    expect(forestScoreFromWorldcover(10)).toBe(4);
    expect(forestScoreFromWorldcover(40)).toBe(2);
    expect(forestScoreFromWorldcover(60)).toBe(5);
    expect(forestScoreFromWorldcover(0)).toBeNull();
    expect(humidityScore(70)).toBe(1);
    expect(humidityScore(44)).toBe(5);
    expect(elevationScore(1000)).toBe(1);
    expect(elevationScore(1700)).toBe(5);
    expect(roadScore(3)).toBe(1);
    expect(roadScore(0.2)).toBe(5);
    expect(slopeScore(5)).toBe(1);
    expect(slopeScore(50)).toBe(5);
    expect(streamScore(100)).toBe(1);
    expect(streamScore(900)).toBe(5);
    expect(aspectScore(0)).toBe(1);
    expect(aspectScore(270)).toBe(5);
    expect(aspectScore(180)).toBe(4);
    expect(aspectScore(null)).toBe(1);
    expect(fieldScore(500)).toBe(1);
    expect(fieldScore(100)).toBe(5);
    expect(settlementScore(1)).toBe(1);
    expect(settlementScore(4)).toBe(5);
    const index = ahpIndex({
      forest: 5,
      humidity: 5,
      elevation: 5,
      roads: 5,
      slope: 5,
      streams: 5,
      aspect: 5,
      fields: 5,
      settlements: 5,
    });
    expect(index).toBe(5);
    expect(ahpBand(1.2, [1.8, 2.6, 3.4, 4.2])).toBe(1);
    expect(ahpBand(4.3, [1.8, 2.6, 3.4, 4.2])).toBe(5);
  });
});