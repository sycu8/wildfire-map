import { PROVINCE_BOUNDARY_SOURCE } from "../admin/provinces.ts";
import {
  DEM_ATTRIBUTION,
  FIRMS_ATTRIBUTION,
  OPEN_METEO_ATTRIBUTION,
  SENTINEL_ATTRIBUTION,
  WORLDCOVER_ATTRIBUTION,
} from "../config.ts";
import { gibsAttribution } from "../filter/imagery.ts";
import { POWER_ATTRIBUTION } from "../filter/power.ts";
import { THACH_ATTRIBUTION } from "../filter/sonla.ts";
import { ECMWF_IFS_ATTRIBUTION, ERA5_ATTRIBUTION } from "../weather/opendata.ts";

export interface SourceCredit {
  id: string;
  /** Read by the map's source list. */
  name: string;
  title: string;
  licence: string;
  attribution: string;
}

/**
 * Strings returned by /api/meta. Wording matches docs/LICENSES.md.
 * Open-Meteo is omitted unless that adapter is on, so the page does not
 * show a credit for a source the Worker did not call.
 */
export function dataSources(openMeteoOn: boolean): SourceCredit[] {
  const sources: SourceCredit[] = [
    {
      id: "nasa-firms",
      name: "NASA FIRMS",
      title: "NASA FIRMS (MODIS, VIIRS S-NPP, NOAA-20, NOAA-21)",
      licence: "NASA Earthdata open data",
      attribution: FIRMS_ATTRIBUTION,
    },
    {
      id: "osm-provinces",
      name: "Vietnam provincial boundaries",
      title: "Vietnam provincial boundaries (34 units, Resolution 202/2025/QH15)",
      licence: PROVINCE_BOUNDARY_SOURCE.licence,
      attribution: `${PROVINCE_BOUNDARY_SOURCE.attribution}. ${PROVINCE_BOUNDARY_SOURCE.copyright_url} ${PROVINCE_BOUNDARY_SOURCE.licence_url} ${PROVINCE_BOUNDARY_SOURCE.public_provinces_url} ${PROVINCE_BOUNDARY_SOURCE.public_fires_url}`,
    },
    {
      id: "esa-worldcover",
      name: "ESA WorldCover",
      title: "ESA WorldCover 10 m 2021 v200",
      licence: "CC BY 4.0",
      attribution: WORLDCOVER_ATTRIBUTION,
    },
    {
      id: "sentinel-2",
      name: "Copernicus Sentinel-2",
      title: "Copernicus Sentinel-2 L2A",
      licence: "Copernicus Sentinel data legal notice",
      attribution: SENTINEL_ATTRIBUTION,
    },
    {
      id: "copernicus-dem",
      name: "Copernicus DEM GLO-30",
      title: "Copernicus WorldDEM-30",
      licence: "Copernicus WorldDEM-30 licence",
      attribution: DEM_ATTRIBUTION,
    },
    {
      id: "ecmwf-ifs",
      name: "ECMWF IFS",
      title: "ECMWF IFS open-data forecast",
      licence: "CC BY 4.0",
      attribution: ECMWF_IFS_ATTRIBUTION,
    },
    {
      id: "era5",
      name: "ERA5",
      title: "ERA5 single levels",
      licence: "CC BY 4.0",
      attribution: ERA5_ATTRIBUTION,
    },
    {
      id: "nasa-gibs",
      name: "NASA GIBS",
      title: "NASA GIBS VIIRS true color",
      licence: "NASA public domain",
      attribution: gibsAttribution(),
    },
    {
      id: "nasa-power",
      name: "NASA POWER",
      title: "NASA POWER daily weather",
      licence: "NASA public domain",
      attribution: POWER_ATTRIBUTION,
    },
    {
      id: "thach-2017",
      name: "Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh 2017",
      title: "Forest-type susceptibility and historical fire record for Sơn La",
      licence: "Cited facts only. Figures and maps are not copied.",
      attribution: THACH_ATTRIBUTION,
    },
    {
      id: "fwi",
      name: "Canadian Fire Weather Index",
      title: "Canadian Fire Weather Index",
      licence: "Published Forestry Canada technical reports",
      attribution:
        "Van Wagner & Pickett 1985 (Forestry Technical Report 33), Van Wagner 1987 (Report 35), day-length tables Lawson & Armitage 2008.",
    },
  ];
  if (openMeteoOn) {
    sources.push({
      id: "open-meteo",
      name: "Open-Meteo",
      title: "Open-Meteo forecast and ERA5 archive",
      licence: "CC BY 4.0, non-commercial API terms",
      attribution: OPEN_METEO_ATTRIBUTION,
    });
  }
  return sources;
}
