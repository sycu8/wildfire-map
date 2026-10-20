#!/usr/bin/env python3
"""Write a spread-cache file (weather/spread/latest.json shape) for a few points from NOAA GFS.

Offline helper for `scripts/deepdive-fixture.ts`. It reads a small GRIB2 subregion through
the NOMADS GRIB filter (https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl) and decodes
it with eccodes (pip install eccodes eccodeslib). Not used by the Worker or by `npm test`.

    python3 scripts/gfs_point_sample.py out.json 19.10,104.71 22.33,103.80
"""

import datetime as dt
import json
import math
import sys
import tempfile
import urllib.parse
import urllib.request

import eccodes

ATTRIBUTION = (
    "NOAA GFS 0.25° forecast, U.S. National Weather Service / National Centers for Environmental Prediction. "
    "Public domain (U.S. Government work). Accessed from NOMADS (https://nomads.ncep.noaa.gov/)."
)
UA = "vn-wildfire-pipeline/0.1 (+https://github.com/sycu8/wildfire-map)"


def cycle(now):
    ready = now - dt.timedelta(hours=5)
    return ready.strftime("%Y%m%d"), f"{(ready.hour // 6) * 6:02d}"


def fetch(date, hour, south, north, west, east):
    query = {
        "dir": f"/gfs.{date}/{hour}/atmos",
        "file": f"gfs.t{hour}z.pgrb2.0p25.f006",
        "var_TMP": "on",
        "var_RH": "on",
        "var_UGRD": "on",
        "var_VGRD": "on",
        "lev_2_m_above_ground": "on",
        "lev_10_m_above_ground": "on",
        "subregion": "",
        "toplat": north,
        "bottomlat": south,
        "leftlon": west,
        "rightlon": east,
    }
    url = "https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl?" + urllib.parse.urlencode(query)
    request = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()


def model_index(temp_c, rh, wind):
    clamp = lambda v: max(0.0, min(1.0, v))
    return round(100 * (0.5 * clamp((100 - rh) / 100) + 0.2 * clamp((temp_c - 10) / 30) + 0.3 * clamp(wind / 40)))


def main():
    out = sys.argv[1]
    points = [tuple(float(v) for v in arg.split(",")) for arg in sys.argv[2:]]
    now = dt.datetime.now(dt.timezone.utc)
    date, hour = cycle(now)
    south = math.floor(min(p[0] for p in points)) - 1
    north = math.ceil(max(p[0] for p in points)) + 1
    west = math.floor(min(p[1] for p in points)) - 1
    east = math.ceil(max(p[1] for p in points)) + 1
    data = fetch(date, hour, south, north, west, east)
    fields = {}
    with tempfile.NamedTemporaryFile(suffix=".grib2") as handle:
        handle.write(data)
        handle.flush()
        with open(handle.name, "rb") as grib:
            while True:
                gid = eccodes.codes_grib_new_from_file(grib)
                if gid is None:
                    break
                name = eccodes.codes_get(gid, "shortName")
                fields[name] = gid
        cells = []
        for lat, lon in points:
            glat, glon = round(lat * 4) / 4, round(lon * 4) / 4
            values = {name: eccodes.codes_grib_find_nearest(gid, glat, glon)[0]["value"] for name, gid in fields.items()}
            temp_c = values["2t"] - 273.15
            rh = values["2r"]
            u, v = values["10u"], values["10v"]
            wind = math.hypot(u, v) * 3.6
            toward = (math.degrees(math.atan2(u, v)) + 360) % 360
            cells.append({
                "id": f"c{glat:.2f}_{glon:.2f}",
                "lat": glat,
                "lon": glon,
                "temp_c": round(temp_c, 1),
                "rh_pct": round(rh),
                "wind_kmh": round(wind, 1),
                "wind_from_deg": round((toward + 180) % 360),
                "model_index": model_index(temp_c, rh, wind),
            })
        for gid in fields.values():
            eccodes.codes_release(gid)
    doc = {
        "source": "noaa_gfs",
        "attribution": ATTRIBUTION,
        "fetched_at": now.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "expires_at": (now + dt.timedelta(hours=6)).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "run": f"{date}T{hour}Z",
        "cells": cells,
    }
    with open(out, "w", encoding="utf-8") as handle:
        json.dump(doc, handle, indent=1)
    print(json.dumps(doc["cells"]))


if __name__ == "__main__":
    main()
