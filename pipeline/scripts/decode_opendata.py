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
import re
import sys
import time
import urllib.request
from http.client import IncompleteRead
from datetime import datetime, timedelta, timezone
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

    for model, source in (("ifs", "ecmwf_ifs"),):
        cells: dict[tuple[float, float], dict] = {}
        for step in [*range(0, 145, 3), *range(150, 193, 6)]:
            step_path = out / f"{source}-{date}-{step}.grib"
            if step_path.is_file() and step_path.stat().st_size > 0:
                log("ecmwf_grib_cached", step=step, path=str(step_path))
            elif not _download_step(model, date, step, step_path):
                continue
            _read_step(cells, cfgrib, step_path, date, step)
        payload = {
            "source": source,
            "cells": [
                {"lat": lat, "lon": lon, "samples": samples["samples"]}
                for (lat, lon), samples in sorted(cells.items())
            ],
        }
        (out / f"{source}-{date}.json").write_text(json.dumps(payload))
        log("ecmwf_decoded", source=source, cells=len(payload["cells"]), out=str(out / f"{source}-{date}.json"))


def _read_source(request, timeout: int, length: int | None = None) -> bytes:
    """Retry interrupted reads of one immutable step, never append a partial range."""
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                data = response.read() if length is None else response.read(length + 1)
                if length is not None and (response.status != 206 or len(data) != length):
                    raise OSError("Unexpected ECMWF range response")
                return data
        except (OSError, EOFError, IncompleteRead):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)
    raise RuntimeError("ECMWF download failed")


def _download_step(model: str, date: str, step: int, step_path: Path) -> bool:
    url = index_url(model, date, "00", step)
    try:
        index = _read_source(url, timeout=120).decode("utf-8")
    except Exception as error:  # noqa: BLE001
        log("ecmwf_index_failed", url=url, message=str(error))
        return False
    messages = []
    for line in index.splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        if row.get("levtype") == "sfc" and row.get("param") in PARAMS:
            messages.append(row)
    if not messages:
        return False
    grib = grib_url(model, date, "00", step)
    # Each GRIB message is self-contained. Append the byte ranges in order.
    blob = bytearray()
    try:
        for row in sorted(messages, key=lambda item: int(item["_offset"])):
            start = int(row["_offset"])
            length = int(row["_length"])
            request = urllib.request.Request(grib, headers={"Range": f"bytes={start}-{start + length - 1}"})
            blob.extend(_read_source(request, timeout=180, length=length))
    except Exception as error:  # noqa: BLE001
        log("ecmwf_grib_failed", url=grib, step=step, message=str(error))
        return False
    step_path.write_bytes(blob)
    return True


def _read_step(cells: dict, cfgrib, step_path: Path, date: str, step: int) -> None:
    try:
        datasets = cfgrib.open_datasets(step_path)
    except Exception as error:  # noqa: BLE001
        log("ecmwf_decode_failed", step=step, message=str(error))
        return
    for dataset in datasets:
        _collect(cells, dataset, date, step)


def utc_iso_ms(value: object) -> str | None:
    """Millisecond UTC (`2026-10-20T00:00:00.000Z`).

    cfgrib's valid_time is datetime64[ns]. str() of that is
    `2026-10-20T00:00:00.000000000`, with no zone.
    """
    raw = value.values if hasattr(value, "values") else value
    try:
        import numpy as np
    except ImportError:
        np = None  # type: ignore[assignment]
    if np is not None and isinstance(raw, np.ndarray):
        if raw.size == 0:
            return None
        raw = raw.reshape(-1)[0]
    if np is not None and isinstance(raw, np.datetime64):
        if np.isnat(raw):
            return None
        text = str(np.datetime_as_string(raw.astype("datetime64[ms]"), unit="ms"))
        return text if text.endswith("Z") else f"{text}Z"
    if isinstance(raw, datetime):
        stamp = raw if raw.tzinfo else raw.replace(tzinfo=timezone.utc)
        return stamp.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    text = str(raw).strip()
    match = re.fullmatch(
        r"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})?",
        text,
    )
    if not match:
        return None
    fraction = (match.group(2) or "").ljust(3, "0")[:3]
    return f"{match.group(1)}.{fraction}{match.group(3) or 'Z'}"


def run_valid_time(date: str, step: int) -> str:
    start = datetime.strptime(date, "%Y%m%d").replace(tzinfo=timezone.utc)
    return (start + timedelta(hours=step)).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _collect(cells: dict, dataset, date: str, step: int) -> None:
    # Best-effort. Variable names follow the GRIB shortName.
    south, west, north, east = BBOX
    if "latitude" not in dataset.coords or "longitude" not in dataset.coords:
        return
    lats = dataset["latitude"].values
    lons = dataset["longitude"].values
    valid = None
    coords = getattr(dataset, "coords", {})
    attrs = getattr(dataset, "attrs", {})
    if "valid_time" in coords:
        valid = coords["valid_time"]
    elif "valid_time" in attrs:
        valid = attrs.get("valid_time")
    valid_s = utc_iso_ms(valid) or run_valid_time(date, step)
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
                # The IFS output cadence changes after +144h. Declare it explicitly;
                # a missing intermediate step must never be treated as six-hour rain.
                sample["precip_interval_hours"] = 6 if step > 144 else 3
            slot["samples"].append(sample)
    _ = step


if __name__ == "__main__":
    sys.exit(main())
