import { describe, expect, it } from "vitest";
import { applyStandard, auc, bestF1Threshold, columnStats, precisionRecall, predict, quintileCuts, trainLogit } from "../src/risk/logit.ts";
import { riskVector } from "../src/risk/features.ts";

describe("logistic risk model", () => {
  it("separates a held-out year when the label is a simple rule", () => {
    const rows: number[][] = [];
    const labels: (0 | 1)[] = [];
    for (let index = 0; index < 400; index += 1) {
      const signal = index % 2 === 0 ? 2 : -2;
      const noise = ((index * 17) % 7) / 10;
      rows.push([signal + noise, index % 5]);
      labels.push(signal > 0 ? 1 : 0);
    }
    const { mean, std } = columnStats(rows.slice(0, 200));
    const trainX = rows.slice(0, 200).map((row) => applyStandard(row, mean, std));
    const fit = trainLogit(trainX, labels.slice(0, 200), { steps: 200, lr: 0.8, l2: 0.01 });
    const holdout = rows.slice(200).map((row) => predict(fit, applyStandard(row, mean, std)));
    const holdoutLabels = labels.slice(200);
    expect(auc(holdout, holdoutLabels)).toBeGreaterThan(0.95);
    const threshold = bestF1Threshold(
      rows.slice(0, 200).map((row) => predict(fit, applyStandard(row, mean, std))),
      labels.slice(0, 200),
    );
    const scores = precisionRecall(holdout, holdoutLabels, threshold);
    expect(scores.precision).toBeGreaterThan(0.9);
    expect(scores.recall).toBeGreaterThan(0.9);
  });

  it("builds a weather vector and five ordered cuts", () => {
    const vector = riskVector(
      {
        day: "2024-01-01",
        lat: 16,
        lon: 108,
        fwi: 10,
        rh: 50,
        wind: 12,
        precip: Math.E - 1,
        temp: 30,
      },
      {
        forest: 1,
        humidity: 2,
        elevation: 3,
        roads: 4,
        slope: 5,
        streams: 1,
        aspect: 2,
        fields: 3,
        settlements: 4,
      },
    );
    expect(vector).toHaveLength(18);
    expect(vector[9]).toBe(1);
    expect(vector[17]).toBe(4);
    expect(vector[3]).toBeCloseTo(1, 6);
    expect(quintileCuts([1, 2, 3, 4, 5])).toEqual([1, 2, 3, 4]);
  });
});
