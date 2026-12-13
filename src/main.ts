import { dataset } from "./dataset";
import type { Point } from "./geography";
import "./style.css";
import { UI_TEXT } from "./ui-text";
import { createCity } from "./scene";
import type { Inspection } from "./scene";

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
let city: Awaited<ReturnType<typeof createCity>> | undefined;
const layerDefs = [
  ["Buildings", "#c6a183", ["buildings"]],
  ["Street network", "#abae9f", ["roads"]],
  ["Green spaces", "#91ac72", ["parks", "vegetation"]],
  ["Sea & boats", "#70a8a8", ["water", "boats"]],
  ["Road traffic", "#c79260", ["traffic"]],
] as const;
const layerButtons = layerDefs.map(([title, color, keys]) => {
  const button = document.createElement("button");
  button.className = "layer";
  button.setAttribute("role", "switch");
  button.setAttribute("aria-checked", "true");
  button.innerHTML =
    '<span class="chip"></span><span></span><span class="switch"></span>';
  button.style.setProperty("--c", color);
  button.children[1].textContent = title;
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
  timer: number | undefined;
function updateHour(value: number) {
  t = value;
  hour.value = String(t);
  const minutes = Math.floor(t * 60) % 1440;
  byId("clock").textContent = [Math.floor(minutes / 60), minutes % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  city?.setHour(t);
}
function stopCycle() {
  clearInterval(timer);
  timer = undefined;
  byId("cycle").innerHTML = icon("play") + "<span>Play day cycle</span>";
  byId("cycle").setAttribute("aria-pressed", "false");
}
hour.oninput = () => {
  stopCycle();
  updateHour(+hour.value);
};
byId("cycle").onclick = () => {
  if (timer !== undefined) {
    stopCycle();
    return;
  }
  byId("cycle").innerHTML = icon("pause") + "<span>Pause day cycle</span>";
  byId("cycle").setAttribute("aria-pressed", "true");
  timer = window.setInterval(() => updateHour((t + 0.05) % 24), 150);
};
byId("north").onclick = () => city?.orientNorth();
byId("plus").onclick = () => city?.zoom(1.25);
byId("minus").onclick = () => city?.zoom(0.8);
byId("reset").onclick = () => city?.reset();
const dialog = byId<HTMLDialogElement>("dataDialog");
byId("iskeleProvenance").textContent = UI_TEXT.iskeleProvenance.en;
for (const id of ["credits", "sources", "footSources"])
  byId(id).onclick = () => dialog.showModal();
byId("buildStamp").textContent = `${UI_TEXT.build} ${__BUILD_TIME__}`;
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
  const card = byId("inspection");
  card.replaceChildren();
  card.hidden = !item;
  if (!item) return;
  const close = document.createElement("button");
  close.setAttribute("aria-label", "Close feature");
  close.innerHTML = icon("x");
  close.onclick = () => inspect(null);
  const name = document.createElement("h3");
  name.textContent = item.title;
  card.append(close, name);
  for (const line of item.details) {
    const p = document.createElement("p");
    p.textContent = line;
    card.append(p);
  }
}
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
  byId("coverage").textContent = area.toFixed(2) + " km² study area";
  byId("summary").textContent =
    v.buildings.length.toLocaleString() +
    " building footprints · " +
    v.roads.length.toLocaleString() +
    " road segments · " +
    dem.validSamples.toLocaleString() +
    " elevation samples";
  const provenance = document.createElement("p");
  provenance.textContent =
    v.meta.attribution + " Overture release " + v.meta.overtureRelease + ".";
  dialog.querySelector("article")!.append(provenance);
  const estimate = document.createElement("p");
  const heightSources = v.meta.heightSources;
  const estimatedHeights = (heightSources.estimated ?? 0) +
    (heightSources["estimated from mapped floors"] ?? 0);
  estimate.textContent =
    estimatedHeights.toLocaleString() +
    " displayed building heights are estimated in this extract.";
  dialog.querySelectorAll("article")[2].append(estimate);
  const credit = document.createElement("p");
  credit.textContent = dem.credit;
  dialog.querySelectorAll("article")[1].append(credit);
  document.querySelector<HTMLElement>(".coords")!.textContent =
    midLat.toFixed(4) + "° N  /  " + ((w + e) / 2).toFixed(4) + "° E";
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
    byId("status").textContent =
      "The 3D model could not load. Check WebGL support and reload.";
    console.error(error);
  });
