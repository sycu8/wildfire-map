/**
 * Same ellipse as the Worker cache. The page imports it so the timeline can
 * grow the shape without a second copy of the formula.
 */
export {
  headRateKmh,
  lengthToBreadth,
  modelIndex,
  spreadShape,
  windToDeg,
  type SpreadShape,
  type WeatherSample,
} from "../../../pipeline/src/weather/spread.ts";
