import "./brand/fonts.css";
import { start } from "./app.ts";
import { installBeacon } from "./beacon.ts";
import { slugFromPath } from "./slug.ts";
import "./styles.css";

const root = document.querySelector("#app");
if (root instanceof HTMLElement) {
  // About and article HTML stays. A province page hydrates the server-rendered view.
  // A /tinh path on the map shell (no server page) still opens the province view.
  if (root.dataset.hydrate === "page") {
    const slug = slugFromPath(location.pathname);
    const path = location.pathname.replace(/\/+$/, "") || "/";
    if (slug && root.querySelector("[data-province-view]")) {
      void import("./province-page.ts").then((module) => module.hydrateProvince(root, slug));
    } else if (path === "/about") {
      start(root);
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
