"""Print a coarse elevation grid for candidate Vietnam mountain boxes.

Uses AWS Open Data Terrain Tiles (terrarium). No API key.
"""

from __future__ import annotations

import math
import struct
import urllib.request
import zlib

TILE = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
_CACHE: dict[tuple[int, int, int], tuple[int, int, int, list[bytearray]]] = {}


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


def tile_xyz(lat: float, lon: float, z: int) -> tuple[int, int]:
    n = 2**z
    x = int((lon + 180.0) / 360.0 * n)
    lat_r = math.radians(lat)
    y = int((1 - math.log(math.tan(lat_r) + 1 / math.cos(lat_r)) / math.pi) / 2 * n)
    return x, y


def elev_at(lat: float, lon: float, z: int = 10) -> float:
    x, y = tile_xyz(lat, lon, z)
    key = (z, x, y)
    if key not in _CACHE:
        url = TILE.format(z=z, x=x, y=y)
        req = urllib.request.Request(url, headers={"User-Agent": "vn-wildfire-prototype/0.1"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = resp.read()
        _CACHE[key] = read_png(data)
    w, h, ch, rows = _CACHE[key]
    n = 2**z
    fx = (lon + 180.0) / 360.0 * n
    lat_r = math.radians(lat)
    fy = (1 - math.log(math.tan(lat_r) + 1 / math.cos(lat_r)) / math.pi) / 2 * n
    px = min(w - 1, max(0, int((fx - x) * w)))
    py = min(h - 1, max(0, int((fy - y) * h)))
    row = rows[py]
    r, g, b = row[px * ch], row[px * ch + 1], row[px * ch + 2]
    return (r * 256 + g + b / 256.0) - 32768


def grid(name: str, lat0: float, lat1: float, lon0: float, lon1: float, rows: int = 5, cols: int = 6) -> None:
    print(f"\n== {name} ==")
    for r in range(rows):
        lat = lat1 - (lat1 - lat0) * r / (rows - 1)
        vals = []
        for c in range(cols):
            lon = lon0 + (lon1 - lon0) * c / (cols - 1)
            h = elev_at(lat, lon)
            vals.append(f"{h:6.0f}")
        print(f"lat {lat:7.3f}  " + " ".join(vals))


if __name__ == "__main__":
    grid("Kon Plong", 14.62, 14.95, 108.05, 108.42)
    grid("Muong La", 21.35, 21.65, 103.95, 104.35)
    grid("Dam Rong", 11.85, 12.15, 108.00, 108.40)
    grid("Tuong Duong", 19.10, 19.45, 104.35, 104.75)
    grid("Kbang", 14.15, 14.45, 108.40, 108.75)
