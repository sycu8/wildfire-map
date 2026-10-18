import assert from "node:assert/strict";
import { test } from "node:test";
import { INCIDENTS } from "./data/samples.ts";
import {
  areaHa,
  buildSeries,
  geometryAt,
  inverseSmoothstep,
  slicePath,
  smoothstep,
  valueAt,
} from "./fire-model.ts";

test("smoothstep is monotonic and inverts", () => {
  let prev = -1;
  for (let i = 0; i <= 20; i++) {
    const y = smoothstep(i / 20);
    assert.ok(y >= prev);
    prev = y;
    assert.ok(Math.abs(smoothstep(inverseSmoothstep(y)) - y) < 1e-3);
  }
});

test("sample scars grow and stay finite", () => {
  for (const incident of INCIDENTS) {
    assert.equal(incident.path.length, incident.elevM.length);
    assert.equal(incident.path.length, incident.radiiKm.length);
    const series = buildSeries(incident, 16);
    for (let i = 1; i < series.length; i++) {
      assert.ok(series[i].areaHa + 0.05 >= series[i - 1].areaHa, incident.id);
    }
    assert.ok(series[series.length - 1].areaHa > series[0].areaHa);
    const mid = valueAt(series, series[8].t);
    assert.equal(mid.areaHa, series[8].areaHa);
    const geom = geometryAt(incident, 0.6);
    assert.ok(geom.ring.length >= 8);
    assert.ok(areaHa(geom.ring) > 0);
    const sliced = slicePath(incident.path, incident.radiiKm, incident.elevM, 0);
    assert.equal(sliced.line.length, 1);
    const full = slicePath(incident.path, incident.radiiKm, incident.elevM, 1);
    assert.equal(full.line.length, incident.path.length);
  }
});

test("playhead value stays inside the series range", () => {
  const incident = INCIDENTS[0];
  const series = buildSeries(incident, 12);
  const t = incident.start + (incident.end - incident.start) * 0.55;
  const live = valueAt(series, t);
  const areas = series.map((point) => point.areaHa);
  assert.ok(live.areaHa <= Math.max(...areas) + 1e-6);
  assert.ok(live.areaHa >= Math.min(...areas) - 1e-6);
  assert.ok(live.rosMPerH >= 0);
});
