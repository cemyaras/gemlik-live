import { dataset } from "./dataset";
import type { Point } from "./geography";
import "./style.css";
import { initialLanguage, rememberLanguage } from "./language";
import { createCity } from "./scene";
import type { Inspection } from "./scene";
import { UI_FORMAT, UI_TEXT } from "./ui-text";
import type { TextKey } from "./ui-text";

const byId = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const iconFiles = import.meta.glob<string>(
  "/node_modules/lucide-static/icons/{orbit,database,map-pin,sun,layers-3,play,pause,mouse-pointer-2,info,sliders-horizontal,navigation-2,plus,minus,scan,locate-fixed,rotate-3d,x}.svg",
  { eager: true, query: "?raw", import: "default" },
);
function icon(name: string) {
  const markup =
    iconFiles["/node_modules/lucide-static/icons/" + name + ".svg"] ?? "";
  return markup
    .replace("<svg", '<svg aria-hidden="true"')
    .replace('class="lucide', 'class="icon lucide');
}
document.querySelectorAll<HTMLElement>("[data-icon]").forEach((el) => {
  el.outerHTML = icon(el.dataset.icon!);
});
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
const layerButtons = layerDefs.map(([, color, keys]) => {
  const button = document.createElement("button");
  button.className = "layer";
  button.setAttribute("role", "switch");
  button.setAttribute("aria-checked", "true");
  button.innerHTML =
    '<span class="chip"></span><span></span><span class="switch"></span>';
  button.style.setProperty("--c", color);
  button.onclick = () => {
    const value = button.getAttribute("aria-checked") !== "true";
    button.setAttribute("aria-checked", String(value));
    keys.forEach((k) => city?.setLayer(k, value));
  };
  byId("layers").append(button);
  return button;
});
const hour = byId<HTMLInputElement>("hour");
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
function renderCycle() {
  cycle.innerHTML = icon(playing ? "pause" : "play") + "<span></span>";
  cycle.lastElementChild!.textContent = UI_TEXT[language][playing ? "pauseCycle" : "playCycle"];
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
byId("north").onclick = () => city?.orientNorth();
byId("plus").onclick = () => city?.zoom(1.25);
byId("minus").onclick = () => city?.zoom(0.8);
byId("reset").onclick = () => city?.reset();
const dialog = byId<HTMLDialogElement>("dataDialog");
for (const id of ["credits", "sources", "footSources"])
  byId(id).onclick = () => dialog.showModal();
dialog.querySelector<HTMLButtonElement>(".close")!.onclick = () =>
  dialog.close();
dialog.onclick = (e) => {
  if (e.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      dialog.close();
  }
};
byId("explore").onclick = () => {
  if (dialog.open) dialog.close();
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
function inspect(item: Inspection | null) {
  currentInspection = item;
  const text = UI_TEXT[language];
  const card = byId("inspection");
  card.replaceChildren();
  card.hidden = !item;
  if (!item) return;
  const close = document.createElement("button");
  close.setAttribute("aria-label", text.closeFeature);
  close.innerHTML = icon("x");
  close.onclick = () => inspect(null);
  const name = document.createElement("h3");
  name.textContent = item.name || text[item.title];
  card.append(close, name);
  const details = item.details.map((key) => text[key]);
  if (item.building) {
    const { source, id, height, heightSource } = item.building;
    const provenance = heightSource === "mapped" ? text.mappedHeight
      : heightSource === "estimated from mapped floors" ? text.floorsHeight
      : heightSource === "estimated" ? text.estimatedHeight
      : text.unknownHeight;
    const metres = height.toLocaleString(language, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
      useGrouping: false,
    });
    details.unshift(`${source} · ${id}`, `${metres} m · ${provenance}`);
  }
  for (const line of details) {
    const p = document.createElement("p");
    p.textContent = line;
    card.append(p);
  }
}
const languageButtons = { tr: byId("languageTr"), en: byId("languageEn") };
function renderLanguage() {
  const text = UI_TEXT[language];
  document.documentElement.lang = language;
  document.querySelectorAll<HTMLElement>("[data-text]").forEach((el) => {
    el.textContent = text[el.dataset.text as TextKey];
  });
  for (const [key, attribute] of [
    ["label", "aria-label"],
    ["title", "title"],
    ["description", "content"],
  ]) {
    document.querySelectorAll<HTMLElement>(`[data-${key}]`).forEach((el) => {
      el.setAttribute(attribute, text[el.dataset[key] as TextKey]);
    });
  }
  for (const [key, button] of Object.entries(languageButtons)) {
    button.setAttribute("aria-pressed", String(key === language));
  }
  layerDefs.forEach(([title], i) => {
    layerButtons[i].children[1].textContent = text[title];
  });
  byId("buildStamp").textContent = `${text.build} ${__BUILD_TIME__}`;
  byId("status").textContent = text[status];
  renderCycle();
  renderCoverage?.();
  if (currentInspection) inspect(currentInspection);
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
  const [v, dem] = await dataset;
  const canvas = byId<HTMLCanvasElement>("locator");
  const ctx = canvas.getContext("2d")!;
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
  const provenance = document.createElement("p");
  dialog.querySelector("article")!.append(provenance);
  const estimate = document.createElement("p");
  const heightSources = v.meta.heightSources;
  const estimatedHeights = (heightSources.estimated ?? 0) +
    (heightSources["estimated from mapped floors"] ?? 0);
  dialog.querySelectorAll("article")[2].append(estimate);
  const credit = document.createElement("p");
  credit.textContent = dem.credit;
  dialog.querySelectorAll("article")[1].append(credit);
  renderCoverage = () => {
    const format = UI_FORMAT[language];
    const text = UI_TEXT[language];
    const integer = new Intl.NumberFormat(language);
    const decimal = (digits: number) => new Intl.NumberFormat(language, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    const coordinates = decimal(4);
    byId("coverage").textContent = format.coverage(decimal(2).format(area));
    byId("summary").textContent = format.summary(
      integer.format(v.buildings.length), integer.format(v.roads.length),
      integer.format(dem.validSamples),
    );
    provenance.textContent = `${v.meta.attribution} ${format.overtureRelease(v.meta.overtureRelease)}`;
    estimate.textContent = format.estimatedCount(integer.format(estimatedHeights));
    document.querySelector<HTMLElement>(".coords")!.textContent =
      `${coordinates.format(midLat)}° ${text.northCoordinate}  /  ${coordinates.format((w + e) / 2)}° ${text.eastCoordinate}`;
  };
  renderCoverage();
}
overview().catch((e) => console.error("Coverage summary unavailable", e));
createCity(byId<HTMLCanvasElement>("city"), inspect)
  .then((result) => {
    city = result;
    updateHour(t);
    layerDefs.forEach(([, , keys], i) =>
      keys.forEach((key) =>
        city!.setLayer(
          key,
          layerButtons[i].getAttribute("aria-checked") === "true",
        ),
      ),
    );
    byId("status").hidden = true;
  })
  .catch((error) => {
    status = "loadError";
    byId("status").textContent = UI_TEXT[language][status];
    console.error(error);
  });
