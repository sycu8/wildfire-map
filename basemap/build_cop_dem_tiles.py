#!/usr/bin/env python3
"""Build Web Mercator elevation tiles for Vietnam from Copernicus DEM GLO-30 (or GLO-90).

Source cells are the Copernicus DEM Cloud-Optimized GeoTIFFs in the public AWS Open Data
buckets copernicus-dem-30m and copernicus-dem-90m (https://registry.opendata.aws/copernicus-dem/),
one 1x1 degree file per cell, read with no account. Cells that are all sea are not in the
bucket's tileList.txt and are skipped.

Tiles are 256 px PNG, Terrarium encoded by default (metres = R*256 + G + B/256 - 32768), the
format the map already decodes for /tiles/terrain. `--encoding mapbox` writes Mapbox
terrain-RGB instead (metres = -10000 + (R*65536 + G*256 + B) * 0.1), as three-geo expects.
The deepest zoom is sampled bilinearly from the cells; each shallower zoom averages its four
children. Tiles with no Copernicus cell under them are not written, and the site treats the
404 as sea.

Upload to R2 is off unless --upload is passed. Keys are tiles/terrain/{z}/{x}/{y}.png in
bucket vn-wildfire-assets, which the Worker already serves at /tiles/terrain/{z}/{x}/{y}.png.
This script does not change Cloudflare configuration.

Licence: Copernicus WorldDEM-30 (GLO-30) / WorldDEM-90 (GLO-90), free of charge with the
notice in docs/LICENSES.md kept wherever the tiles are shown.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import subprocess
import urllib.error
import urllib.request
from collections import OrderedDict
from pathlib import Path

# Mainland plus Hoàng Sa and Trường Sa. Matches the backend VIETNAM_BBOX.
DEFAULT_BBOX = (102.0, 6.5, 117.5, 23.5)
BUCKET = "vn-wildfire-assets"
KEY_PREFIX = "tiles/terrain"
DATASETS = {
    "glo-30": ("https://copernicus-dem-30m.s3.amazonaws.com", "10"),
    "glo-90": ("https://copernicus-dem-90m.s3.amazonaws.com", "30"),
}
TILE = 256


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--bbox", default=",".join(str(value) for value in DEFAULT_BBOX), help="minLon,minLat,maxLon,maxLat")
    parser.add_argument("--dataset", choices=sorted(DATASETS), default="glo-30")
    parser.add_argument("--min-zoom", type=int, default=5)
    parser.add_argument("--max-zoom", type=int, default=12)
    parser.add_argument("--encoding", choices=("terrarium", "mapbox"), default="terrarium")
    parser.add_argument("--cache", type=Path, default=Path("basemap/out/cop-dem"), help="Downloaded cells")
    parser.add_argument("--out", type=Path, default=Path("basemap/out/terrain"))
    parser.add_argument("--cells-only", action="store_true", help="Print the Copernicus cells for the bbox and exit")
    parser.add_argument("--upload", action="store_true", help="Put PNGs into R2. Off by default")
    parser.add_argument("--wrangler", default="wrangler")
    return parser.parse_args()


def bbox_of(text: str) -> tuple[float, float, float, float]:
    parts = [float(item) for item in text.split(",")]
    if len(parts) != 4 or not (parts[0] < parts[2] and parts[1] < parts[3]):
        raise SystemExit("bbox must be minLon,minLat,maxLon,maxLat")
    return parts[0], parts[1], parts[2], parts[3]


def cell_name(dataset: str, lat: int, lon: int) -> str:
    code = DATASETS[dataset][1]
    ns = f"N{lat:02d}" if lat >= 0 else f"S{-lat:02d}"
    ew = f"E{lon:03d}" if lon >= 0 else f"W{-lon:03d}"
    return f"Copernicus_DSM_COG_{code}_{ns}_00_{ew}_00_DEM"


def listed_cells(dataset: str) -> set[str]:
    base = DATASETS[dataset][0]
    with urllib.request.urlopen(f"{base}/tileList.txt", timeout=120) as response:
        return {line.strip() for line in response.read().decode().splitlines() if line.strip()}


def cells_for(dataset: str, bbox: tuple[float, float, float, float], listed: set[str]) -> dict[tuple[int, int], str]:
    west, south, east, north = bbox
    cells = {}
    for lat in range(math.floor(south), math.ceil(north)):
        for lon in range(math.floor(west), math.ceil(east)):
            name = cell_name(dataset, lat, lon)
            if name in listed:
                cells[(lat, lon)] = name
    return cells


def download(dataset: str, name: str, cache: Path) -> Path:
    target = cache / dataset / f"{name}.tif"
    if target.exists() and target.stat().st_size > 0:
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    url = f"{DATASETS[dataset][0]}/{name}/{name}.tif"
    partial = target.with_suffix(".part")
    with urllib.request.urlopen(url, timeout=600) as response, open(partial, "wb") as out:
        while chunk := response.read(1 << 20):
            out.write(chunk)
    partial.rename(target)
    return target


class Cells:
    """Copernicus cells as float32 arrays, a few at a time."""

    def __init__(self, dataset: str, cells: dict[tuple[int, int], str], cache: Path, keep: int = 9):
        self.dataset = dataset
        self.cells = cells
        self.cache = cache
        self.keep = keep
        self.loaded: OrderedDict[tuple[int, int], tuple] = OrderedDict()

    def get(self, key: tuple[int, int]):
        if key in self.loaded:
            self.loaded.move_to_end(key)
            return self.loaded[key]
        import rasterio

        path = download(self.dataset, self.cells[key], self.cache)
        with rasterio.open(path) as src:
            data = src.read(1).astype("float32")
            nodata = src.nodata
            inverse = ~src.transform
        if nodata is not None:
            data[data == nodata] = 0
        self.loaded[key] = (data, inverse)
        while len(self.loaded) > self.keep:
            self.loaded.popitem(last=False)
        return self.loaded[key]


def tile_range(bbox: tuple[float, float, float, float], zoom: int) -> tuple[int, int, int, int]:
    west, south, east, north = bbox
    n = 2**zoom

    def tx(lon: float) -> int:
        return min(n - 1, max(0, math.floor((lon + 180) / 360 * n)))

    def ty(lat: float) -> int:
        rad = math.radians(max(-85, min(85, lat)))
        return min(n - 1, max(0, math.floor((1 - math.log(math.tan(rad) + 1 / math.cos(rad)) / math.pi) / 2 * n)))

    return tx(west), ty(north), tx(east), ty(south)


def pixel_lonlat(zoom: int, x: int, y: int):
    import numpy as np

    n = 2**zoom
    offsets = (np.arange(TILE, dtype="float64") + 0.5) / TILE
    lon = (x + offsets) / n * 360 - 180
    merc = math.pi * (1 - 2 * (y + offsets) / n)
    lat = np.degrees(np.arctan(np.sinh(merc)))
    return np.meshgrid(lon, lat)


def sample_tile(zoom: int, x: int, y: int, cells: Cells):
    import numpy as np

    lon, lat = pixel_lonlat(zoom, x, y)
    out = np.zeros((TILE, TILE), dtype="float32")
    covered = False
    for cell_lat in range(math.floor(lat.min()), math.floor(lat.max()) + 1):
        for cell_lon in range(math.floor(lon.min()), math.floor(lon.max()) + 1):
            if (cell_lat, cell_lon) not in cells.cells:
                continue
            mask = (np.floor(lat) == cell_lat) & (np.floor(lon) == cell_lon)
            if not mask.any():
                continue
            covered = True
            data, inverse = cells.get((cell_lat, cell_lon))
            cols, rows = inverse * (lon[mask], lat[mask])
            # rasterio's transform is pixel-is-area: centres sit at +0.5.
            cols = np.clip(cols - 0.5, 0, data.shape[1] - 1)
            rows = np.clip(rows - 0.5, 0, data.shape[0] - 1)
            c0 = np.floor(cols).astype("int64")
            r0 = np.floor(rows).astype("int64")
            c1 = np.minimum(c0 + 1, data.shape[1] - 1)
            r1 = np.minimum(r0 + 1, data.shape[0] - 1)
            fx = (cols - c0).astype("float32")
            fy = (rows - r0).astype("float32")
            top = data[r0, c0] * (1 - fx) + data[r0, c1] * fx
            bottom = data[r1, c0] * (1 - fx) + data[r1, c1] * fx
            out[mask] = top * (1 - fy) + bottom * fy
    return out if covered else None


def encode(heights, encoding: str):
    import numpy as np

    rgb = np.zeros((TILE, TILE, 3), dtype="uint8")
    if encoding == "mapbox":
        value = np.clip(np.round((heights + 10000) * 10), 0, 2**24 - 1).astype("int64")
        rgb[..., 0] = (value >> 16) & 255
        rgb[..., 1] = (value >> 8) & 255
        rgb[..., 2] = value & 255
    else:
        value = np.clip(heights + 32768, 0, 65535.996)
        whole = np.floor(value).astype("int64")
        rgb[..., 0] = whole >> 8
        rgb[..., 1] = whole & 255
        rgb[..., 2] = np.floor((value - whole) * 256).astype("int64")
    return rgb


def decode(rgb, encoding: str):
    rgb = rgb.astype("float32")
    if encoding == "mapbox":
        return -10000 + (rgb[..., 0] * 65536 + rgb[..., 1] * 256 + rgb[..., 2]) * 0.1
    return rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768


def write_png(path: Path, rgb) -> None:
    from PIL import Image

    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgb, mode="RGB").save(path, format="PNG", optimize=True)


def read_png(path: Path):
    import numpy as np
    from PIL import Image

    return np.asarray(Image.open(path).convert("RGB"))


def build(args: argparse.Namespace, bbox, cells: Cells) -> dict[int, int]:
    import numpy as np

    counts: dict[int, int] = {}
    top = args.max_zoom
    x0, y0, x1, y1 = tile_range(bbox, top)
    written = 0
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            heights = sample_tile(top, x, y, cells)
            if heights is None:
                continue
            write_png(args.out / str(top) / str(x) / f"{y}.png", encode(heights, args.encoding))
            written += 1
        print(f"z{top} column {x - x0 + 1}/{x1 - x0 + 1} tiles={written}", flush=True)
    counts[top] = written
    for zoom in range(top - 1, args.min_zoom - 1, -1):
        x0, y0, x1, y1 = tile_range(bbox, zoom)
        written = 0
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                quad = np.zeros((TILE * 2, TILE * 2), dtype="float32")
                found = False
                for dx in (0, 1):
                    for dy in (0, 1):
                        child = args.out / str(zoom + 1) / str(x * 2 + dx) / f"{y * 2 + dy}.png"
                        if child.exists():
                            found = True
                            quad[dy * TILE : (dy + 1) * TILE, dx * TILE : (dx + 1) * TILE] = decode(read_png(child), args.encoding)
                if not found:
                    continue
                heights = quad.reshape(TILE, 2, TILE, 2).mean(axis=(1, 3))
                write_png(args.out / str(zoom) / str(x) / f"{y}.png", encode(heights, args.encoding))
                written += 1
        counts[zoom] = written
        print(f"z{zoom} tiles={written}", flush=True)
    return counts


def upload_tree(out: Path, wrangler: str) -> None:
    if not os.environ.get("CLOUDFLARE_API_TOKEN") or not os.environ.get("CLOUDFLARE_ACCOUNT_ID"):
        raise SystemExit("upload needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID")
    for path in sorted(out.rglob("*.png")):
        rel = path.relative_to(out).as_posix()
        subprocess.check_call(
            [wrangler, "r2", "object", "put", f"{BUCKET}/{KEY_PREFIX}/{rel}", "--file", str(path), "--content-type", "image/png", "--remote"],
            env=os.environ,
        )


def main() -> None:
    args = parse_args()
    bbox = bbox_of(args.bbox)
    if not 0 <= args.min_zoom <= args.max_zoom <= 14:
        raise SystemExit("zooms must satisfy 0 <= min <= max <= 14")
    try:
        listed = listed_cells(args.dataset)
    except urllib.error.URLError as error:
        raise SystemExit(f"cannot read the {args.dataset} tile list: {error}")
    found = cells_for(args.dataset, bbox, listed)
    print(f"dataset={args.dataset} cells={len(found)} bbox={bbox}")
    if args.cells_only:
        for key, name in sorted(found.items()):
            print(f"  {key} {name}")
        return
    if not found:
        raise SystemExit("no Copernicus cells under the bbox")
    counts = build(args, bbox, Cells(args.dataset, found, args.cache))
    manifest = {
        "source": f"Copernicus DEM {args.dataset.upper()}",
        "bucket": DATASETS[args.dataset][0],
        "encoding": args.encoding,
        "tileSize": TILE,
        "bbox": list(bbox),
        "minzoom": args.min_zoom,
        "maxzoom": args.max_zoom,
        "tiles": counts,
        "attribution": "Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.",
    }
    (args.out / "manifest.json").write_text(json.dumps(manifest, indent=2))
    print(f"wrote {sum(counts.values())} tiles under {args.out}")
    if args.upload:
        upload_tree(args.out, args.wrangler)


if __name__ == "__main__":
    main()
