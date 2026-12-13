import "./brand/fonts.css";
import {metric} from "./usage.ts";
import { start } from "./app.ts";
import { installBeacon } from "./beacon.ts";
import { slugFromPath } from "./slug.ts";
import "./styles.css";
import "./compact-map.css";

const FIRE_PATH = /^\/fire\/([A-Za-z0-9_-]{1,96})\/?$/;

const root = document.querySelector("#app");
if (root instanceof HTMLElement) {
  const view=({"/":"map","/vu-viec":"cases","/ghi-nhan":"report","/theo-doi":"follow"} as Record<string,string>)[location.pathname];
  if(view||location.pathname.startsWith("/vu-viec/"))metric(view||"case");
  const fireId = FIRE_PATH.exec(location.pathname)?.[1];
  // The Worker owns /about and article HTML. A province page hydrates the server-rendered view.
  // A /tinh path on the map shell (no server page) still opens the province view.
  if (location.pathname==="/theo-doi") {
    void import("./notifications/panel.ts").then(module=>module.startNotifications(root));
  } else if (/^\/ghi-nhan(?:\/[a-f0-9-]{36})?$/.test(location.pathname)) {
    void import("./reports/form.ts").then(module=>module.startReport(root,location.pathname.split("/")[2]));
  } else if (location.pathname==="/kiem-lam"||location.pathname==="/kiem-lam/duyet") {
    void import("./ops/page.ts").then(module=>module.startOps(root));
  } else if (/^\/vu-viec(?:\/[A-Za-z0-9_-]{1,96})?\/?$/.test(location.pathname)) {
    void import("./incidents/page.ts").then(module => module.startIncidents(root, location.pathname.split("/")[2]));
  } else if (fireId) {
    void import("./deepdive/page.ts").then((module) => module.startFire(root, fireId));
  } else if (root.dataset.hydrate === "page") {
    const slug = slugFromPath(location.pathname);
    if (slug && root.querySelector("[data-province-view]")) {
      void import("./province-page.ts").then((module) => module.hydrateProvince(root, slug));
    } else root.dataset.hydrated = "true";
  } else {
    const slug = slugFromPath(location.pathname);
    if (slug) {
      void import("./province-page.ts").then((module) => module.startProvince(root, slug));
    } else start(root);
  }
}

installBeacon(import.meta.env.VITE_CF_WEB_ANALYTICS_TOKEN);

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {
    /* offline checklist still works after a later successful install */
  });
}
