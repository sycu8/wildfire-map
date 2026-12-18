export function combine(firms, pc, held) {
  const out = new Map(firms.map((f) => [f.id, { ...f, refs: ["f:" + f.id] }]));
  for (const p of pc) {
    const ref = "p:" + p.key;
    if (p.nearBuilt || p.alternatives) {
      held.push([ref, "unresolved"]);
      continue;
    }
    const prior = out.get(p.match);
    if (prior) {
      prior.refs.push(ref);
      continue;
    }
    if (
      !p.match &&
      firms.some(
        (f) =>
          f.time === p.time &&
          Math.hypot(f.lat - p.lat, f.lon - p.lon) < 0.00066,
      )
    ) {
      held.push([ref, "ambiguous"]);
      continue;
    }
    out.set(ref, {
      refs: [ref],
      lat: p.lat,
      lon: p.lon,
      time: p.time,
      province: p.province,
    });
  }
  return [...out.values()];
}
