import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { architecture } from "./buildings";
import { landscape, vegetation } from "./landscape";
import { buildRoadProfiles, waterwayMesh } from "./bridges";
import { CLOCK_TOWER, clockTower, isHandModelledLandmark, isMosque, isSchool, mosqueDetails } from "./landmarks";
import { landmarkBuilding } from "./landmark-buildings";
import { squareFurniture } from "./square-furniture";
import { marketDetails } from "./market";
import { waterfrontDetails } from "./waterfront";
import { quayLights } from "./quay-lights";
import { boats, streets, traffic } from "./mobility";
import { pedestrians } from "./pedestrians";
import { bounds, gridConvergence } from "./geography";
import type { Building } from "./geography";
import { dataset } from "./dataset";
import type { TextKey } from "./ui-text";
import { createWeather, type WeatherMode } from "./weather";

declare global {
  interface Window {
    __gemlikRenderInfo?: () => {
      render: T.WebGLInfo["render"];
      memory: T.WebGLInfo["memory"];
      programs: number | null;
    };
    __gemlikFocus?: (x: number, z: number, zoom: number) => void;
  }
}

export type Inspection = {
  name: string | undefined;
  title: TextKey;
  details: TextKey[];
  building?: Building;
};
export type City = {
  setHour: (hour: number) => void;
  setWeather: (mode: WeatherMode) => void;
  setLayer: (key: string, shown: boolean) => void;
  zoom: (factor: number) => void;
  reset: () => void;
  orientNorth: () => void;
  clearInspection: () => void;
  dispose: () => void;
};

export class WebGLUnavailable extends Error {}

