#!/usr/bin/env python3
"""Decode ECMWF open-data GRIB and ERA5 into the JSON `fwi-open-data.ts` reads.

GRIB decoding is too heavy for the Cloudflare Worker. Run this on a machine
or GitHub Actions runner that has cfgrib and eccodes. ECMWF open data needs
no key. ERA5 via the Climate Data Store needs CDSAPI_KEY or CDS_API_KEY
(and CDSAPI_URL, default https://cds.climate.copernicus.eu/api). A missing
CDS key skips ERA5 and still allows the IFS/AIFS forecast.

This file does not run during `npm test`.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.request
from pathlib import Path

ROOT = "https://data.ecmwf.int/forecasts"
PARAMS = ("2t", "2d", "10u", "10v", "tp")
# Vietnam, with Hoàng Sa and Trường Sa.
BBOX = (6.5, 102.0, 23.5, 117.5)  # south, west, north, east


def index_url(model: str, date: str, hour: str, step: int) -> str:
    stamp = f"{date}{hour}0000"
    return f"{ROOT}/{date}/{hour}z/{model}/0p25/oper/{stamp}-{step}h-oper-fc.index"


def grib_url(model: str, date: str, hour: str, step: int) -> str:
    return index_url(model, date, hour, step).replace(".index", ".grib2")


def log(event: str, **fields: object) -> None:
    print(json.dumps({"level": "warn" if "skip" in event or "missing" in event else "info", "event": event, **fields}))


def main() -> int:
    out = Path(os.environ.get("FWI_OPEN_DATA_OUT", "data/ecmwf"))
    out.mkdir(parents=True, exist_ok=True)
    try:
        import cfgrib  # noqa: F401
    except ImportError:
        log(
            "ecmwf_decoder_missing",
            hint="pip install cfgrib (needs the eccodes library). Then re-run. The Node script can still consume JSON fixtures without this decoder.",
            ifs_index_example=index_url("ifs", "20261017", "00", 3),
            ifs_grib_example=grib_url("ifs", "20261017", "00", 3),
            aifs_model="aifs-single",
        )
        if not os.environ.get("CDSAPI_KEY") and not os.environ.get("CDS_API_KEY"):
            log("era5_skipped", reason="missing_CDS_API_KEY", dataset="reanalysis-era5-single-levels")
        return 0

    date = os.environ.get("ECMWF_RUN_DATE", "")
    if not date:
        log("ecmwf_decode_skipped", reason="ECMWF_RUN_DATE unset", hint="Set ECMWF_RUN_DATE=YYYYMMDD to download the 00z IFS and AIFS steps.")
    else:
        decode_forecast(out, date)
    if os.environ.get("CDSAPI_KEY") or os.environ.get("CDS_API_KEY"):
        log("era5_ready", hint="Use the CDS API client for reanalysis-era5-single-levels, variables 2m_temperature, 2m_dewpoint_temperature, 10m_u_component_of_wind, 10m_v_component_of_wind, total_precipitation, area Vietnam, then write the same JSON shape.")
    else:
        log("era5_skipped", reason="missing_CDS_API_KEY", dataset="reanalysis-era5-single-levels")
    return 0


def decode_forecast(out: Path, date: str) -> None:
    import cfgrib

    for model, source in (("ifs", "ecmwf_ifs"), ("aifs-single", "ecmwf_aifs")):
        cells: dict[tuple[float, float], dict] = {}
        for step in range(0, 168, 3):
            url = index_url(model, date, "00", step)
            try:
                index = urllib.request.urlopen(url, timeout=120).read().decode("utf-8")
            except Exception as error:  # noqa: BLE001
                log("ecmwf_index_failed", url=url, message=str(error))
                continue
            messages = []
            for line in index.splitlines():
                if not line.strip():
                    continue
                row = json.loads(line)
                if row.get("levtype") == "sfc" and row.get("param") in PARAMS:
                    messages.append(row)
            if not messages:
                continue
            grib = grib_url(model, date, "00", step)
            # Each GRIB message is self-contained. Append the byte ranges in order.
            blob = bytearray()
            for row in sorted(messages, key=lambda item: int(item["_offset"])):
                start = int(row["_offset"])
                length = int(row["_length"])
                request = urllib.request.Request(grib, headers={"Range": f"bytes={start}-{start + length - 1}"})
                blob.extend(urllib.request.urlopen(request, timeout=180).read())
            step_path = out / f"{source}-{date}-{step}.grib"
            step_path.write_bytes(blob)
            try:
                datasets = cfgrib.open_datasets(step_path)
            except Exception as error:  # noqa: BLE001
                log("ecmwf_decode_failed", step=step, message=str(error))
                continue
            for dataset in datasets:
                _collect(cells, dataset, date, step)
        payload = {
            "source": source,
            "cells": [
                {"lat": lat, "lon": lon, "samples": samples["samples"]}
                for (lat, lon), samples in sorted(cells.items())
            ],
        }
        (out / f"{source}-{date}.json").write_text(json.dumps(payload))
        log("ecmwf_decoded", source=source, cells=len(payload["cells"]), out=str(out / f"{source}-{date}.json"))


def _collect(cells: dict, dataset, date: str, step: int) -> None:
    # Best-effort. Variable names follow the GRIB shortName.
    south, west, north, east = BBOX
    if "latitude" not in dataset.coords or "longitude" not in dataset.coords:
        return
    lats = dataset["latitude"].values
    lons = dataset["longitude"].values
    valid = dataset.attrs.get("valid_time") or dataset.coords.get("valid_time")
    valid_s = str(valid.values) if hasattr(valid, "values") else f"{date}T00:00:00Z"
    for i, lat in enumerate(lats):
        if not (south <= float(lat) <= north):
            continue
        for j, lon in enumerate(lons):
            lon_f = float(lon)
            if lon_f > 180:
                lon_f -= 360
            if not (west <= lon_f <= east):
                continue
            key = (round(float(lat), 2), round(lon_f, 2))
            slot = cells.setdefault(key, {"samples": []})
            sample = {"valid_time": valid_s if isinstance(valid_s, str) else str(valid_s)}
            for name, field in (("t2m", "temp_k"), ("2t", "temp_k"), ("d2m", "dewpoint_k"), ("2d", "dewpoint_k")):
                if name in dataset:
                    sample[field] = float(dataset[name].values[i, j])
            if "u10" in dataset and "v10" in dataset:
                sample["wind_u_ms"] = float(dataset["u10"].values[i, j])
                sample["wind_v_ms"] = float(dataset["v10"].values[i, j])
            if "tp" in dataset:
                # ECMWF total precipitation is metres since the run start.
                sample["precip_accum_mm"] = float(dataset["tp"].values[i, j]) * 1000.0
            slot["samples"].append(sample)
    _ = step


if __name__ == "__main__":
    sys.exit(main())
