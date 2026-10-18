"""Build contour lines and path elevations from AWS Terrain Tiles.

Source: https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png
No API key. Terrarium RGB encoding. Output is committed so the app does not
fetch the DEM at runtime except through MapLibre's own terrain tiles.

Writes:
  src/data/derived.ts     path coordinates + elevation metres
  src/data/contours.json  contour LineStrings for the same boxes
"""

from __future__ import annotations

import json
import math
import struct
import urllib.request
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TILE = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
Z = 11
INTERVAL_M = 200
_CACHE: dict[tuple[int, int, int], tuple[int, int, int, list[bytearray]]] = {}

# [lng, lat], ignition first. Keep incident ids stable.
PATHS: dict[str, list[list[float]]] = {
    "sample-kon-plong": [
        [108.230, 14.690],
        [108.198, 14.735],
        [108.162, 14.778],
        [108.142, 14.822],
        [108.128, 14.866],
        [108.112, 14.908],
        [108.095, 14.942],
    ],
    "sample-muong-la": [
        [104.060, 21.430],
        [104.120, 21.465],
        [104.175, 21.495],
        [104.230, 21.525],
        [104.275, 21.555],
    ],
    "sample-dam-rong": [
        [108.090, 11.985],
        [108.165, 12.015],
        [108.235, 12.045],
        [108.295, 12.075],
        [108.345, 12.105],
    ],
    "sample-tuong-duong": [
        [104.500, 19.200],
        [104.565, 19.255],
        [104.625, 19.310],
        [104.685, 19.365],
        [104.735, 19.420],
    ],
    "sample-kbang": [
        [108.430, 14.355],
        [108.490, 14.330],
        [108.545, 14.305],
        [108.600, 14.275],
        [108.655, 14.245],
    ],
}

BOXES: dict[str, tuple[float, float, float, float]] = {
    # south, west, north, east — padded around each path
    "sample-kon-plong": (14.62, 108.02, 15.00, 108.30),
    "sample-muong-la": (21.36, 103.98, 21.64, 104.36),
    "sample-dam-rong": (11.90, 108.00, 12.18, 108.42),
    "sample-tuong-duong": (19.12, 104.42, 19.50, 104.82),
    "sample-kbang": (14.16, 108.34, 14.44, 108.74),
}


def paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    if pb <= pc:
        return b
    return c


