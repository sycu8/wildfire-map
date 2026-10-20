#!/usr/bin/env python3
"""Build the static AHP grid from cleared inputs.

Needs GDAL and pyosmium, which are not Worker dependencies. Reads a local
Geofabrik Vietnam PBF (ODbL), Copernicus DEM GLO-30, ESA WorldCover 2021,
and NASA POWER climatology. Writes pipeline/src/risk/ahp-inputs.json.
scripts/emit-ahp-grid.ts turns that into the bundled grid.

Does not upload to R2 and does not call Open-Meteo.

  python3 scripts/build-ahp-grid.py /tmp/ahp/vietnam.osm.pbf
"""

from __future__ import annotations

import json
import math
import os
import pickle
import subprocess
import sys
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
os.environ.setdefault("CPL_VSIL_CURL_ALLOWED_EXTENSIONS", ".tif")
os.environ.setdefault("GDAL_HTTP_MERGE_CONSECUTIVE_RANGES", "YES")
os.environ.setdefault("VSI_CACHE", "TRUE")

import osmium
from osgeo import gdal

gdal.UseExceptions()

HIGHWAYS = {
    "motorway",
    "trunk",
    "primary",
    "secondary",
    "tertiary",
    "unclassified",
    "residential",
    "service",
    "track",
    "path",
}
WATERWAYS = {"river", "stream", "canal"}
PLACES = {"city", "town", "village", "hamlet", "suburb", "neighbourhood", "isolated_dwelling"}
BIN = 0.05


def bin_key(lon: float, lat: float) -> tuple[int, int]:
    return (math.floor(lon / BIN), math.floor(lat / BIN))


