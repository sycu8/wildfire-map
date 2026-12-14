/** Screen-space location marker. Its size is independent of map zoom and pitch. */
export function createUserMarker(): HTMLDivElement {
  const element = document.createElement("div");
  element.dataset.testid = "user-location-marker";
  element.setAttribute("role", "img");
  Object.assign(element.style, {
    width: "var(--gps-size,24px)", height: "var(--gps-size,24px)", boxSizing: "border-box",
    borderRadius: "50%", background: "#2563eb", border: "var(--gps-border,3px) solid white",
    boxShadow: "0 0 0 2px rgba(15,23,42,.65), 0 2px 6px rgba(15,23,42,.45)",
    pointerEvents: "none", zIndex: "5",
  });
  return element;
}
