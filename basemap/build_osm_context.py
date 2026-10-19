#!/usr/bin/env python3
"""Build the OSM context tiles the fire deep dive reads.

Input: a Geofabrik Vietnam extract (https://download.geofabrik.de/asia/vietnam-latest.osm.pbf).
Output: web/public/osm/v1/{lat}_{lon}.json, one file per 1 degree cell, plus index.json.

Each tile holds:
  places    named settlements: [lon, lat, kind, name]
            kind: c city, t town, s suburb, v village, h hamlet, d isolated dwelling,
                  l locality, b thôn/bản/khu phố boundary (admin_level 9, label at the ring centroid)
  communes  admin_level 6 rings (xã / phường / đặc khu), simplified: [id, name, [ring, ...]]
  roads     numbered roads (QL, ĐT, ĐH, ...) and named motorway/trunk/primary, merged per
            tile by kind, ref and name: [kind, ref, name, [line, ...]]
A place is in degrees, 4 decimals. A ring or line is a delta list of integer 1e-4 degrees:
[lon0, lat0, dlon1, dlat1, ...], so about 11 m. Rings and lines are simplified with
Douglas-Peucker at about 220 m (roads) and 280 m (communes). The data is © OpenStreetMap contributors, ODbL 1.0.

Usage: python3 basemap/build_osm_context.py vietnam-latest.osm.pbf web/public/osm/v1
Requires pyosmium (pip install osmium).
"""

import json
import math
import os
import sys

import osmium

PLACE_KINDS = {
    "city": "c",
    "town": "t",
    "suburb": "s",
    "village": "v",
    "hamlet": "h",
    "isolated_dwelling": "d",
    "locality": "l",
}
ROAD_KINDS = {"motorway": "m", "trunk": "T", "primary": "p", "secondary": "s", "tertiary": "t"}
TOLERANCE = 0.002
RING_TOLERANCE = 0.0025
WEST, EAST, SOUTH, NORTH = 102.0, 118.0, 6.0, 24.0


def simplify(points, tolerance=TOLERANCE):
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        first, last = stack.pop()
        ax, ay = points[first]
        bx, by = points[last]
        dx, dy = bx - ax, by - ay
        norm = dx * dx + dy * dy
        worst, index = 0.0, -1
        for i in range(first + 1, last):
            px, py = points[i]
            if norm == 0:
                dist = math.hypot(px - ax, py - ay)
            else:
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / norm))
                dist = math.hypot(px - (ax + t * dx), py - (ay + t * dy))
            if dist > worst:
                worst, index = dist, i
        if worst > tolerance and index > 0:
            keep[index] = True
            stack.append((first, index))
            stack.append((index, last))
    return [p for p, k in zip(points, keep) if k]


def flat(points):
    out = []
    px = py = 0
    for lon, lat in points:
        x, y = round(lon * 1e4), round(lat * 1e4)
        if out and x == px and y == py:
            continue
        out.append(x - px)
        out.append(y - py)
        px, py = x, y
    return out


def centroid(ring):
    area = cx = cy = 0.0
    for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1]):
        cross = x0 * y1 - x1 * y0
        area += cross
        cx += (x0 + x1) * cross
        cy += (y0 + y1) * cross
    if abs(area) < 1e-12:
        xs = [p[0] for p in ring]
        ys = [p[1] for p in ring]
        return sum(xs) / len(xs), sum(ys) / len(ys), 0.0
    area *= 0.5
    return cx / (6 * area), cy / (6 * area), abs(area)


def inside(lon, lat):
    return WEST <= lon <= EAST and SOUTH <= lat <= NORTH