def read_png(data: bytes) -> tuple[int, int, int, list[bytearray]]:
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    pos = 8
    width = height = color_type = None
    idat = b""
    while pos < len(data):
        length = struct.unpack(">I", data[pos : pos + 4])[0]
        ctype = data[pos + 4 : pos + 8]
        chunk = data[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if ctype == b"IHDR":
            width, height, _bit, color_type = struct.unpack(">IIBB", chunk[:10])
        elif ctype == b"IDAT":
            idat += chunk
        elif ctype == b"IEND":
            break
    if width is None or height is None or color_type is None:
        raise RuntimeError("png missing IHDR")
    raw = zlib.decompress(idat)
    channels = {0: 1, 2: 3, 6: 4}[color_type]
    stride = width * channels
    rows: list[bytearray] = []
    i = 0
    prev = bytearray(stride)
    for _y in range(height):
        filter_type = raw[i]
        i += 1
        row = bytearray(raw[i : i + stride])
        i += stride
        if filter_type == 1:
            for x in range(stride):
                left = row[x - channels] if x >= channels else 0
                row[x] = (row[x] + left) & 255
        elif filter_type == 2:
            for x in range(stride):
                row[x] = (row[x] + prev[x]) & 255
        elif filter_type == 3:
            for x in range(stride):
                left = row[x - channels] if x >= channels else 0
                row[x] = (row[x] + ((left + prev[x]) // 2)) & 255
        elif filter_type == 4:
            for x in range(stride):
                a = row[x - channels] if x >= channels else 0
                b = prev[x]
                c = prev[x - channels] if x >= channels else 0
                row[x] = (row[x] + paeth(a, b, c)) & 255
        elif filter_type != 0:
            raise RuntimeError(f"unsupported filter {filter_type}")
        prev = row
        rows.append(row)
    return width, height, channels, rows


def fetch_tile(z: int, x: int, y: int) -> tuple[int, int, int, list[bytearray]]:
    key = (z, x, y)
    if key not in _CACHE:
        url = TILE.format(z=z, x=x, y=y)
        req = urllib.request.Request(url, headers={"User-Agent": "vn-wildfire-prototype/0.1"})
        with urllib.request.urlopen(req, timeout=40) as resp:
            _CACHE[key] = read_png(resp.read())
    return _CACHE[key]


def merc_frac(lon: float, lat: float, z: int) -> tuple[float, float]:
    n = 2**z
    x = (lon + 180.0) / 360.0 * n
    lat_r = math.radians(max(-85.0, min(85.0, lat)))
    y = (1 - math.log(math.tan(lat_r) + 1 / math.cos(lat_r)) / math.pi) / 2 * n
    return x, y


def sample_elev(lon: float, lat: float, z: int = Z) -> float:
    fx, fy = merc_frac(lon, lat, z)
    tx, ty = int(math.floor(fx)), int(math.floor(fy))
    w, h, ch, rows = fetch_tile(z, tx, ty)
    px = min(w - 1, max(0, int((fx - tx) * w)))
    py = min(h - 1, max(0, int((fy - ty) * h)))
    row = rows[py]
    r, g, b = row[px * ch], row[px * ch + 1], row[px * ch + 2]
    return (r * 256 + g + b / 256.0) - 32768.0


def stitch(south: float, west: float, north: float, east: float, z: int, step: int = 2):
    fx0, fy1 = merc_frac(west, south, z)  # south -> larger y
    fx1, fy0 = merc_frac(east, north, z)  # north -> smaller y
    tx0, tx1 = int(math.floor(fx0)), int(math.floor(fx1))
    ty0, ty1 = int(math.floor(fy0)), int(math.floor(fy1))
    tiles: dict[tuple[int, int], tuple[int, int, int, list[bytearray]]] = {}
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            tiles[(tx, ty)] = fetch_tile(z, tx, ty)
    # Sample a regular lon/lat grid so contours are in geographic space.
    cols = max(8, int((east - west) / 0.008))
    rows_n = max(8, int((north - south) / 0.008))
    elev = [[0.0] * cols for _ in range(rows_n)]
    for r in range(rows_n):
        lat = north - (north - south) * r / (rows_n - 1)
        for c in range(cols):
            lon = west + (east - west) * c / (cols - 1)
            elev[r][c] = sample_elev(lon, lat, z)
    return elev, south, west, north, east


def segments_at(grid: list[list[float]], level: float) -> list[tuple[tuple[float, float], tuple[float, float]]]:
    rows_n = len(grid)
    cols = len(grid[0])
    segs: list[tuple[tuple[float, float], tuple[float, float]]] = []

    def interp(v1: float, v2: float, i1: float, i2: float) -> float:
        if v1 == v2:
            return (i1 + i2) / 2
        t = (level - v1) / (v2 - v1)
        return i1 + (i2 - i1) * t

    for r in range(rows_n - 1):
        for c in range(cols - 1):
            v00 = grid[r][c]
            v10 = grid[r][c + 1]
            v11 = grid[r + 1][c + 1]
            v01 = grid[r + 1][c]
            # bit 1 top-left, 2 top-right, 4 bottom-right, 8 bottom-left above level
            idx = 0
            if v00 >= level:
                idx |= 1
            if v10 >= level:
                idx |= 2
            if v11 >= level:
                idx |= 4
            if v01 >= level:
                idx |= 8
            if idx == 0 or idx == 15:
                continue
            top = (interp(v00, v10, c, c + 1), r)
            right = (c + 1, interp(v10, v11, r, r + 1))
            bottom = (interp(v01, v11, c, c + 1), r + 1)
            left = (c, interp(v00, v01, r, r + 1))
            # (x, y) with x = col, y = row
            edges = {
                "t": (top[0], top[1]),
                "r": (right[0], right[1]),
                "b": (bottom[0], bottom[1]),
                "l": (left[0], left[1]),
            }
            pairs = {
                1: ("l", "t"),
                2: ("t", "r"),
                3: ("l", "r"),
                4: ("r", "b"),
                5: ("l", "t"),  # saddle resolved below
                6: ("t", "b"),
                7: ("l", "b"),
                8: ("b", "l"),
                9: ("t", "b"),
                10: ("t", "r"),
                11: ("r", "b"),
                12: ("l", "r"),
                13: ("t", "r"),
                14: ("l", "t"),
            }
            if idx in (5, 10):
                # Ambiguous saddle: connect along the average.
                avg = (v00 + v10 + v11 + v01) / 4
                if idx == 5:
                    choice = [("l", "b"), ("t", "r")] if avg >= level else [("l", "t"), ("r", "b")]
                else:
                    choice = [("t", "l"), ("r", "b")] if avg >= level else [("t", "r"), ("l", "b")]
                for a, b in choice:
                    segs.append((edges[a], edges[b]))
                continue
            pair = pairs.get(idx)
            if pair:
                segs.append((edges[pair[0]], edges[pair[1]]))
    return segs


def join(segs: list[tuple[tuple[float, float], tuple[float, float]]]) -> list[list[tuple[float, float]]]:
    unused = list(segs)
    lines: list[list[tuple[float, float]]] = []

    def key(p: tuple[float, float]) -> tuple[int, int]:
        return (round(p[0] * 20), round(p[1] * 20))

    while unused:
        a, b = unused.pop()
        line = [a, b]
        extended = True
        while extended:
            extended = False
            head, tail = key(line[0]), key(line[-1])
            for i, (p, q) in enumerate(unused):
                if key(p) == tail:
                    line.append(q)
                    unused.pop(i)
                    extended = True
                    break
                if key(q) == tail:
                    line.append(p)
                    unused.pop(i)
                    extended = True
                    break
                if key(q) == head:
                    line.insert(0, p)
                    unused.pop(i)
                    extended = True
                    break
                if key(p) == head:
                    line.insert(0, q)
                    unused.pop(i)
                    extended = True
                    break
        if len(line) >= 4:
            lines.append(line)
    return lines


def simplify(points: list[tuple[float, float]], epsilon: float) -> list[tuple[float, float]]:
    if len(points) < 3:
        return points

    def dist(p, a, b) -> float:
        ax, ay = a
        bx, by = b
        px, py = p
        dx, dy = bx - ax, by - ay
        if dx == 0 and dy == 0:
            return math.hypot(px - ax, py - ay)
        t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
        return math.hypot(px - (ax + t * dx), py - (ay + t * dy))

    def rec(pts: list[tuple[float, float]]) -> list[tuple[float, float]]:
        if len(pts) < 3:
            return pts
        a, b = pts[0], pts[-1]
        idx, best = 0, 0.0
        for i in range(1, len(pts) - 1):
            d = dist(pts[i], a, b)
            if d > best:
                idx, best = i, d
        if best > epsilon:
            left = rec(pts[: idx + 1])
            right = rec(pts[idx:])
            return left[:-1] + right
        return [a, b]

    return rec(points)


def contours_for(box: tuple[float, float, float, float], incident_id: str) -> list[dict]:
    south, west, north, east = box
    grid, south, west, north, east = stitch(south, west, north, east, Z)
    rows_n = len(grid)
    cols = len(grid[0])
    flat = [v for row in grid for v in row]
    lo, hi = min(flat), max(flat)
    features = []
    level = math.ceil(lo / INTERVAL_M) * INTERVAL_M
    while level < hi:
        segs = segments_at(grid, level)
        for line in join(segs):
            coords = []
            for x, y in line:
                lon = west + (east - west) * (x / (cols - 1))
                lat = north - (north - south) * (y / (rows_n - 1))
                coords.append([round(lon, 5), round(lat, 5)])
            coords = [[a, b] for a, b in simplify([(c[0], c[1]) for c in coords], 0.004)]
            # drop the closing duplicate simplify may not, and tiny specks
            if len(coords) < 4:
                continue
            features.append(
                {
                    "type": "Feature",
                    "properties": {"elev": int(level), "incident": incident_id},
                    "geometry": {"type": "LineString", "coordinates": coords},
                }
            )
        level += INTERVAL_M
    return features


def ts_number(n: float) -> str:
    return f"{n:.1f}"


def write_derived(elevations: dict[str, list[float]]) -> None:
    lines = [
        "// Generated by scripts/build_terrain.py — do not edit.",
        "// Elevations are metres sampled from AWS Terrain Tiles (terrarium) at each path vertex.",
        "",
        "export const DERIVED_PATHS: Record<string, [number, number][]> = {",
    ]
    for inc_id, path in PATHS.items():
        body = ", ".join(f"[{p[0]:.5f}, {p[1]:.5f}]" for p in path)
        lines.append(f"  {json.dumps(inc_id)}: [{body}],")
    lines.append("};")
    lines.append("")
    lines.append("export const DERIVED_ELEV_M: Record<string, number[]> = {")
    for inc_id, elevs in elevations.items():
        body = ", ".join(ts_number(v) for v in elevs)
        lines.append(f"  {json.dumps(inc_id)}: [{body}],")
    lines.append("};")
    lines.append("")
    out = ROOT / "src" / "data" / "derived.ts"
    out.write_text("\n".join(lines), encoding="utf-8")
    print(f"wrote {out}")


def main() -> None:
    elevations: dict[str, list[float]] = {}
    features: list[dict] = []
    for inc_id, path in PATHS.items():
        elevs = [round(sample_elev(lng, lat), 1) for lng, lat in path]
        elevations[inc_id] = elevs
        print(inc_id, "elev", elevs)
        features.extend(contours_for(BOXES[inc_id], inc_id))
        print(f"  contours so far {len(features)}")
    write_derived(elevations)
    collection = {"type": "FeatureCollection", "features": features}
    contour_path = ROOT / "src" / "data" / "contours.json"
    contour_path.write_text(json.dumps(collection, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {contour_path} features={len(features)} bytes={contour_path.stat().st_size}")


if __name__ == "__main__":
    main()
