/** Small L2 logistic regression. No dependencies. The Worker only calls `predict`. */

export interface LogitFit {
  intercept: number;
  weights: readonly number[];
}

export function sigmoid(value: number): number {
  if (value > 30) return 1;
  if (value < -30) return 0;
  return 1 / (1 + Math.exp(-value));
}

export function dot(weights: readonly number[], row: readonly number[]): number {
  let sum = 0;
  for (let index = 0; index < weights.length; index += 1) sum += weights[index] * row[index];
  return sum;
}

export function columnStats(rows: readonly (readonly number[])[]): { mean: number[]; std: number[] } {
  const count = rows.length;
  const width = rows[0]?.length ?? 0;
  const mean = Array.from({ length: width }, () => 0);
  for (const row of rows) {
    for (let index = 0; index < width; index += 1) mean[index] += row[index];
  }
  for (let index = 0; index < width; index += 1) mean[index] /= count || 1;
  const std = Array.from({ length: width }, () => 0);
  for (const row of rows) {
    for (let index = 0; index < width; index += 1) {
      const delta = row[index] - mean[index];
      std[index] += delta * delta;
    }
  }
  for (let index = 0; index < width; index += 1) {
    std[index] = Math.sqrt(std[index] / (count || 1));
    if (std[index] < 1e-8) std[index] = 1;
  }
  return { mean, std };
}

export function applyStandard(row: readonly number[], mean: readonly number[], std: readonly number[]): number[] {
  return row.map((value, index) => (value - mean[index]) / std[index]);
}

/**
 * Class-weighted gradient descent. Weights are on already-standardised rows.
 * The intercept is not penalised.
 */
export function trainLogit(
  rows: readonly (readonly number[])[],
  labels: readonly (0 | 1)[],
  options?: { l2?: number; steps?: number; lr?: number },
): { intercept: number; weights: number[] } {
  const l2 = options?.l2 ?? 1;
  const steps = options?.steps ?? 500;
  const lr = options?.lr ?? 0.4;
  const count = rows.length;
  const width = rows[0]?.length ?? 0;
  let positives = 0;
  for (const label of labels) positives += label;
  const negatives = count - positives;
  const positiveWeight = count / (2 * Math.max(positives, 1));
  const negativeWeight = count / (2 * Math.max(negatives, 1));
  const weights = Array.from({ length: width }, () => 0);
  let intercept = 0;
  for (let step = 0; step < steps; step += 1) {
    const slope = Array.from({ length: width }, () => 0);
    let interceptSlope = 0;
    for (let rowIndex = 0; rowIndex < count; rowIndex += 1) {
      const label = labels[rowIndex];
      const sampleWeight = label === 1 ? positiveWeight : negativeWeight;
      const chance = sigmoid(intercept + dot(weights, rows[rowIndex]));
      const error = (sampleWeight * (chance - label)) / count;
      interceptSlope += error;
      const row = rows[rowIndex];
      for (let index = 0; index < width; index += 1) slope[index] += error * row[index];
    }
    intercept -= lr * interceptSlope;
    for (let index = 0; index < width; index += 1) {
      weights[index] -= lr * (slope[index] + (l2 * weights[index]) / count);
    }
  }
  return { intercept, weights };
}

export function predict(fit: LogitFit, row: readonly number[]): number {
  return sigmoid(fit.intercept + dot(fit.weights, row));
}

/** Mann-Whitney AUC. Ties share the average rank. Null when a class is missing. */
export function auc(scores: readonly number[], labels: readonly (0 | 1)[]): number | null {
  let positives = 0;
  let negatives = 0;
  for (const label of labels) {
    if (label === 1) positives += 1;
    else negatives += 1;
  }
  if (positives === 0 || negatives === 0) return null;
  const order = scores.map((score, index) => ({ score, label: labels[index] }));
  order.sort((left, right) => left.score - right.score || left.label - right.label);
  let positiveRank = 0;
  let cursor = 1;
  for (let index = 0; index < order.length; ) {
    let end = index;
    while (end < order.length && order[end].score === order[index].score) end += 1;
    const average = (cursor + (cursor + (end - index) - 1)) / 2;
    for (let slot = index; slot < end; slot += 1) {
      if (order[slot].label === 1) positiveRank += average;
    }
    cursor += end - index;
    index = end;
  }
  return (positiveRank - (positives * (positives + 1)) / 2) / (positives * negatives);
}

export function precisionRecall(
  scores: readonly number[],
  labels: readonly (0 | 1)[],
  threshold: number,
): { precision: number; recall: number; predicted: number; fires: number } {
  let truePositives = 0;
  let falsePositives = 0;
  let falseNegatives = 0;
  for (let index = 0; index < scores.length; index += 1) {
    const predicted = scores[index] >= threshold;
    const label = labels[index];
    if (predicted && label === 1) truePositives += 1;
    else if (predicted && label === 0) falsePositives += 1;
    else if (!predicted && label === 1) falseNegatives += 1;
  }
  const predicted = truePositives + falsePositives;
  const fires = truePositives + falseNegatives;
  return {
    precision: predicted === 0 ? 0 : truePositives / predicted,
    recall: fires === 0 ? 0 : truePositives / fires,
    predicted,
    fires,
  };
}

/** Highest F1 on this set. A tie keeps the higher threshold. */
export function bestF1Threshold(scores: readonly number[], labels: readonly (0 | 1)[]): number {
  const candidates = [...new Set(scores)].sort((left, right) => left - right);
  let best = candidates[candidates.length - 1] ?? 0.5;
  let bestF1 = -1;
  for (const threshold of candidates) {
    const { precision, recall } = precisionRecall(scores, labels, threshold);
    const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
    if (f1 >= bestF1) {
      bestF1 = f1;
      best = threshold;
    }
  }
  return best;
}

/** Inclusive upper edges for five bands. The last band is everything above the fourth edge. */
export function quintileCuts(values: readonly number[]): [number, number, number, number] {
  const sorted = values.slice().sort((left, right) => left - right);
  const at = (quantile: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(quantile * sorted.length) - 1))] ?? 0;
  return [at(0.2), at(0.4), at(0.6), at(0.8)];
}
