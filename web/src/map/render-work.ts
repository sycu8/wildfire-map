// A fresh index for each render keeps time, layer and radius filters independent.
export function byProvince<T extends { provinceCode: string }>(points: T[]) {
  const groups = new Map<string, T[]>();
  for (const point of points) {
    const local = groups.get(point.provinceCode);
    if (local) local.push(point);
    else groups.set(point.provinceCode, [point]);
  }
  return groups;
}

// Read the latest state at paint time, without building intermediate GeoJSON.
export function oncePerFrame(draw: () => void, schedule = requestAnimationFrame) {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    schedule(() => {
      queued = false;
      draw();
    });
  };
}
