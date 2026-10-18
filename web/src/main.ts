import "./brand/fonts.css";
import { start } from "./app.ts";
import "./styles.css";

const root = document.querySelector("#app");
if (root instanceof HTMLElement) {
  // Province, about, and article HTML stays. The map route mounts the SPA.
  if (root.dataset.hydrate === "page") root.dataset.hydrated = "true";
  else start(root);
}
