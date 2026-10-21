"""Build the bundled built-up point grid.

OpenStreetMap only, plus the committed KCN/KCX/factory list.
The distance test matches uploads/an.py: great-circle kilometres from a
point set, not a polygon buffer. Villages are not included.

Points:
  residential, commercial, and retail landuse rings
  industrial landuse, man_made=works, power=plant, industrial=*
  place=city, place=town, and place=suburb nodes (not the admin polygon)
  pipeline/src/urban/industrial-features.json (the KCN/KCX/factory list)

Rings are thinned to one point per THIN_DEG cell so a 5 km query does not
walk every vertex. The worker keeps a 0.1 degree grid index.

  python3 scripts/build-builtup-grid.py \
    --pbf /tmp/mask/osm/vietnam.osm.pbf \
    --features /tmp/mask/osm/features.jsonl \
    --industrial src/urban/industrial-features.json \
    --out src/urban/builtup-grid.json
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

THIN_DEG = 0.002
CELL_DEG = 0.1
URBAN_LANDUSE = {"residential", "commercial", "retail"}
PLACES = {"city", "town", "suburb"}


def thin_key(lat: float, lon: float) -> tuple[int, int]:
    return (round(lat / THIN_DEG), round(lon / THIN_DEG))


def add_point(buckets: dict[str, dict[tuple[int, int], tuple[int, int]]], layer: str, lat: float, lon: float) -> None:
    if not (8.0 <= lat <= 23.6 and 102.0 <= lon <= 117.5):
        return
    cell = buckets.setdefault(layer, {})
    key = thin_key(lat, lon)
    if key not in cell:
        cell[key] = (round(lat * 1000), round(lon * 1000))


def add_rings(buckets: dict[str, dict[tuple[int, int], tuple[int, int]]], layer: str, rings: list) -> None:
    for ring in rings or []:
        for position in ring or []:
            if not isinstance(position, (list, tuple)) or len(position) < 2:
                continue
            lon, lat = float(position[0]), float(position[1])
            add_point(buckets, layer, lat, lon)


def layer_of_feature(kind: str) -> str:
    if kind in URBAN_LANDUSE:
        return kind
    if kind in {"industrial", "zone"}:
        return "industrial"
    if kind == "plant":
        return "plant"
    return ""


def read_features(path: Path, buckets: dict[str, dict[tuple[int, int], tuple[int, int]]]) -> None:
    with path.open(encoding="utf-8") as handle:
        for line in handle:
            if not line.strip():
                continue
            row = json.loads(line)
            layer = layer_of_feature(str(row.get("k") or ""))
            if not layer:
                continue
            if row.get("pt"):
                lon, lat = row["pt"]
                add_point(buckets, layer, float(lat), float(lon))
            add_rings(buckets, layer, row.get("rings") or [])


def read_industrial(path: Path, buckets: dict[str, dict[tuple[int, int], tuple[int, int]]]) -> None:
    rows = json.loads(path.read_text(encoding="utf-8"))
    for row in rows:
        if row.get("pt"):
            lon, lat = row["pt"]
            add_point(buckets, "kcn", float(lat), float(lon))
        add_rings(buckets, "kcn", row.get("rings") or [])


def read_places(path: Path, buckets: dict[str, dict[tuple[int, int], tuple[int, int]]]) -> None:
    import osmium

    class Places(osmium.SimpleHandler):
        def node(self, node) -> None:  # noqa: N802
            place = node.tags.get("place") or ""
            if place not in PLACES or not node.location.valid():
                return
            add_point(buckets, f"place_{place}", node.location.lat, node.location.lon)

    handler = Places()
    handler.apply_file(str(path), locations=True)


def pack(buckets: dict[str, dict[tuple[int, int], tuple[int, int]]]) -> dict:
    cells: dict[str, list[list[int]]] = {}
    counts = {layer: len(points) for layer, points in sorted(buckets.items())}
    for points in buckets.values():
        for lat_e3, lon_e3 in points.values():
            key = f"{math.floor((lat_e3 / 1000) / CELL_DEG)}:{math.floor((lon_e3 / 1000) / CELL_DEG)}"
            cells.setdefault(key, []).append([lat_e3, lon_e3])
    for points in cells.values():
        points.sort()
    return {
        "schema": "vn-wildfire-builtup-grid-v1",
        "cell_deg": CELL_DEG,
        "thin_deg": THIN_DEG,
        "counts": counts,
        "points": sum(counts.values()),
        "cells": dict(sorted(cells.items())),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pbf", required=True)
    parser.add_argument("--features", required=True)
    parser.add_argument("--industrial", required=True)
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    buckets: dict[str, dict[tuple[int, int], tuple[int, int]]] = {}
    read_features(Path(args.features), buckets)
    read_industrial(Path(args.industrial), buckets)
    read_places(Path(args.pbf), buckets)
    body = pack(buckets)
    out = Path(args.out)
    out.write_text(json.dumps(body, separators=(",", ":")), encoding="utf-8")
    print(json.dumps({"points": body["points"], "cells": len(body["cells"]), "counts": body["counts"], "bytes": out.stat().st_size}))


if __name__ == "__main__":
    main()