class Context(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.places = []
        self.communes = []
        self.roads = []

    def node(self, n):
        kind = PLACE_KINDS.get(n.tags.get("place", ""))
        name = n.tags.get("name")
        if not kind or not name or not n.location.valid():
            return
        lon, lat = n.location.lon, n.location.lat
        if inside(lon, lat):
            self.places.append([round(lon, 4), round(lat, 4), kind, name])

    def way(self, w):
        kind = ROAD_KINDS.get(w.tags.get("highway", ""))
        if not kind:
            return
        ref = w.tags.get("ref", "")
        name = w.tags.get("name", "")
        if not ref and (not name or kind not in ("m", "T", "p")):
            return
        try:
            line = [(nd.lon, nd.lat) for nd in w.nodes if nd.location.valid()]
        except osmium.InvalidLocationError:
            return
        if len(line) < 2 or not any(inside(x, y) for x, y in line):
            return
        self.roads.append([f"w{w.id}", kind, ref, name, simplify(line)])

    def area(self, a):
        if a.from_way() or a.tags.get("boundary") != "administrative":
            return
        level = a.tags.get("admin_level")
        name = a.tags.get("name")
        if level not in ("6", "9") or not name:
            return
        rings = []
        for outer in a.outer_rings():
            ring = [(nd.lon, nd.lat) for nd in outer if nd.location.valid()]
            if len(ring) >= 4:
                rings.append(ring)
        if not rings:
            return
        if level == "9":
            best = max((centroid(ring) for ring in rings), key=lambda c: c[2])
            if inside(best[0], best[1]):
                self.places.append([round(best[0], 4), round(best[1], 4), "b", name])
            return
        simple = [simplify(ring, RING_TOLERANCE) for ring in rings]
        simple = [ring for ring in simple if len(ring) >= 4]
        if simple and any(inside(x, y) for ring in simple for x, y in ring):
            self.communes.append([f"r{a.orig_id()}", name, simple])


def cells_of(points):
    lons = [p[0] for p in points]
    lats = [p[1] for p in points]
    cells = set()
    for lat in range(math.floor(min(lats)), math.floor(max(lats)) + 1):
        for lon in range(math.floor(min(lons)), math.floor(max(lons)) + 1):
            cells.add((lat, lon))
    return cells


def main():
    source, out = sys.argv[1], sys.argv[2]
    handler = Context()
    handler.apply_file(source, locations=True)
    tiles = {}

    def tile(cell):
        if cell not in tiles:
            tiles[cell] = {"places": [], "communes": [], "roads": []}
        return tiles[cell]

    for place in handler.places:
        tile((math.floor(place[1]), math.floor(place[0])))["places"].append(place)
    for cid, name, rings in handler.communes:
        record = [cid, name, [flat(ring) for ring in rings]]
        for cell in cells_of([p for ring in rings for p in ring]):
            tile(cell)["communes"].append(record)
    merged = {}
    for _rid, kind, ref, name, line in handler.roads:
        for cell in cells_of(line):
            merged.setdefault((cell, kind, ref, name), []).append(flat(line))
    for (cell, kind, ref, name), lines in merged.items():
        tile(cell)["roads"].append([kind, ref, name, lines])

    os.makedirs(out, exist_ok=True)
    for name in os.listdir(out):
        if name.endswith(".json"):
            os.remove(os.path.join(out, name))
    index = []
    total = 0
    for (lat, lon), body in sorted(tiles.items()):
        if not (SOUTH <= lat < NORTH and WEST <= lon < EAST):
            continue
        key = f"{lat}_{lon}"
        doc = {
            "v": 1,
            "tile": key,
            "attribution": "© OpenStreetMap contributors, ODbL 1.0",
            **body,
        }
        text = json.dumps(doc, ensure_ascii=False, separators=(",", ":"))
        with open(os.path.join(out, f"{key}.json"), "w", encoding="utf-8") as handle:
            handle.write(text)
        total += len(text.encode("utf-8"))
        index.append(key)
    with open(os.path.join(out, "index.json"), "w", encoding="utf-8") as handle:
        json.dump({"v": 1, "tiles": index, "source": os.path.basename(source)}, handle, separators=(",", ":"))
    print(f"{len(index)} tiles, {total / 1e6:.2f} MB, {len(handler.places)} places, "
          f"{len(handler.communes)} communes, {len(handler.roads)} roads")


if __name__ == "__main__":
    main()
