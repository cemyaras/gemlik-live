import { dataset } from "./dataset";
import type { Point } from "./geography";
import "./style.css";
import { initialLanguage, rememberLanguage } from "./language";
import { createCity, WebGLUnavailable } from "./scene";
import { element, iconMarkup, translate } from "./ui-dom";
import { osmObjectUrl } from "./osm-link";
import type { createDataDialog } from "./data-dialog";
import type { Inspection } from "./scene";
import type { WeatherMode } from "./weather";
import { UI_FORMAT, UI_TEXT } from "./ui-text";
import type { TextKey } from "./ui-text";

const byId = (id: string) => element(`#${id}`, HTMLElement);
const canvas = element("#city", HTMLCanvasElement);
const iconFiles = import.meta.glob<string>(
  "/node_modules/lucide-static/icons/{orbit,sun,layers-3,play,pause,mouse-pointer-2,sliders-horizontal,navigation-2,plus,minus,scan,x,cloud,cloud-rain,snowflake,cloud-fog}.svg",
  { eager: true, query: "?raw", import: "default" },
);
function icon(name: string) {
  return iconMarkup(iconFiles[`/node_modules/lucide-static/icons/${name}.svg`] ?? "");
}
for (const placeholder of document.querySelectorAll("[data-icon]")) {
  const markup = icon(placeholder.getAttribute("data-icon") ?? "");
  if (markup) placeholder.outerHTML = markup;
}
window.addEventListener("load", () => {
  import("./secondary-icons").then(({ renderSecondaryIcons }) => renderSecondaryIcons()).catch(console.error);
}, { once: true });
let language = initialLanguage();
let status: TextKey = "loading";
let currentInspection: Inspection | null = null;
let renderCoverage: (() => void) | undefined;
let city: Awaited<ReturnType<typeof createCity>> | undefined;
const layerDefs = [
  ["buildings", "#c6a183", ["buildings"]],
  ["streetNetwork", "#abae9f", ["roads"]],
  ["greenSpaces", "#91ac72", ["parks", "vegetation"]],
  ["seaBoats", "#70a8a8", ["water", "boats"]],
  ["traffic", "#c79260", ["traffic"]],
  ["pedestrians", "#aa6968", ["pedestrians"]],
] as const;
const layerButtons = layerDefs.map(([title, color, keys]) => {
  const button = document.createElement("button");
  button.className = "layer";
  button.setAttribute("role", "switch");
  button.setAttribute("aria-checked", "true");
  button.innerHTML =
    `<span class="chip"></span><span data-text="${title}"></span><span class="switch"></span>`;
  button.style.setProperty("--c", color);
  button.onclick = () => {
    const value = button.getAttribute("aria-checked") !== "true";
    button.setAttribute("aria-checked", String(value));
    keys.forEach((k) => city?.setLayer(k, value));
  };
  byId("layers").append(button);
  return button;
});
const hour = element("#hour", HTMLInputElement);
let t = 14,
  timer: number | undefined,
  playing = false;
