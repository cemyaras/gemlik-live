import { iconMarkup } from "./ui-dom";

const files = import.meta.glob<string>(
  "/node_modules/lucide-static/icons/{database,map-pin,info,locate-fixed,rotate-3d}.svg",
  { eager: true, query: "?raw", import: "default" },
);

export function renderSecondaryIcons() {
  for (const placeholder of document.querySelectorAll("[data-icon]")) {
    const raw = files[`/node_modules/lucide-static/icons/${placeholder.getAttribute("data-icon")}.svg`];
    if (raw) placeholder.outerHTML = iconMarkup(raw);
  }
}
