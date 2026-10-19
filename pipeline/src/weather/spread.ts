/**
 * Short-range elliptical spread.
 *
 * This is a sketch driven by wind, humidity, and temperature. It is not the
 * Canadian Fire Weather Index and it is not a forecast of a confirmed fire.
 * The public name is "model index" / "chỉ số mô hình", never FWI.
 */

export type WeatherSample = {
  tempC: number;
  rhPct: number;
  /** 10 m wind speed, kilometres per hour. */
  windKmh: number;
  /** Meteorological direction the wind comes from, degrees clockwise from north. */
  windFromDeg: number;
};

export type SpreadShape = {
  /** Closed ring, [lon, lat], clockwise from the head. */
  ring: [number, number][];
  /** Downwind tip. */
  head: [number, number];
  headingDeg: number;
  headKm: number;
  backKm: number;
  flankKm: number;
  hours: number;
};

const KM_PER_DEG_LAT = 110.574;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function windToDeg(windFromDeg: number): number {
  return (((windFromDeg + 180) % 360) + 360) % 360;
}

/** 0–100 dryness number from humidity, temperature, and wind. Not a warning. */
export function modelIndex(sample: WeatherSample): number {
  const dryness = clamp((100 - sample.rhPct) / 100, 0, 1);
  const heat = clamp((sample.tempC - 10) / 30, 0, 1);
  const wind = clamp(sample.windKmh / 40, 0, 1);
  return Math.round(100 * (0.5 * dryness + 0.2 * heat + 0.3 * wind));
}

/** Head-fire rate, kilometres per hour. Capped so a day stays inside a province. */
export function headRateKmh(sample: WeatherSample): number {
  const dryness = clamp((100 - sample.rhPct) / 100, 0, 1);
  const heat = clamp((sample.tempC - 10) / 30, 0, 1);
  const wind = clamp(sample.windKmh, 0, 50);
  const windFactor = Math.exp(0.05 * wind);
  const dryFactor = 0.4 + 0.6 * dryness;
  const heatFactor = 0.8 + 0.2 * heat;
  return clamp(0.22 * windFactor * dryFactor * heatFactor, 0.05, 1.2);
}

/** Length-to-breadth. Calm air is a circle. Stronger wind stretches downwind. */
export function lengthToBreadth(windKmh: number): number {
  const metresPerSecond = clamp(windKmh, 0, 60) / 3.6;
  return clamp(1 + 0.35 * metresPerSecond, 1, 8);
}

function kmPerDegLon(lat: number): number {
  return Math.max(1, 111.32 * Math.cos((lat * Math.PI) / 180));
}

function destination(lon: number, lat: number, eastKm: number, northKm: number): [number, number] {
  return [lon + eastKm / kmPerDegLon(lat), lat + northKm / KM_PER_DEG_LAT];
}

/**
 * Ellipse with the ignition at the upwind focus.
 * `hours` is the age of the estimate. Zero hours is just the ignition point.
 */
export function spreadShape(origin: { lon: number; lat: number }, sample: WeatherSample, hours: number, steps = 28): SpreadShape {
  const span = Math.max(0, hours);
  const headingDeg = windToDeg(sample.windFromDeg);
  const headKm = headRateKmh(sample) * span;
  const lb = lengthToBreadth(sample.windKmh);
  const eccentricity = Math.sqrt(Math.max(0, 1 - 1 / (lb * lb)));
  const semiMajor = headKm / (1 + eccentricity);
  const semiMinor = semiMajor / lb;
  const backKm = semiMajor * (1 - eccentricity);
  const centerKm = semiMajor * eccentricity;
  const heading = (headingDeg * Math.PI) / 180;
  const ring: [number, number][] = [];
  const count = Math.max(8, steps);
  for (let i = 0; i <= count; i += 1) {
    const theta = (i / count) * Math.PI * 2;
    const along = centerKm + semiMajor * Math.cos(theta);
    const cross = semiMinor * Math.sin(theta);
    const east = along * Math.sin(heading) + cross * Math.cos(heading);
    const north = along * Math.cos(heading) - cross * Math.sin(heading);
    ring.push(destination(origin.lon, origin.lat, east, north));
  }
  const head = destination(origin.lon, origin.lat, headKm * Math.sin(heading), headKm * Math.cos(heading));
  return { ring, head, headingDeg, headKm, backKm, flankKm: semiMinor, hours: span };
}