function updateHour(value: number) {
  t = value;
  hour.value = String(t);
  const minutes = Math.floor(t * 60) % 1440;
  byId("clock").textContent = [Math.floor(minutes / 60), minutes % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  city?.setHour(t);
}
function syncCycleTimer() {
  clearInterval(timer);
  timer = playing && !document.hidden
    ? window.setInterval(() => {
        if (!document.hidden) updateHour((t + 0.05) % 24);
      }, 150)
    : undefined;
}
document.addEventListener("visibilitychange", syncCycleTimer);
const cycle = byId("cycle");
const cycleLabel = element("#cycle span", HTMLElement);
function renderCycle() {
  const graphic = document.createElement("i");
  graphic.innerHTML = icon(playing ? "pause" : "play");
  const svg = element("svg", SVGElement, graphic);
  cycle.replaceChildren(svg, cycleLabel);
  cycleLabel.textContent = UI_TEXT[language][playing ? "pauseCycle" : "playCycle"];
  cycle.setAttribute("aria-pressed", String(playing));
}
function stopCycle() {
  playing = false;
  syncCycleTimer();
  renderCycle();
}
hour.oninput = () => {
  stopCycle();
  updateHour(+hour.value);
};
cycle.onclick = () => {
  if (playing) {
    stopCycle();
    return;
  }
  playing = true;
  renderCycle();
  syncCycleTimer();
};
let weather: WeatherMode = "clear";
const weatherModes = ["clear", "rain", "snow", "fog"] as const satisfies readonly WeatherMode[];
const weatherButtons = weatherModes.map((mode) =>
  element(`#weather [data-weather="${mode}"]`, HTMLButtonElement),
);
weatherButtons.forEach((button, index) => {
  button.onclick = () => {
    weather = weatherModes[index];
    for (const option of weatherButtons) {
      option.setAttribute("aria-pressed", String(option === button));
    }
    city?.setWeather(weather);
  };
});
byId("north").onclick = () => city?.orientNorth();
byId("plus").onclick = () => city?.zoom(1.25);
byId("minus").onclick = () => city?.zoom(0.8);
byId("reset").onclick = () => city?.reset();
let dialog: ReturnType<typeof createDataDialog> | undefined;
let loadingDialog: Promise<ReturnType<typeof createDataDialog>> | undefined;
for (const id of ["credits", "sources", "footSources"]) {
  const trigger = byId(id);
  trigger.onclick = async () => {
    try {
      loadingDialog ??= import("./data-dialog").then(({ createDataDialog }) => createDataDialog(language));
      dialog = await loadingDialog;
      dialog.open(trigger);
    } catch (error) {
      loadingDialog = undefined;
      byId("inspectionAnnouncement").textContent = UI_TEXT[language].sourcesError;
      console.error(error);
    }
  };
}
byId("explore").onclick = () => {
  dialog?.close();
  city?.reset();
};
byId("mobileControls").onclick = () => {
  const open = byId("sidebar").classList.toggle("open");
  byId("mobileControls").setAttribute("aria-expanded", String(open));
};
byId("city").addEventListener("pointerdown", () => {
  byId("sidebar").classList.remove("open");
  byId("mobileControls").setAttribute("aria-expanded", "false");
});
function inspect(item: Inspection | null, announce = true) {
  currentInspection = item;
  const text = UI_TEXT[language];
  const card = byId("inspection");
  const returnFocus = card.contains(document.activeElement);
  card.replaceChildren();
  card.hidden = !item;
  const announcement = byId("inspectionAnnouncement");
  if (!item) {
    if (returnFocus) canvas.focus({ preventScroll: true });
    if (announce) announcement.textContent = text.inspectionClosed;
    return;
  }
  const close = document.createElement("button");
  close.setAttribute("aria-label", text.closeFeature);
  close.innerHTML = icon("x");
  close.onclick = () => {
    city?.clearInspection();
    canvas.focus({ preventScroll: true });
  };
  const name = document.createElement("h3");
  name.textContent = item.name || text[item.title];
  card.append(close, name);
  const details = item.details.map((key) => text[key]);
  let osmUrl: string | undefined;
  if (item.building) {
    const { source, id, height, heightSource, buildingType } = item.building;
    osmUrl = osmObjectUrl(source, id);
    if (item.title !== "clockTower") {
      const provenance = heightSource === "mapped" ? text.mappedHeight
        : heightSource === "estimated from mapped floors" ? text.floorsHeight
        : heightSource === "estimated" ? text.estimatedHeight
        : text.unknownHeight;
      const metres = height.toLocaleString(language, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
        useGrouping: false,
      });
      details.unshift(`${text.mappedFootprint} · ${source} · ${id}`, `${metres} m · ${provenance}`);
      if (buildingType && buildingType !== "yes") details.splice(1, 0, `${text.mappedBuildingType} · ${buildingType}`);
    }
  }
  for (const line of details) {
    const p = document.createElement("p");
    p.textContent = line;
    card.append(p);
  }
  if (osmUrl) {
    const link = document.createElement("a");
    link.href = osmUrl;
    link.textContent = text.viewOnOsm;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    card.append(link);
  }
  if (returnFocus) close.focus({ preventScroll: true });
  if (announce) announcement.textContent = [name.textContent, ...details].join(". ");
}
const languageButtons = { tr: byId("languageTr"), en: byId("languageEn") };
function renderLanguage() {
  const text = UI_TEXT[language];
  document.documentElement.lang = language;
  translate(document.head, text);
  for (const root of document.querySelectorAll("body > header, body > main, body > footer")) translate(root, text);
  dialog?.setLanguage(language);
  for (const [key, button] of Object.entries(languageButtons)) {
    button.setAttribute("aria-pressed", String(key === language));
  }
  byId("buildStamp").textContent = `${text.build} ${__BUILD_TIME__}`;
  byId("status").textContent = text[status];
  renderCycle();
  renderCoverage?.();
  if (currentInspection) inspect(currentInspection, false);
}
for (const key of ["tr", "en"] as const) {
  languageButtons[key].onclick = () => {
    rememberLanguage(key);
    if (language === key) return;
    language = key;
    renderLanguage();
  };
}
renderLanguage();