def metres(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    lat = math.radians((lat1 + lat2) / 2)
    x = (lon2 - lon1) * 111_320 * math.cos(lat)
    y = (lat2 - lat1) * 110_540
    return math.hypot(x, y)


def segment_distance(lon: float, lat: float, ax: float, ay: float, bx: float, by: float) -> float:
    lat_m = math.radians(lat)
    scale_x = 111_320 * math.cos(lat_m)
    scale_y = 110_540
    px, py = 0.0, 0.0
    sx, sy = (ax - lon) * scale_x, (ay - lat) * scale_y
    ex, ey = (bx - lon) * scale_x, (by - lat) * scale_y
    dx, dy = ex - sx, ey - sy
    length2 = dx * dx + dy * dy
    if length2 == 0:
        return math.hypot(sx, sy)
    t = max(0.0, min(1.0, ((px - sx) * dx + (py - sy) * dy) / length2))
    return math.hypot(sx + t * dx, sy + t * dy)


class Collect(osmium.SimpleHandler):
    def __init__(self) -> None:
        super().__init__()
        self.roads: dict[tuple[int, int], list[list[tuple[float, float]]]] = defaultdict(list)
        self.streams: dict[tuple[int, int], list[list[tuple[float, float]]]] = defaultdict(list)
        self.places: dict[tuple[int, int], list[tuple[float, float]]] = defaultdict(list)

    def node(self, node: osmium.osm.Node) -> None:
        if node.tags.get("place") not in PLACES or not node.location.valid():
            return
        self.places[bin_key(node.location.lon, node.location.lat)].append((node.location.lon, node.location.lat))

    def way(self, way: osmium.osm.Way) -> None:
        highway = way.tags.get("highway")
        waterway = way.tags.get("waterway")
        target = None
        if highway in HIGHWAYS:
            target = self.roads
        elif waterway in WATERWAYS:
            target = self.streams
        if target is None:
            return
        points: list[tuple[float, float]] = []
        for node in way.nodes:
            if not node.location.valid():
                continue
            lon, lat = node.location.lon, node.location.lat
            if points:
                previous = points[-1]
                if metres(previous[0], previous[1], lon, lat) < 80 and len(points) > 1:
                    continue
            points.append((lon, lat))
        if len(points) < 2:
            return
        target[bin_key(points[0][0], points[0][1])].append(points)


def nearest_line(index: dict, lon: float, lat: float, radius_m: float) -> float:
    reach = max(1, math.ceil((radius_m / 110_540) / BIN))
    cx, cy = bin_key(lon, lat)
    best = radius_m
    for ix in range(cx - reach, cx + reach + 1):
        for iy in range(cy - reach, cy + reach + 1):
            for line in index.get((ix, iy), ()):
                for start, end in zip(line, line[1:]):
                    best = min(best, segment_distance(lon, lat, start[0], start[1], end[0], end[1]))
    return best


def nearest_point(index: dict, lon: float, lat: float, radius_m: float) -> float:
    reach = max(1, math.ceil((radius_m / 110_540) / BIN))
    cx, cy = bin_key(lon, lat)
    best = radius_m
    for ix in range(cx - reach, cx + reach + 1):
        for iy in range(cy - reach, cy + reach + 1):
            for place_lon, place_lat in index.get((ix, iy), ()):
                best = min(best, metres(lon, lat, place_lon, place_lat))
    return best


def dem_url(lat: float, lon: float) -> tuple[str, int, int]:
    south, west = math.floor(lat), math.floor(lon)
    ns = f"N{south:02d}" if south >= 0 else f"S{abs(south):02d}"
    ew = f"E{west:03d}" if west >= 0 else f"W{abs(west):03d}"
    name = f"Copernicus_DSM_COG_10_{ns}_00_{ew}_00_DEM"
    return (
        f"/vsicurl/https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/{name}/{name}.tif",
        south,
        west,
    )


def worldcover_url(lat: float, lon: float) -> tuple[str, int, int]:
    south = math.floor(lat / 3) * 3
    west = math.floor(lon / 3) * 3
    ns = f"N{south:02d}" if south >= 0 else f"S{abs(south):02d}"
    ew = f"E{west:03d}" if west >= 0 else f"W{abs(west):03d}"
    tile = f"{ns}{ew}"
    return (
        f"/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{tile}_Map.tif",
        south,
        west,
    )


def open_raster(url: str):
    try:
        return gdal.Open(url)
    except RuntimeError as error:
        print(f"skip raster {url} ({error})", flush=True)
        return None


def pixel(dataset, lon: float, lat: float) -> tuple[int, int] | None:
    gt = dataset.GetGeoTransform()
    px = int(math.floor((lon - gt[0]) / gt[1] + 1e-8))
    py = int(math.floor((lat - gt[3]) / gt[5] + 1e-8))
    band = dataset.GetRasterBand(1)
    # A point on the southern or eastern edge lands one pixel past the tile.
    # Step one pixel inward so the 3x3 slope window still fits.
    if px >= band.XSize:
        px = band.XSize - 2
    if py >= band.YSize:
        py = band.YSize - 2
    if px < 1:
        px = 1
    if py < 1:
        py = 1
    if px >= band.XSize or py >= band.YSize:
        return None
    return px, py


def terrain(dataset, lon: float, lat: float) -> tuple[float, float, float | None] | None:
    located = pixel(dataset, lon, lat)
    if located is None:
        return None
    px, py = located
    band = dataset.GetRasterBand(1)
    width = min(3, band.XSize - max(0, px - 1))
    height = min(3, band.YSize - max(0, py - 1))
    origin_x = max(0, px - 1)
    origin_y = max(0, py - 1)
    window = band.ReadAsArray(origin_x, origin_y, width, height)
    if window is None:
        return None
    local_x = px - origin_x
    local_y = py - origin_y
    elevation = float(window[local_y, local_x])
    if elevation < -100 or elevation > 9000:
        return None
    if local_x == 0 or local_y == 0 or local_x + 1 >= window.shape[1] or local_y + 1 >= window.shape[0]:
        return elevation, 0.0, None
    gt = dataset.GetGeoTransform()
    dx = abs(gt[1]) * 111_320 * math.cos(math.radians(lat))
    dy = abs(gt[5]) * 110_540
    east = float(window[local_y, local_x + 1])
    west = float(window[local_y, local_x - 1])
    north = float(window[local_y - 1, local_x])
    south = float(window[local_y + 1, local_x])
    if min(east, west, north, south) < -100:
        return elevation, 0.0, None
    dzdx = (east - west) / (2 * dx)
    dzdy = (north - south) / (2 * dy)
    slope = math.degrees(math.atan(math.hypot(dzdx, dzdy)))
    if abs(dzdx) < 1e-6 and abs(dzdy) < 1e-6:
        return elevation, slope, None
    aspect = math.degrees(math.atan2(dzdx, dzdy))
    if aspect < 0:
        aspect += 360
    return elevation, slope, aspect


def land_and_field(dataset, lon: float, lat: float) -> tuple[int, float] | None:
    located = pixel(dataset, lon, lat)
    if located is None:
        return None
    px, py = located
    band = dataset.GetRasterBand(1)
    code = int(band.ReadAsArray(px, py, 1, 1)[0, 0])
    if code <= 0:
        return None
    half = 50
    origin_x = max(0, px - half)
    origin_y = max(0, py - half)
    width = min(band.XSize - origin_x, px + half - origin_x + 1)
    height = min(band.YSize - origin_y, py + half - origin_y + 1)
    window = band.ReadAsArray(origin_x, origin_y, width, height)
    gt = dataset.GetGeoTransform()
    best = 1000.0
    for row in range(window.shape[0]):
        for col in range(window.shape[1]):
            if int(window[row, col]) != 40:
                continue
            sample_lon = gt[0] + (origin_x + col + 0.5) * gt[1]
            sample_lat = gt[3] + (origin_y + row + 0.5) * gt[5]
            best = min(best, metres(lon, lat, sample_lon, sample_lat))
    return code, best


def driest_humidity(lon: float, lat: float) -> float | None:
    url = (
        "https://power.larc.nasa.gov/api/temporal/climatology/point"
        f"?parameters=RH2M&community=RE&longitude={lon:.4f}&latitude={lat:.4f}&format=JSON"
    )
    try:
        with urllib.request.urlopen(url, timeout=60) as response:
            body = json.load(response)
    except Exception:
        return None
    months = body.get("properties", {}).get("parameter", {}).get("RH2M", {})
    values = [float(value) for key, value in months.items() if key != "ANN" and float(value) > -900]
    if len(values) < 12:
        return None
    return min(values)


def cells() -> list[dict]:
    raw = subprocess.check_output(
        [
            "node",
            "--experimental-strip-types",
            "-e",
            "import { VIETNAM_GRID } from './src/weather/grid.ts'; process.stdout.write(JSON.stringify(VIETNAM_GRID));",
        ],
        cwd=os.path.join(os.path.dirname(__file__), ".."),
    )
    return json.loads(raw)


def load_osm(pbf: str) -> Collect:
    cache = "/tmp/ahp/osm.pkl"
    if os.path.exists(cache):
        print("loading osm cache", flush=True)
        with open(cache, "rb") as handle:
            return pickle.load(handle)
    print("reading osm", flush=True)
    collected = Collect()
    collected.apply_file(pbf, locations=True)
    print(
        f"osm roads {sum(len(v) for v in collected.roads.values())} streams {sum(len(v) for v in collected.streams.values())} places {sum(len(v) for v in collected.places.values())}",
        flush=True,
    )
    with open(cache, "wb") as handle:
        pickle.dump(collected, handle, protocol=pickle.HIGHEST_PROTOCOL)
    return collected


def main() -> None:
    pbf = sys.argv[1]
    collected = load_osm(pbf)
    grid = cells()
    humidity_path = "/tmp/ahp/humidity.json"
    if os.path.exists(humidity_path):
        print(f"power cache {len(grid)}", flush=True)
        stored = json.load(open(humidity_path, encoding="utf-8"))
        humidity = [stored.get(f"{cell['lon']:.2f},{cell['lat']:.2f}") for cell in grid]
    else:
        print(f"power {len(grid)}", flush=True)
        with ThreadPoolExecutor(max_workers=8) as pool:
            humidity = list(pool.map(lambda cell: driest_humidity(cell["lon"], cell["lat"]), grid))
        json.dump(
            {f"{cell['lon']:.2f},{cell['lat']:.2f}": value for cell, value in zip(grid, humidity)},
            open(humidity_path, "w", encoding="utf-8"),
        )
    dems: dict[tuple[int, int], object] = {}
    covers: dict[tuple[int, int], object] = {}
    out = os.path.join(os.path.dirname(__file__), "..", "src", "risk", "ahp-inputs.json")
    rows = []
    done: set[tuple[float, float]] = set()
    if os.path.exists(out):
        previous = json.load(open(out, encoding="utf-8"))
        rows.extend(previous)
        done = {(row["lon"], row["lat"]) for row in previous}
        print(f"resume {len(done)}", flush=True)
    for index, cell in enumerate(grid):
        lon, lat = cell["lon"], cell["lat"]
        if (lon, lat) in done:
            continue
        dem_key = dem_url(lat, lon)
        if dem_key[1:] not in dems:
            dems[dem_key[1:]] = open_raster(dem_key[0])
        cover_key = worldcover_url(lat, lon)
        if cover_key[1:] not in covers:
            covers[cover_key[1:]] = open_raster(cover_key[0])
        dem = dems[dem_key[1:]]
        cover_ds = covers[cover_key[1:]]
        ground = terrain(dem, lon, lat) if dem is not None else None
        cover = land_and_field(cover_ds, lon, lat) if cover_ds is not None else None
        if ground is None or cover is None or humidity[index] is None:
            continue
        elevation, slope, aspect = ground
        forest, field_m = cover
        road_m = nearest_line(collected.roads, lon, lat, 2500)
        stream_m = nearest_line(collected.streams, lon, lat, 1000)
        place_m = nearest_point(collected.places, lon, lat, 4000)
        rows.append(
            {
                "lon": lon,
                "lat": lat,
                "forest": forest,
                "humidity": round(humidity[index], 2),
                "elevation": round(elevation, 1),
                "road_m": round(road_m, 1),
                "slope": round(slope, 2),
                "stream_m": round(stream_m, 1),
                "aspect": None if aspect is None else round(aspect, 1),
                "field_m": round(field_m, 1),
                "place_m": round(place_m, 1),
            }
        )
        if index % 40 == 0:
            print(f"cell {index} rows {len(rows)}", flush=True)
    out = os.path.join(os.path.dirname(__file__), "..", "src", "risk", "ahp-inputs.json")
    with open(out, "w", encoding="utf-8") as handle:
        json.dump(rows, handle, separators=(",", ":"))
    print(f"wrote {len(rows)}", flush=True)


if __name__ == "__main__":
    main()
