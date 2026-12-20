import { TAG_MANAGER_URL } from "../../shared/tag-manager.ts";

type Interaction =
  | { event: "map_view" }
  | { event: "hotspot_click"; click_source: "map" | "group" | "list" | "nearby" }
  | { event: "province_view"; province_code: string; view_source: "panel" | "page" }
  | { event: "alert_subscribe" };

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (command: "event", name: Interaction["event"], params: object) => void;
  }
}

// GTM consumes the arguments object used by gtag. The public SSR shell
// provides gtag, but the follow form and fallback shells do not.
function enqueue(..._args: Parameters<NonNullable<Window["gtag"]>>) {
  (window.dataLayer ??= []).push(arguments);
}

// The follow form has no tag in its HTML. Only a confirmed activation may
// start the container there. Queue the event even when the script is slow.
function loadForSubscription(queue: unknown[]) {
  if (document.querySelector(`script[src="${TAG_MANAGER_URL}"]`)) return;
  const script = document.createElement("script");
  script.src = TAG_MANAGER_URL;
  script.async = true;
  script.referrerPolicy = "no-referrer";
  script.onerror = () => script.remove();
  queue.push({ "gtm.start": Date.now(), event: "gtm.js" });
  document.head.append(script);
}

export function track(interaction: Interaction): void {
  try {
    if (location.origin !== "https://chayrung.vn" || navigator.doNotTrack === "1" ||
        ("globalPrivacyControl" in navigator && navigator.globalPrivacyControl) ||
        new URLSearchParams(location.search).get("demo") === "1") return;
    const path = location.pathname;
    if (interaction.event === "alert_subscribe") {
      if (path !== "/theo-doi") return;
      loadForSubscription(window.dataLayer ??= []);
    } else if (interaction.event === "province_view" && interaction.view_source === "page") {
      if (!path.startsWith("/tinh/")) return;
    } else if (path !== "/") return;
    const { event, ...params } = interaction;
    (window.gtag ?? enqueue)("event", event, params);
  } catch {
    // A blocked or broken tag must never interrupt a map action or a save.
  }
}
