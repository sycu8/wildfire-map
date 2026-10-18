export const BEACON_SRC = "https://static.cloudflareinsights.com/beacon.min.js";

/** Empty or whitespace means the beacon is omitted. No token is stored in the repo. */
export function beaconToken(value: string | undefined | null): string | null {
  const token = value?.trim() ?? "";
  return token ? token : null;
}

export function installBeacon(value: string | undefined | null): void {
  const token = beaconToken(value);
  if (!token || document.querySelector("script[data-cf-beacon]")) return;
  const script = document.createElement("script");
  script.defer = true;
  script.src = BEACON_SRC;
  script.dataset.cfBeacon = JSON.stringify({ token });
  document.head.append(script);
}
