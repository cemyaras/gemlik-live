// Run with node --test scripts/weather-check.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Color, DirectionalLight, HemisphereLight, OrthographicCamera, Scene, Vector3 } from "three";

const { outputFiles } = await build({
  stdin: {
    contents: 'export { createWeather } from "./src/weather";',
    resolveDir: fileURLToPath(new URL("..", import.meta.url)),
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const moduleUrl = `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`;
const { createWeather } = await import(moduleUrl);

function setup(coarse = false) {
  const scene = new Scene();
  const camera = new OrthographicCamera(-700, 700, 600, -600, 1, 6500);
  camera.position.set(0, 1000, 2200);
  const weather = createWeather(scene, camera, coarse);
  return { scene, camera, weather, target: new Vector3() };
}

test("precipitation is allocated lazily and seeded consistently", () => {
  const desktop = setup();
  const mobile = setup(true);
  assert.equal(desktop.scene.children.length, 0);
  desktop.weather.setMode("rain");
  mobile.weather.setMode("snow");
  const [rain] = desktop.scene.children;
  const [snow] = mobile.scene.children;
  const seeds = (mesh) => mesh.geometry.getAttribute("particle").array;
  assert.equal(rain.geometry.instanceCount, 920);
  assert.equal(snow.geometry.instanceCount, 600);
  assert.deepEqual(seeds(rain).slice(0, seeds(snow).length), seeds(snow));

  desktop.weather.resize(1280, 720);
  assert.deepEqual(rain.material.uniforms.viewport.value.toArray(), [1280, 720]);
  assert.equal(desktop.weather.update(0.1, desktop.target), true);
  assert.equal(rain.material.uniforms.time.value, 0.1);
  desktop.weather.update(0, desktop.target);
  assert.equal(rain.material.uniforms.time.value, 0.1);
  const depth = rain.material.uniforms.depthRange.value;
  assert.ok(depth.x > desktop.camera.near && depth.y < desktop.camera.far);
  assert.ok(depth.x < depth.y);

  assert.equal(desktop.weather.setMode("rain"), false);
  assert.equal(rain.material.uniforms.time.value, 0.1);
  desktop.weather.setMode("snow");
  assert.deepEqual(desktop.scene.children, [rain]);
  assert.equal(rain.material.uniforms.snow.value, 1);
  assert.equal(rain.material.uniforms.time.value, 0);
  desktop.weather.setMode("clear");
  assert.equal(rain.visible, false);
  assert.equal(desktop.weather.update(0.1, desktop.target), false);
  assert.equal(rain.material.uniforms.time.value, 0);
});

test("fog scales its depth with the orthographic view and clears on mode changes", () => {
  const { scene, camera, weather, target } = setup();
  weather.setMode("fog");
  assert.equal(weather.update(0, target), false);
  const { near, far } = scene.fog;
  const depth = camera.position.distanceTo(target);
  assert.ok(near < depth && depth < far);
  camera.zoom = 8;
  weather.update(0, target);
  assert.ok(near < scene.fog.near && scene.fog.far < far);
  weather.setMode("rain");
  assert.equal(scene.fog, null);
  weather.setMode("fog");
  assert.equal(scene.children[0].visible, false);
  weather.setMode("clear");
  assert.equal(scene.fog, null);
});

test("weather softens the sun and uses different day and night palettes", () => {
  const { weather } = setup();
  function light(daylight) {
    const top = new Color("#9bb6dc"), mid = top.clone(), low = top.clone();
    const sun = new DirectionalLight("#fff1ce", 2);
    const ambient = new HemisphereLight("#fff3db", "#879a83", 1.5);
    const glint = weather.applyLighting(daylight, top, mid, low, sun, ambient);
    return { sky: top.getHex(), sun: sun.intensity, glint };
  }
  const clear = light(1);
  assert.deepEqual(clear, { sky: 0x9bb6dc, sun: 2, glint: 1 });
  for (const mode of ["rain", "snow", "fog"]) {
    weather.setMode(mode);
    const day = light(1);
    assert.ok(new Color(day.sky).r > new Color(light(0).sky).r);
    assert.ok(day.sun < clear.sun && day.glint < clear.glint);
  }
  weather.setMode("clear");
  assert.deepEqual(light(1), clear);
});