async function overview() {
  const [v] = await dataset;
  const canvas = element("#locator", HTMLCanvasElement);
  const context = canvas.getContext("2d");
  if (!context) return;
  const ctx = context;
  const [x, z, X, Z] = v.bounds;
  const k = Math.min(canvas.width / (X - x), canvas.height / (Z - z));
  ctx.fillStyle = "#f0f0e6";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.scale(k, k);
  ctx.translate(-(x + X) / 2, -(z + Z) / 2);
  function path(points: Point[]) {
    points.forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b)));
  }
  for (const [items, color] of [
    [v.water, "#82abaa"],
    [v.buildings, "#a3a78f"],
  ] as const) {
    ctx.fillStyle = color;
    for (const item of items) {
      ctx.beginPath();
      item.rings.forEach((r) => {
        path(r);
        ctx.closePath();
      });
      ctx.fill("evenodd");
    }
  }
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#bdc0b2";
  for (const road of v.roads) {
    ctx.beginPath();
    path(road.path);
    ctx.stroke();
  }
  const [w, s, e, n] = v.bbox,
    midLat = (s + n) / 2,
    area = v.meta.areaM2 / 1e6;
  renderCoverage = () => {
    const text = UI_TEXT[language];
    const decimal = (digits: number) => new Intl.NumberFormat(language, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    const coordinates = decimal(4);
    byId("coverage").textContent = UI_FORMAT[language].coverage(decimal(2).format(area));
    element(".coords", HTMLElement).textContent =
      `${coordinates.format(midLat)}° ${text.northCoordinate}  /  ${coordinates.format((w + e) / 2)}° ${text.eastCoordinate}`;
  };
  renderCoverage();
}
overview().catch((e) => console.error("Coverage summary unavailable", e));
function showStatus(message: TextKey | undefined) {
  const panel = byId("status");
  panel.hidden = !message;
  if (message) {
    status = message;
    panel.textContent = UI_TEXT[language][status];
  }
}

createCity(canvas, inspect, (lost) => {
  if (lost) stopCycle();
  showStatus(lost ? "contextLost" : undefined);
})
  .then((result) => {
    city = result;
    window.addEventListener("pagehide", (event) => {
      if (!event.persisted) result.dispose();
    });
    updateHour(t);
    result.setWeather(weather);
    layerDefs.forEach(([, , keys], i) =>
      keys.forEach((key) =>
        result.setLayer(
          key,
          layerButtons[i].getAttribute("aria-checked") === "true",
        ),
      ),
    );
  })
  .catch((error) => {
    showStatus(error instanceof WebGLUnavailable ? "webglUnavailable" : "loadError");
    console.error(error);
  });