export async function createCity(
  canvas: HTMLCanvasElement,
  onInspect: (item: Inspection | null) => void,
  onContextStatus: (lost: boolean) => void,
): Promise<City> {
  const coarsePointer = matchMedia("(pointer: coarse)").matches;
  const quality = coarsePointer
    ? { maxPixelRatio: 1.5, antialias: false, shadowSize: 2048, shadowType: T.PCFShadowMap }
    : { maxPixelRatio: 1.75, antialias: true, shadowSize: 4096, shadowType: T.PCFSoftShadowMap };
  const context = canvas.getContext("webgl2", {
    antialias: quality.antialias,
    alpha: false,
    powerPreference: "high-performance",
  });
  if (!context) throw new WebGLUnavailable("WebGL 2 context unavailable");
  const [v, t] = await dataset;
  const renderer = new T.WebGLRenderer({
    context,
    canvas,
    antialias: quality.antialias,
    alpha: false,
    powerPreference: "high-performance",
  });
  // Opt-in measurement hook (build-time flag, absent from normal builds): read-only plain copy of renderer.info.
  if (import.meta.env.VITE_EXPOSE_RENDERER_INFO === "1")
    window.__gemlikRenderInfo = () => ({
      render: { ...renderer.info.render },
      memory: { ...renderer.info.memory },
      programs: renderer.info.programs?.length ?? null,
    });
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality.maxPixelRatio));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = quality.shadowType;
  renderer.shadowMap.autoUpdate = false;
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.07;
  const scene = new T.Scene();
  // Sky: a tiny vertical gradient canvas, redrawn in setHour (not per frame) and shown as the scene background.
  const skyCanvas = document.createElement("canvas");
  skyCanvas.width = 4;
  skyCanvas.height = 256;
  const skyContext = skyCanvas.getContext("2d");
  if (!skyContext) throw new Error("Sky canvas unavailable");
  const skyCtx = skyContext;
  const skyTexture = new T.CanvasTexture(skyCanvas);
  skyTexture.colorSpace = T.SRGBColorSpace;
  skyTexture.generateMipmaps = false;
  skyTexture.minFilter = skyTexture.magFilter = T.LinearFilter;
  scene.background = skyTexture;
  const camera = new T.OrthographicCamera(-700, 700, 600, -600, 1, 6500);
  const weather = createWeather(scene, camera, coarsePointer);
  const controls = new OrbitControls(camera, canvas);
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  controls.enableDamping = !motion.matches;
  controls.dampingFactor = 0.12;
  controls.screenSpacePanning = false;
  controls.minZoom = 0.48;
  controls.maxZoom = 15;
  controls.maxPolarAngle = Math.PI * 0.467;
  controls.minPolarAngle = 0.075;
  controls.keyPanSpeed = 28;
  canvas.tabIndex = 0;
  controls.listenToKeyEvents(canvas);
  const ambient = new T.HemisphereLight("#fff3db", "#879a83", 1.52),
    sun = new T.DirectionalLight("#fff1ce", 2.45);
  scene.add(ambient, sun, sun.target);
  sun.castShadow = true;
  const land = landscape(v, t),
    build = architecture(v.buildings, land.height, { roads: v.roads, water: v.water, bounds: v.bounds }),
    waterPolygons = [...v.water, ...v.areas.filter((a) => a.kind === "water")],
    roadProfiles = buildRoadProfiles(v.roads, v.waterways ?? [], land.height, waterPolygons),
    roads = streets(v.roads, land.height, v.water, v.bounds, v.buildings, roadProfiles),
    roadSurface = roads.getObjectByName("Street surface"),
    trees = vegetation(v, land.height, roadSurface instanceof T.Mesh ? roadSurface.geometry : undefined),
    quay = quayLights();
  // Landmark detail rides on the Buildings layer; added after the existing building draws.
  const tower = clockTower(land.height);
  build.group.add(
    mosqueDetails(v.buildings, land.height),
    tower,
    squareFurniture(land.height, v.roads),
    marketDetails(v.buildings, v.roads, land.height),
    waterfrontDetails(v.buildings, v.roads, v.areas, v.water, v.bounds, land.height, quay.addLamp),
  );
  const quayGlow = quay.build();
  build.group.add(quayGlow.mesh);
  land.water.add(waterwayMesh(v.waterways ?? [], waterPolygons, t, land.height));
  const cars = traffic(v.roads, land.height, roadProfiles),
    fleet = boats(v),
    walkers = pedestrians(v, land.height, roadProfiles);
  scene.add(
    land.ground,
    land.parks,
    land.water,
    build.group,
    trees,
    roads,
    cars.group,
    fleet.group,
    walkers.group,
  );
  const [x0, z0, x1, z1] = v.bounds,
    extent = Math.max(x1 - x0, z1 - z0),
    cx = (x0 + x1) / 2,
    cz = (z0 + z1) / 2,
    midHeight = land.height(cx, cz);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = extent * 5;
  sun.shadow.camera.left = sun.shadow.camera.bottom = -extent * 0.78;
  sun.shadow.camera.right = sun.shadow.camera.top = extent * 0.78;
  sun.shadow.mapSize.setScalar(
    Math.min(
      renderer.capabilities.maxTextureSize,
      quality.shadowSize,
    ),
  );
  sun.shadow.bias = -0.00017;
  sun.shadow.normalBias = 0.3;
  const bed = new T.Mesh(
    new T.PlaneGeometry(extent * 12, extent * 12),
    new T.ShadowMaterial({ color: "#446354", opacity: 0.18 }),
  );
  bed.rotation.x = -Math.PI / 2;
  bed.position.y = land.bottom - 0.5;
  bed.receiveShadow = true;
  scene.add(bed);
  // A feathered contact shadow grounds the cut section at this viewing scale.
  const shadow = document.createElement("canvas");
  shadow.width = shadow.height = 256;
  const sc = shadow.getContext("2d");
  if (sc) {
    if (typeof sc.filter === "string") sc.filter = "blur(6px)";
    if (sc.filter === "blur(6px)") {
      sc.fillStyle = "rgba(42,62,46,.22)";
      sc.fillRect(13, 13, 230, 230);
    } else {
      // Cast a soft shadow into the texture from a rectangle outside it.
      sc.shadowColor = "rgba(42,62,46,.22)";
      sc.shadowBlur = 12;
      sc.shadowOffsetX = 256;
      sc.fillRect(13 - 256, 13, 230, 230);
    }
  }
  const contact = new T.Mesh(
    new T.PlaneGeometry((x1 - x0) * 1.11, (z1 - z0) * 1.11),
    new T.MeshBasicMaterial({
      map: new T.CanvasTexture(shadow),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.set(cx, bed.position.y + 0.08, cz);
  scene.add(contact);
  const defaultTarget = new T.Vector3(cx, midHeight, cz),
    direction = new T.Vector3(-0.61, 1.06, 1.14).normalize();
  let fitWidth = 0,
    fitHeight = 0;
  const home = () => {
    controls.target.copy(defaultTarget);
    camera.position.copy(defaultTarget).addScaledVector(direction, extent * 2);
    camera.zoom =
      canvas.clientWidth < 640 && canvas.clientHeight > canvas.clientWidth
        ? 1.55
        : 1;
    camera.updateProjectionMatrix();
    controls.update();
    invalidate();
  };
  // Measurement-build only (same flag as __gemlikRenderInfo): close-up camera for scripts/browser-check.mjs.
  if (import.meta.env.VITE_EXPOSE_RENDERER_INFO === "1")
    window.__gemlikFocus = (x: number, z: number, zoom: number) => {
      controls.target.set(x, land.height(x, z), z);
      camera.position.copy(controls.target).addScaledVector(direction, extent * 2);
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
      controls.update();
      invalidate();
    };
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    weather.resize(w, h);
    const aspect = w / h;
    // Project the four actual map corners in the home orientation to fit either screen axis.
    const right = new T.Vector3(direction.z, 0, -direction.x).normalize(),
      up = direction.clone().cross(right);
    let maxX = 0,
      maxY = 0;
    for (const x of [x0, x1])
      for (const z of [z0, z1]) {
        const q = new T.Vector3(x - cx, 0, z - cz);
        maxX = Math.max(maxX, Math.abs(q.dot(right)));
        maxY = Math.max(maxY, Math.abs(q.dot(up)));
      }
    fitHeight = Math.max((maxY + 48) * 2.15, (maxX * 2.15) / aspect);
    fitWidth = fitHeight * aspect;
    camera.left = -fitWidth / 2;
    camera.right = fitWidth / 2;
    camera.top = fitHeight / 2;
    camera.bottom = -fitHeight / 2;
    camera.updateProjectionMatrix();
    invalidate();
  }
  const observer = new ResizeObserver(resize);
  const layers: Record<string, T.Object3D> = {
    buildings: build.group,
    roads,
    vegetation: trees,
    traffic: cars.group,
    pedestrians: walkers.group,
    water: land.water,
    boats: fleet.group,
    parks: land.parks,
  };
  const date = new Date(),
    day =
      (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) -
        Date.UTC(date.getFullYear(), 0, 0)) /
      86400000;
  const lat = T.MathUtils.degToRad(v.origin[1]),
    decl = 0.4091 * Math.sin((2 * Math.PI * (day - 81)) / 365.25);
  const B = (2 * Math.PI * (day - 81)) / 364,
    eq = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  // True north is `convergence` west of grid north (-Z); see ARCHITECTURE §3.
  const convergence = gridConvergence(v.origin[0], v.origin[1]),
    sinGamma = Math.sin(convergence),
    cosGamma = Math.cos(convergence);
  // Time-of-day palette (photo study: hazy day, golden-orange dusk, violet/navy cloud tones). Scratch colours are reused.
  const sunLow = new T.Color("#ffa65a"),
    sunGold = new T.Color("#ffc47c"),
    noon = new T.Color("#fff1d6"),
    moon = new T.Color("#9db4e0"),
    zenith = [
      new T.Color("#0c1626"), // night
      new T.Color("#3d4a7a"), // golden hour: navy-violet
      new T.Color("#a9c5dc"), // day
    ],
    haze = [
      new T.Color("#27364f"),
      new T.Color("#f2a566"),
      new T.Color("#e2e9e1"),
    ],
    band = [
      new T.Color("#1a2540"),
      new T.Color("#9a6a8e"),
      new T.Color("#cbdbe0"),
    ],
    skyAmbient = [
      new T.Color("#8da4d4"),
      new T.Color("#f0c0a6"),
      new T.Color("#fff3db"),
    ],
    groundAmbient = [
      new T.Color("#2b3442"),
      new T.Color("#8a7a78"),
      new T.Color("#879a83"),
    ],
    top = new T.Color(),
    mid = new T.Color(),
    low = new T.Color(),
    scratch = new T.Color();
  // Blend the night -> golden hour -> day triple: `gold` weights the middle entry, `day` the last.
  const blend = (out: T.Color, set: T.Color[], gold: number, day: number) =>
    out
      .copy(set[0])
      .lerp(set[1], gold)
      .lerp(set[2], day);
  let lastShadowAngle = NaN, currentHour = 14;
  function setHour(hour: number) {
    currentHour = hour;
    const angle =
      ((hour - 12 + (v.origin[0] - 45) / 15 + eq / 60) * Math.PI) / 12;
    const trueEast = -Math.cos(decl) * Math.sin(angle),
      trueNorth =
        Math.cos(lat) * Math.sin(decl) -
        Math.sin(lat) * Math.cos(decl) * Math.cos(angle);
    // Rotate true east/north into the UTM grid axes (X east, -Z north).
    const east = trueEast * cosGamma - trueNorth * sinGamma,
      north = trueEast * sinGamma + trueNorth * cosGamma;
    const vertical =
      Math.sin(lat) * Math.sin(decl) +
      Math.cos(lat) * Math.cos(decl) * Math.cos(angle);
    const daytime = T.MathUtils.smoothstep(vertical, -0.13, 0.2),
      warm = T.MathUtils.smoothstep(vertical, 0.015, 0.59);
    sun.position.set(
      cx + east * extent * 1.8,
      Math.max(0.02, vertical) * extent * 1.8,
      cz - north * extent * 1.8,
    );
    sun.target.position.set(cx, midHeight, cz);
    sun.intensity =
      (1.75 + warm * 0.95) * T.MathUtils.smoothstep(vertical, -0.02, 0.13);
    bed.visible = vertical > 0.005;
    bed.material.opacity = 0.18 * T.MathUtils.smoothstep(vertical, 0.005, 0.16);
    // Elevation-driven curve: `gold` peaks with the sun just above the horizon, `bright` is full day.
    const gold = T.MathUtils.smoothstep(vertical, -0.14, 0.02) *
        (1 - T.MathUtils.smoothstep(vertical, 0.08, 0.42)),
      bright = T.MathUtils.smoothstep(vertical, 0.03, 0.34),
      goldLight = T.MathUtils.smoothstep(vertical, -0.02, 0.1);
    sun.color
      .copy(sunLow)
      .lerp(sunGold, T.MathUtils.smoothstep(warm, 0, 0.3))
      .lerp(noon, T.MathUtils.smoothstep(warm, 0.3, 1));
    ambient.intensity = 0.45 + 1.2 * daytime + 0.25 * gold;
    blend(ambient.color, skyAmbient, gold * 0.8, bright);
    blend(ambient.groundColor, groundAmbient, gold * 0.8, bright);
    blend(top, zenith, gold, bright);
    blend(mid, band, gold, bright);
    blend(low, haze, gold, bright);
    const weatherSun = weather.applyLighting(daytime, top, mid, low, sun, ambient);
    bed.material.opacity *= weatherSun;
    const g = skyCtx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, top.getStyle());
    g.addColorStop(0.5, mid.getStyle());
    g.addColorStop(0.85, low.getStyle());
    g.addColorStop(1, scratch.copy(low).lerp(noon, 0.18 * bright).getStyle());
    skyCtx.fillStyle = g;
    skyCtx.fillRect(0, 0, 4, 256);
    skyTexture.needsUpdate = true;
    land.uniforms.uSky.value.copy(low);
    land.uniforms.uSkyMix.value = 0.05 + 0.2 * gold;
    land.uniforms.uGlint.value
      .copy(moon)
      .lerp(sun.color, goldLight)
      .multiplyScalar((0.55 + 0.45 * goldLight + 0.5 * gold) * weatherSun);
    land.uniforms.daylight.value = daytime;
    cars.setDaylight(daytime);
    cars.setHour(hour);
    walkers.setHour(hour);
    build.walls.emissiveIntensity = 1.25 * (1 - daytime);
    quayGlow.setStrength(1 - T.MathUtils.smoothstep(vertical, -0.13, 0.065));
    if (
      !Number.isFinite(lastShadowAngle) ||
      Math.abs(lastShadowAngle - angle) > 0.035
    ) {
      renderer.shadowMap.needsUpdate = true;
      lastShadowAngle = angle;
    }
    invalidate();
  }
  let downX = 0,
    downY = 0,
    dragged = false;
  const down = (e: PointerEvent) => {
    downX = e.clientX;
    downY = e.clientY;
    dragged = !e.isPrimary;
    canvas.focus({ preventScroll: true });
  };
  const move = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) dragged = true;
  };
  const ray = new T.Raycaster();
  const pickables = build.group.children.filter((mesh) => Array.isArray(mesh.userData.owners));
  let selection: Building | undefined;
  let keyboardOrder: (typeof inspectionTargets) | undefined;
  const towerOwners: Building[] | undefined = tower.userData.owners;
  const inspectionTargets = v.buildings.map((item) => {
    const [left, top, right, bottom] = bounds(item.rings[0]);
    return { item, x: (left + right) / 2, z: (top + bottom) / 2 };
  });
  if (towerOwners?.[0]) inspectionTargets.push({ item: towerOwners[0], x: CLOCK_TOWER.x, z: CLOCK_TOWER.z });
  function clearInspection() {
    if (selection) onInspect(null);
    selection = undefined;
    keyboardOrder = undefined;
  }
  function showInspection(item: Building) {
    selection = item;
    if (item.id === CLOCK_TOWER.id) {
      onInspect({
        name: item.name,
        title: "clockTower",
        details: ["clockSource", "clockHeight", "clockDetail", "handModelled"],
        building: item,
      });
      return;
    }
    const mosque = isMosque(item),
      school = isSchool(item),
      landmark = landmarkBuilding(item),
      zone = build.zones.get(item.id),
      id = item.id.split("/")[0];
    const details: TextKey[] = ["proceduralRoof"];
    if (zone && !landmark) details.push(zone);
    if (mosque) details.push("mosqueDetail");
    if (school) details.push("schoolDetail");
    else if (landmark) details.push("artDirection");
    if (isHandModelledLandmark(item)) details.push("handModelled");
    if (landmark?.glass) details.push("shoppingCentre");
    if (id === "w1378080523") details.push("domedMosque");
    if (landmark?.detail === "hall") details.push("marketHall");
    if (landmark?.detail === "mural") details.push("muralWall");
    if (landmark?.detail === "front") details.push("waterfrontRow");
    if (id === "84eeb7c3-4583-4bad-81ec-08a67e827835") details.push("waterfrontCafe");
    onInspect({
      name: item.name,
      title: mosque ? "mosque" : school ? "school" : "building",
      details,
      building: item,
    });
  }
  const up = (e: PointerEvent) => {
    if (contextLost || dragged || e.button !== 0 || !e.isPrimary || !build.group.visible) return;
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(
      new T.Vector2(
        ((e.clientX - r.left) / r.width) * 2 - 1,
        1 - ((e.clientY - r.top) / r.height) * 2,
      ),
      camera,
    );
    const hit = ray.intersectObjects(pickables, false)[0];
    const owners: Building[] | undefined = hit?.object.userData.owners;
    const item = hit?.faceIndex != null ? owners?.[hit.faceIndex] : undefined;
    keyboardOrder = undefined;
    if (item) showInspection(item);
    else clearInspection();
  };
  function inspectByKey(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || contextLost || !build.group.visible) return;
    const inspecting = selection !== undefined;
    const navigate = inspecting && (event.key === "ArrowLeft" || event.key === "ArrowRight");
    if (!navigate && event.key !== "Enter" && !(event.key === "Escape" && inspecting)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.key === "Escape") {
      clearInspection();
      return;
    }
    keyboardOrder ??= inspectionTargets.map((target) => ({
      ...target,
      distance: (target.x - controls.target.x) ** 2 + (target.z - controls.target.z) ** 2,
    })).sort((a, b) => a.distance - b.distance);
    const cursor = keyboardOrder.findIndex(({ item }) => item === selection);
    const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    const next = keyboardOrder[cursor < 0 ? 0 : (cursor + step + keyboardOrder.length) % keyboardOrder.length];
    if (!next) return;
    const target = new T.Vector3(next.x, land.height(next.x, next.z) + next.item.height * 0.45, next.z);
    camera.position.add(target.clone().sub(controls.target));
    controls.target.copy(target);
    controls.update();
    showInspection(next.item);
    invalidate();
  }
  canvas.addEventListener("keydown", inspectByKey, true);
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  let elapsed = 0,
    prev: number | undefined,
    frame: number | undefined;
  let contextLost = false;
  function invalidate() {
    if (frame === undefined && !document.hidden && !contextLost) frame = requestAnimationFrame(tick);
  }
  function pause() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    prev = undefined;
  }
  function onVisibilityChange() {
    if (document.hidden) pause();
    else invalidate();
  }
  function onContextLost(event: Event) {
    event.preventDefault();
    contextLost = true;
    controls.enabled = false;
    pause();
    clearInspection();
    onContextStatus(true);
  }
  function onContextRestored() {
    contextLost = false;
    controls.enabled = true;
    renderer.shadowMap.needsUpdate = true;
    onContextStatus(false);
    invalidate();
  }
  function onMotionChange() {
    controls.enableDamping = !motion.matches;
    invalidate();
  }
  const tick = (now: number) => {
    frame = undefined;
    if (document.hidden || contextLost) {
      pause();
      return;
    }
    const reducedMotion = motion.matches;
    const dt = reducedMotion || prev === undefined ? 0 : Math.min(0.15, Math.max(0, (now - prev) / 1000));
    elapsed += dt;
    controls.update();
    // Bound panning by translating the camera with the orbit target.
    const xx = T.MathUtils.clamp(controls.target.x, x0, x1),
      zz = T.MathUtils.clamp(controls.target.z, z0, z1);
    camera.position.x += xx - controls.target.x;
    camera.position.z += zz - controls.target.z;
    controls.target.x = xx;
    controls.target.z = zz;
    build.roofDetails.visible = camera.zoom > 1.25;
    if (cars.group.visible) cars.update(dt);
    if (fleet.group.visible) fleet.update(elapsed);
    if (walkers.group.visible) walkers.update(dt);
    land.uniforms.uTime.value = elapsed;
    const weatherMoving = weather.update(dt, controls.target);
    renderer.render(scene, camera);
    if (!reducedMotion && (land.water.visible || fleet.group.visible || cars.group.visible || walkers.group.visible || weatherMoving)) invalidate();
    prev = frame === undefined ? undefined : now;
  };
  controls.addEventListener("change", invalidate);
  document.addEventListener("visibilitychange", onVisibilityChange);
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);
  motion.addEventListener("change", onMotionChange);
  home();
  observer.observe(canvas);
  resize();
  setHour(currentHour);
  onContextStatus(contextLost);
  return {
    setHour,
    setWeather: (mode) => {
      if (weather.setMode(mode)) setHour(currentHour);
    },
    setLayer: (key, shown) => {
      if (layers[key]) layers[key].visible = shown;
      if (key === "buildings" && !shown) clearInspection();
      renderer.shadowMap.needsUpdate = true;
      invalidate();
    },
    zoom: (factor) => {
      camera.zoom = T.MathUtils.clamp(
        camera.zoom * factor,
        controls.minZoom,
        controls.maxZoom,
      );
      camera.updateProjectionMatrix();
      invalidate();
    },
    reset: home,
    orientNorth: () => {
      const d = camera.position.clone().sub(controls.target);
      // Camera south of the target along the true meridian: true north is up.
      const run = Math.hypot(d.x, d.z);
      camera.position.set(
        controls.target.x + run * sinGamma,
        camera.position.y,
        controls.target.z + run * cosGamma,
      );
      controls.update();
      invalidate();
    },
    clearInspection,
    dispose: () => {
      pause();
      observer.disconnect();
      controls.removeEventListener("change", invalidate);
      controls.dispose();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("keydown", inspectByKey, true);
      motion.removeEventListener("change", onMotionChange);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      const materials = new Set<T.Material>(),
        textures = new Set<T.Texture>();
      scene.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.geometry.dispose();
          for (const m of Array.isArray(o.material) ? o.material : [o.material])
            materials.add(m);
          if (o instanceof T.InstancedMesh) o.dispose();
        }
      });
      for (const m of materials) {
        for (const value of Object.values(m))
          if (value instanceof T.Texture) textures.add(value);
        m.dispose();
      }
      for (const texture of textures) texture.dispose();
      land.uniforms.shore.value.dispose();
      skyTexture.dispose();
      sun.shadow.dispose();
      renderer.dispose();
    },
  };
}
