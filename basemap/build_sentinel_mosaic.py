#!/usr/bin/env python3
"""Build a dry-season Sentinel-2 L2A true-colour XYZ mosaic for Vietnam.

Scenes are searched with no account on the Element84 Earth Search STAC API
(collection sentinel-2-l2a). Pixels are the `visual` Cloud-Optimized GeoTIFFs
in s3://sentinel-cogs (RequesterPays: false), listed at
https://registry.opendata.aws/sentinel-2-l2a-cogs/.

The mosaic is a per-MGRS-cell median of the clearest scenes in the dry-season
window, cut into Web Mercator JPEG tiles. Upload to R2 is off unless --upload
is passed. Keys are tiles/sentinel/{z}/{x}/{y}.jpg in bucket vn-wildfire-assets.

This script does not change Cloudflare configuration.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import subprocess
import urllib.request
from collections import defaultdict
from pathlib import Path

STAC_SEARCH = "https://earth-search.aws.element84.com/v1/search"
COLLECTION = "sentinel-2-l2a"
# Mainland plus Hoàng Sa and Trường Sa. Matches the backend VIETNAM_BBOX.
DEFAULT_BBOX = (102.0, 6.5, 117.5, 23.5)
BUCKET = "vn-wildfire-assets"
KEY_PREFIX = "tiles/sentinel"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bbox", default=",".join(str(value) for value in DEFAULT_BBOX))
    parser.add_argument("--start", default="2026-01-01", help="Dry-season start, YYYY-MM-DD")
    parser.add_argument("--end", default="2026-03-31", help="Dry-season end, YYYY-MM-DD")
    parser.add_argument("--cloud", type=float, default=30, help="Keep scenes with eo:cloud_cover below this")
    parser.add_argument("--per-cell", type=int, default=5, help="Clearest scenes to median in each MGRS cell")
    parser.add_argument("--max-zoom", type=int, default=11)
    parser.add_argument("--max-cells", type=int, default=0, help="Stop after this many MGRS cells. 0 means all")
    parser.add_argument("--out", type=Path, default=Path("basemap/out"))
    parser.add_argument("--search-only", action="store_true", help="Print the STAC selection and exit")
    parser.add_argument("--upload", action="store_true", help="Put JPEGs into R2. Off by default")
    parser.add_argument("--wrangler", default="wrangler")
    return parser.parse_args()


def bbox_of(text: str) -> list[float]:
    parts = [float(item) for item in text.split(",")]
    if len(parts) != 4 or not (parts[0] < parts[2] and parts[1] < parts[3]):
        raise SystemExit("bbox must be minLon,minLat,maxLon,maxLat")
    return parts


def stac_page(url: str, payload: dict | None) -> dict:
    data = None if payload is None else json.dumps(payload).encode()
    headers = {"Accept": "application/geo+json"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(url, data=data, headers=headers, method="POST" if data else "GET")
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.load(response)


def stac_search(bbox: list[float], start: str, end: str, cloud: float) -> list[dict]:
    features: list[dict] = []
    url = STAC_SEARCH
    payload: dict | None = {
        "collections": [COLLECTION],
        "bbox": bbox,
        "datetime": f"{start}T00:00:00Z/{end}T23:59:59Z",
        "limit": 100,
        "query": {"eo:cloud_cover": {"lt": cloud}},
    }
    seen: set[str] = set()
    while url:
        marker = url + json.dumps(payload, sort_keys=True)
        if marker in seen:
            break
        seen.add(marker)
        body = stac_page(url, payload)
        features.extend(body.get("features") or [])
        nxt = next((link for link in body.get("links") or [] if link.get("rel") == "next"), None)
        if not nxt or not nxt.get("href"):
            break
        url = str(nxt["href"])
        payload = nxt.get("body") if isinstance(nxt.get("body"), dict) else None
    return features


def mgrs_code(feature: dict) -> str:
    props = feature.get("properties") or {}
    tile = props.get("s2:mgrs_tile") or props.get("mgrs:tile")
    if isinstance(tile, str) and tile:
        return tile
    grid = props.get("grid:code")
    if isinstance(grid, str) and grid.startswith("MGRS-"):
        return grid[5:]
    parts = str(feature.get("id") or "").split("_")
    return parts[1] if len(parts) > 1 else str(feature.get("id"))


def select_scenes(features: list[dict], per_cell: int, max_cells: int) -> dict[str, list[dict]]:
    grouped: dict[str, list[dict]] = defaultdict(list)
    for feature in features:
        visual = (feature.get("assets") or {}).get("visual") or {}
        href = visual.get("href")
        if not isinstance(href, str):
            continue
        cloud = (feature.get("properties") or {}).get("eo:cloud_cover")
        grouped[mgrs_code(feature)].append({"href": href, "cloud": float(cloud or 100), "id": feature.get("id")})
    chosen: dict[str, list[dict]] = {}
    for code, scenes in sorted(grouped.items()):
        scenes.sort(key=lambda item: item["cloud"])
        chosen[code] = scenes[:per_cell]
        if max_cells and len(chosen) >= max_cells:
            break
    return chosen


def lon_to_x(lon: float, zoom: int) -> int:
    return math.floor((lon + 180) / 360 * 2**zoom)


def lat_to_y(lat: float, zoom: int) -> int:
    rad = math.radians(max(-85, min(85, lat)))
    return math.floor((1 - math.log(math.tan(rad) + 1 / math.cos(rad)) / math.pi) / 2 * 2**zoom)


def tile_bounds(zoom: int, x: int, y: int) -> tuple[float, float, float, float]:
    n = 2**zoom

    def lon(px: float) -> float:
        return px / n * 360 - 180

    def lat(py: float) -> float:
        return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * py / n))))

    west, north = lon(x), lat(y)
    east, south = lon(x + 1), lat(y + 1)
    return west, south, east, north


def intersects(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> bool:
    return a[0] < b[2] and a[2] > b[0] and a[1] < b[3] and a[3] > b[1]


def median_cell(scenes: list[dict], dest: Path) -> None:
    import numpy as np
    import rasterio
    from rasterio.enums import Resampling

    arrays = []
    profile = None
    for scene in scenes:
        with rasterio.open(scene["href"]) as src:
            height = max(1, src.height // 4)
            width = max(1, src.width // 4)
            data = src.read(indexes=(1, 2, 3), out_shape=(3, height, width), resampling=Resampling.bilinear)
            arrays.append(data)
            if profile is None:
                profile = src.profile.copy()
                profile.update(
                    driver="GTiff",
                    count=3,
                    dtype="uint8",
                    height=height,
                    width=width,
                    transform=src.transform * src.transform.scale(src.width / width, src.height / height),
                    compress="deflate",
                    photometric="RGB",
                )
    if profile is None or not arrays:
        raise RuntimeError("no visual scenes to mosaic")
    median = np.median(np.stack(arrays, axis=0), axis=0).astype("uint8")
    dest.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(dest, "w", **profile) as dst:
        dst.write(median)


def write_tiles(cells: list[Path], out: Path, max_zoom: int, bbox: list[float]) -> int:
    import numpy as np
    from PIL import Image
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.transform import from_bounds
    from rasterio.warp import reproject, transform_bounds

    opened = []
    for path in cells:
        with rasterio.open(path) as src:
            left, bottom, right, top = transform_bounds(src.crs, "EPSG:4326", *src.bounds, densify_pts=21)
            opened.append((src.read(indexes=(1, 2, 3)), src.transform, src.crs, (left, bottom, right, top)))
    count = 0
    west, south, east, north = bbox
    try:
        for zoom in range(0, max_zoom + 1):
            x0, x1 = lon_to_x(west, zoom), lon_to_x(east, zoom)
            y0, y1 = lat_to_y(north, zoom), lat_to_y(south, zoom)
            for x in range(x0, x1 + 1):
                for y in range(max(0, y0), y1 + 1):
                    bounds = tile_bounds(zoom, x, y)
                    hits = [item for item in opened if intersects(bounds, item[3])]
                    if not hits:
                        continue
                    destination = np.zeros((3, 256, 256), dtype="uint8")
                    filled = np.zeros((256, 256), dtype=bool)
                    for source, transform, crs, _cell_bounds in hits:
                        layer = np.zeros((3, 256, 256), dtype="uint8")
                        reproject(
                            source=source,
                            destination=layer,
                            src_transform=transform,
                            src_crs=crs,
                            dst_transform=from_bounds(*bounds, 256, 256),
                            dst_crs="EPSG:3857",
                            resampling=Resampling.bilinear,
                        )
                        mask = layer.sum(axis=0) > 0
                        for band in range(3):
                            destination[band][mask & ~filled] = layer[band][mask & ~filled]
                        filled |= mask
                    image = Image.fromarray(np.transpose(destination, (1, 2, 0)), mode="RGB")
                    target = out / str(zoom) / str(x) / f"{y}.jpg"
                    target.parent.mkdir(parents=True, exist_ok=True)
                    image.save(target, format="JPEG", quality=82, optimize=True)
                    count += 1
        return count
    finally:
        opened.clear()


def upload_tree(out: Path, wrangler: str) -> None:
    if not os.environ.get("CLOUDFLARE_API_TOKEN") or not os.environ.get("CLOUDFLARE_ACCOUNT_ID"):
        raise SystemExit("upload needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID")
    for path in sorted(out.rglob("*.jpg")):
        rel = path.relative_to(out).as_posix()
        subprocess.check_call(
            [
                wrangler,
                "r2",
                "object",
                "put",
                f"{BUCKET}/{KEY_PREFIX}/{rel}",
                "--file",
                str(path),
                "--content-type",
                "image/jpeg",
                "--remote",
            ],
            env=os.environ,
        )


def main() -> None:
    args = parse_args()
    bbox = bbox_of(args.bbox)
    features = stac_search(bbox, args.start, args.end, args.cloud)
    chosen = select_scenes(features, args.per_cell, args.max_cells)
    print(f"stac features={len(features)} mgrs_cells={len(chosen)} collection={COLLECTION}")
    if args.search_only:
        for code, scenes in list(chosen.items())[:8]:
            print(f"  {code} n={len(scenes)} clearest={scenes[0]['cloud']:.1f} {scenes[0]['href']}")
        return
    work = args.out / "cells"
    cells: list[Path] = []
    for code, scenes in chosen.items():
        dest = work / f"{code}.tif"
        print(f"median {code} from {len(scenes)} scenes")
        median_cell(scenes, dest)
        cells.append(dest)
    if not cells:
        raise SystemExit("no scenes selected")
    count = write_tiles(cells, args.out / "xyz", args.max_zoom, bbox)
    print(f"wrote {count} jpeg tiles under {args.out / 'xyz'}")
    if args.upload:
        upload_tree(args.out / "xyz", args.wrangler)


if __name__ == "__main__":
    main()
