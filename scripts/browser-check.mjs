#!/usr/bin/env node
// Browser verification for Gemlik Live (Playwright library + installed Chrome; no browser download).
//
//   npm run check:browser -- [--scenario smoke|p1-1-shadows|baseline|closeup] [--out DIR] [--url URL]
//                            [--preview] [--headed] [--profile desktop|mobile]
//                            [--timeout SECONDS] [--comprehensive] [--expose-info] [--only renderinfo]
//   --scenario smoke --headed --native: run smoke checks with native GPU Chrome.
//   --scenario closeup --roads --expose-info: capture a narrow residential street and a main street with native GPU Chrome.
//
// Global deadline: 60 s for the WHOLE run (incl. server start), started at process start.
//   --timeout SECONDS (or env BROWSER_CHECK_TIMEOUT) changes it; values above 60 need --comprehensive.
//   On expiry: browser closed, server process group and leftover child processes (Chrome) killed,
//   partial report.json written with timedOut:true, "TIMEOUT" printed, exit 3 (= not verified).
// baseline (P0.3): raw numbers (startup, transfer, heap, rAF frame time, GL renderer) + day/dusk/night/zoomed screenshots, light, no pass/fail on
//   numbers; use with --preview and one --profile per invocation; labels software GL results as such. renderer.info is not measured (needs a code hook).
//   --expose-info: builds/serves with VITE_EXPOSE_RENDERER_INFO=1 (local MEASUREMENT build, NOT the production bundle) so the baseline
//   scenario can read renderer.info via window.__gemlikRenderInfo(); without it (accessor absent) renderer.info is recorded as "not measured".
//   --only renderinfo (baseline only): skip screenshots/frame/transfer capture; record only GL renderer + renderer.info (default day, night, zoomed).
// Software GL (SwiftShader, the default flags) refuses the heavy p1-1-shadows scenario unless --comprehensive; use smoke.
// One browser at a time; profiles run sequentially.
//
// Env: BROWSER_CHANNEL (default "chrome"), CHROME_PATH (explicit executable, overrides channel),
//      BROWSER_ARGS (extra Chrome flags, space separated), BROWSER_CHECK_TIMEOUT (seconds).
// Exit: 0 all checks pass, 1 a check failed, 2 tooling/usage error, 3 global timeout (not verified).
// Output: <out>/report.json, <out>/<profile>-*.png (default out: .harness/artifacts/browser-check/<UTC>/).
// Without --url it starts `npm run dev` (or, with --preview, `npm run build` + `vite preview`) on a free port.
// Same-origin check is meaningful on --preview (dev serves /@vite, HMR socket, which are still same-origin).
// Scene objects are not reachable from the page (no window hooks), so everything is driven via the real DOM.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const T0 = Date.now();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? undefined : args[i + 1];
};
const flag = (name) => args.includes(`--${name}`);
const SCENARIOS = ["smoke", "p1-1-shadows", "baseline", "closeup"];
const scenario = opt("scenario") ?? "smoke";
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z/, "Z");
const outDir = path.resolve(root, opt("out") ?? `.harness/artifacts/browser-check/${stamp}`);
const PROFILES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
};
const exposeInfo = flag("expose-info");
const roadCloseups = flag("roads");
const nativeSmoke = flag("native");
const only = opt("only");
if (only && only !== "renderinfo") usage('--only supports "renderinfo"');
if (only && scenario !== "baseline") usage("--only applies to --scenario baseline");
const serverEnv = { ...process.env, ...(exposeInfo ? { VITE_EXPOSE_RENDERER_INFO: "1" } : {}) };
const profileNames = opt("profile") ? [opt("profile")] : Object.keys(PROFILES);

let timedOut = false;
function usage(msg) {
  if (timedOut) return; // timeout handler is cleaning up and will exit 3
  console.error(`browser-check: ${msg}`);
  process.exit(2);
}
if (!SCENARIOS.includes(scenario)) usage(`unknown scenario "${scenario}" (${SCENARIOS.join(", ")})`);
if (profileNames.some((p) => !PROFILES[p])) usage(`unknown profile (${Object.keys(PROFILES).join(", ")})`);
if (roadCloseups && (scenario !== "closeup" || !exposeInfo)) usage("--roads requires --scenario closeup --expose-info");
if (nativeSmoke && (scenario !== "smoke" || !flag("headed"))) usage("--native requires --scenario smoke --headed");

// ---- global deadline ----------------------------------------------------
const MAX_SECONDS = 60;
const timeoutSec = Number(opt("timeout") ?? process.env.BROWSER_CHECK_TIMEOUT ?? MAX_SECONDS);
if (!(timeoutSec > 0)) usage("--timeout / BROWSER_CHECK_TIMEOUT must be a positive number of seconds");
if (timeoutSec > MAX_SECONDS && roadCloseups) usage(`road closeups stay within ${MAX_SECONDS} s`);
if (timeoutSec > MAX_SECONDS && !flag("comprehensive")) usage(`timeout above ${MAX_SECONDS} s needs --comprehensive (routine checks stay within ${MAX_SECONDS} s)`);
const deadline = T0 + timeoutSec * 1000;
const remaining = () => deadline - Date.now();
const cap = (ms) => Math.max(1000, Math.min(ms, remaining())); // per-wait timeout that respects the deadline

const launch = { headless: !flag("headed") };
if (process.env.CHROME_PATH) launch.executablePath = process.env.CHROME_PATH;
else launch.channel = process.env.BROWSER_CHANNEL ?? "chrome";
// Software GL is the default for headless and CI-like environments.
launch.args = [
  ...(roadCloseups || nativeSmoke ? [] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]),
  ...(process.env.BROWSER_ARGS?.split(/\s+/).filter(Boolean) ?? []),
];
const softwareGL = launch.args.some((a) => /swiftshader/i.test(a));
if (roadCloseups && softwareGL) usage("--roads requires native GPU Chrome");
if (nativeSmoke && softwareGL) usage("--native requires native GPU Chrome");
if (scenario === "p1-1-shadows" && softwareGL && !flag("comprehensive"))
  usage("scenario p1-1-shadows is too heavy for software GL (SwiftShader); run --scenario smoke and report the rest as unverified, or pass --comprehensive if the task requires it");

const report = { scenario, startedAt: new Date().toISOString(), url: null, browser: null, profiles: {}, pass: true };
mkdirSync(outDir, { recursive: true });
let browser;

let playwright;
try {
  playwright = await import("playwright");
} catch {
  usage("the 'playwright' package is missing: run `npm ci`");
}

// ---- dev/preview server -------------------------------------------------
let server;
function stopServer() {
  if (server?.pid) {
    try {
      process.kill(-server.pid, "SIGTERM");
    } catch {}
    server = undefined;
  }
}
// SIGKILL every descendant of this process (leftover Chrome launched by Playwright, vite children).
function killDescendants() {
  const ps = spawnSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" });
  if (ps.status !== 0) return;
  const kids = new Map();
  for (const line of ps.stdout.split("\n")) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (pid && ppid) kids.set(ppid, [...(kids.get(ppid) ?? []), pid]);
  }
  const todo = [...(kids.get(process.pid) ?? [])];
  while (todo.length) {
    const pid = todo.pop();
    todo.push(...(kids.get(pid) ?? []));
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  }
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => (stopServer(), killDescendants(), process.exit(130)));
process.on("exit", stopServer);

const timer = setTimeout(async () => {
  timedOut = true;
  console.error(`browser-check: TIMEOUT after ${timeoutSec} s; cleaning up`);
  stopServer();
  await Promise.race([browser?.close().catch(() => {}), sleep(3000)]);
  killDescendants();
  try {
    report.timedOut = true;
    report.pass = false;
    report.finishedAt = new Date().toISOString();
    writeFileSync(path.join(outDir, "report.json"), JSON.stringify(report, null, 2));
  } catch {}
  console.log(`TIMEOUT (not verified) after ${timeoutSec} s\nout: ${outDir}`);
  process.exit(3);
}, remaining());

const freePort = () =>
  new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
    s.on("error", reject);
  });

async function startServer() {
  if (opt("url")) return opt("url");
  const port = await freePort();
  const url = `http://127.0.0.1:${port}/gemlik-live/`; // base path from vite.config.ts
  if (flag("preview")) {
    // Async (not spawnSync) so the global deadline timer can still fire; killed via server group on timeout.
    server = spawn("npm", ["run", "build"], { cwd: root, detached: true, stdio: "ignore", env: serverEnv });
    const code = await new Promise((resolve) => (server.on("exit", resolve), server.on("error", () => resolve(-1))));
    server = undefined;
    if (code !== 0) usage("`npm run build` failed; cannot start preview");
  }
  const cmd = flag("preview") ? "preview" : "dev";
  server = spawn("npx", ["vite", cmd === "dev" ? "" : "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"].filter(Boolean), {
    cwd: root,
    detached: true,
    stdio: "ignore",
    env: serverEnv,
  });
  let exited = false;
  server.on("exit", () => (exited = true));
  const readyBy = Math.min(Date.now() + 60000, deadline); // vite ready: 60 s, never past the global deadline
  while (Date.now() < readyBy) {
    if (exited) usage(`vite ${cmd} exited before becoming ready`);
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(cap(5000)) })).ok) return url;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  usage(`vite ${cmd} not ready on ${url} within the time limit`);
}

// ---- helpers ------------------------------------------------------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Pixel comparison runs inside a blank page of the same browser (no image library needed).
async function pixelTools(context) {
  const page = await context.newPage();
  await page.goto("about:blank");
  await page.evaluate(() => {
    const load = async (b64) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const g = c.getContext("2d");
      g.drawImage(bmp, 0, 0);
      return g.getImageData(0, 0, bmp.width, bmp.height).data;
    };
    // mask of pixels whose summed RGB distance exceeds `thr`
    window.__diff = async (a, b, thr) => {
      const [x, y] = await Promise.all([load(a), load(b)]);
      const mask = new Uint8Array(x.length / 4);
      let n = 0;
      for (let i = 0; i < mask.length; i++) {
        const d = Math.abs(x[4 * i] - y[4 * i]) + Math.abs(x[4 * i + 1] - y[4 * i + 1]) + Math.abs(x[4 * i + 2] - y[4 * i + 2]);
        if (d > thr) (mask[i] = 1), n++;
      }
      return { mask, n, total: mask.length };
    };
    window.__stats = async (a) => {
      const d = await load(a);
      const seen = new Set();
      for (let i = 0; i < d.length; i += 4 * 97) seen.add(((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4));
      return { distinctColors: seen.size };
    };
    window.__overlap = async (a, b, c, thr) => {
      // a, b = frames with cars; c = same view with traffic hidden. B_x = pixels where frame x differs from c.
      const [A, B] = [await window.__diff(a, c, thr), await window.__diff(b, c, thr)];
      let both = 0;
      for (let i = 0; i < A.mask.length; i++) if (A.mask[i] && B.mask[i]) both++;
      return { a: A.n, b: B.n, both };
    };
    // "Ghost" pixels: clearly darker than the traffic-off frame in BOTH car frames (a car moving >= its length
    // leaves them only if something static is drawn there, e.g. a frozen shadow). Fraction of t6-dark pixels.
    window.__ghost = async (a, b, c, drop) => {
      const [X, Y, Z] = await Promise.all([load(a), load(b), load(c)]);
      const lum = (d, i) => d[4 * i] + d[4 * i + 1] + d[4 * i + 2];
      let dark6 = 0, ghost = 0;
      for (let i = 0; i < Z.length / 4; i++) {
        const d6 = lum(Z, i) - lum(Y, i) > drop;
        const d0 = lum(Z, i) - lum(X, i) > drop;
        if (d6) dark6++;
        if (d6 && d0) ghost++;
      }
      return { dark6, ghost };
    };
  });
  return page;
}
const b64 = (buf) => buf.toString("base64");

async function waitReady(page) {
  await page.waitForFunction(() => document.getElementById("status")?.hidden === true, null, { timeout: cap(90000) });
  await page.waitForFunction(() => (document.getElementById("coverage")?.textContent ?? "").trim().length > 0, null, { timeout: cap(30000) });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

const isMobile = (page) => page.evaluate(() => matchMedia("(pointer: coarse)").matches);
// On narrow screens the sidebar (time/layers) is behind the "Controls" button.
async function withControls(page, fn) {
  const toggle = page.locator("#mobileControls");
  const narrow = await toggle.isVisible();
  if (narrow && (await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await fn();
  if (narrow && (await toggle.getAttribute("aria-expanded")) === "true") await toggle.click();
}
const setHour = (page, h) =>
  page.evaluate((v) => {
    const el = document.getElementById("hour");
    el.value = String(v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, h);
const layer = (page, title) => page.locator("#layers button", { hasText: title });
async function setLayer(page, title, on) {
  const b = layer(page, title);
  if (((await b.getAttribute("aria-checked")) === "true") !== on) await b.click();
}
async function settle(page, ms = 800) {
  await sleep(ms);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

// ---- scenarios ----------------------------------------------------------
async function runSmoke(page, ctx) {
  if (nativeSmoke && !await checkNativeRenderer(page, ctx)) return;
  const canvas = page.locator("#city");
  const box = await canvas.boundingBox();
  ctx.check("canvas present", !!box && box.width > 100 && box.height > 100, JSON.stringify(box));
  const shot = await canvas.screenshot({ path: ctx.shot("smoke") });
  const { distinctColors } = await ctx.tools.evaluate((b) => window.__stats(b), b64(shot));
  ctx.check("canvas non-blank", distinctColors > 20, `${distinctColors} distinct coarse colours`);
  ctx.check("no load error text", !/could not load/i.test(await page.locator("#status").innerText()));
  if (scenario === "smoke" && exposeInfo &&
      await page.evaluate(() => typeof window.__gemlikRenderInfo === "function")) {
    await runInteractiveSmoke(page, ctx);
  }
}

async function runInteractiveSmoke(page, ctx) {
  const initialLanguage = await page.locator("html").getAttribute("lang");
  const languageButtons = { tr: page.locator("#languageTr"), en: page.locator("#languageEn") };
  const weather = page.locator("#weather");
  const weatherHeading = { tr: "Hava simülasyonu", en: "Simulated weather" };
  const weatherLabels = {
    tr: { clear: "Açık", rain: "Yağmur", snow: "Kar", fog: "Sis" },
    en: { clear: "Clear", rain: "Rain", snow: "Snow", fog: "Fog" },
  };
  const weatherState = () => weather.locator("[data-weather]").evaluateAll((buttons) => buttons.map((button) => ({
    mode: button.dataset.weather,
    label: button.textContent.trim(),
    pressed: button.getAttribute("aria-pressed"),
  })));
  const hasWeatherSelection = (buttons, selected) =>
    buttons.length === 4 && buttons.every(({ mode, pressed }) => pressed === String(mode === selected)) &&
    buttons.some(({ mode }) => mode === selected);
  try {
    for (const [language, button] of Object.entries(languageButtons)) {
      await button.click();
      const activeLanguage = await page.locator("html").getAttribute("lang");
      const pressed = await button.getAttribute("aria-pressed");
      const otherPressed = await languageButtons[language === "tr" ? "en" : "tr"].getAttribute("aria-pressed");
      ctx.check(`language switch selects ${language}`,
        activeLanguage === language && pressed === "true" && otherPressed === "false",
        `lang=${activeLanguage}, selected=${pressed}, other=${otherPressed}`);
      const state = await weatherState();
      ctx.check(`weather defaults to clear in ${language}`, hasWeatherSelection(state, "clear"));
      ctx.check(`simulated weather controls are localized in ${language}`,
        (await page.locator("#weatherHeading").textContent())?.trim() === weatherHeading[language] &&
        state.length === 4 && state.every(({ mode, label }) => weatherLabels[language][mode] === label));
    }
    await withControls(page, async () => {
      for (const mode of ["rain", "snow", "fog", "clear"]) {
        const button = weather.locator(`[data-weather="${mode}"]`);
        const visible = await button.count() === 1 && await button.isVisible();
        ctx.check(`weather control is visible for ${mode}`, visible);
        if (!visible) continue;
        await button.click();
        ctx.check(`weather selects only ${mode}`, hasWeatherSelection(await weatherState(), mode));
      }
    });

    const canvas = page.locator("#city");
    await canvas.focus();
    await canvas.press("Enter");
    const card = page.locator("#inspection");
    const first = await card.innerText();
    await canvas.press("ArrowRight");
    const next = await card.innerText();
    await canvas.press("ArrowLeft");
    ctx.check("keyboard inspection is reversible",
      Boolean(first.trim()) && first !== next && await card.innerText() === first);
    await canvas.press("Escape");
    ctx.check("Escape closes inspection and keeps canvas focused",
      !(await card.isVisible()) && await canvas.evaluate((node) => node === document.activeElement));
    await page.locator("#reset").click();

    const sources = page.locator("#sources");
    const dialog = page.locator("#dataDialog");
    ctx.check("data dialog loads on demand", await dialog.count() === 0);
    const fallback = await isMobile(page);
    if (fallback) {
      await page.evaluate(() => {
        Object.defineProperty(HTMLDialogElement.prototype, "showModal", { value: undefined, configurable: true });
      });
    }
    await sources.click();
    await dialog.waitFor({ state: "visible" });
    ctx.check("data dialog opens with source metadata",
      (await dialog.locator("#summary").innerText()).includes("building footprints"));
    if (fallback) {
      const wraps = await dialog.evaluate((node) => {
        const first = node.querySelector("button");
        const links = node.querySelectorAll("a[href]");
        const last = links[links.length - 1];
        const originalAt = Object.getOwnPropertyDescriptor(Array.prototype, "at");
        const tab = (from, to, shiftKey) => {
          from.focus();
          const event = new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
          from.dispatchEvent(event);
          return event.defaultPrevented && document.activeElement === to;
        };
        try {
          // Simulate the missing method only while invoking the two fallback key handlers.
          Object.defineProperty(Array.prototype, "at", { value: undefined, configurable: true });
          return node.parentElement.classList.contains("dialog-fallback") &&
            tab(first, last, true) && tab(last, first, false);
        } finally {
          if (originalAt) Object.defineProperty(Array.prototype, "at", originalAt);
          else delete Array.prototype.at;
        }
      });
      ctx.check("fallback dialog wraps focus in both directions without Array.at", wraps);
    } else {
      ctx.check("desktop opens the native modal", await dialog.evaluate((node) => node.matches(":modal")));
    }
    await dialog.getByRole("button", { name: "Close data sources" }).click();
    ctx.check("dialog close restores focus", !(await dialog.isVisible()) &&
      await sources.evaluate((node) => node === document.activeElement));

    // The page is in English here, so the existing layer locators match.
    const layerStates = [];
    const frame = () => page.evaluate(() => window.__gemlikRenderInfo().render.frame);
    await page.emulateMedia({ reducedMotion: "reduce" });
    try {
      await page.waitForFunction(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
      await settle(page, 50);
      const reduceStart = await frame();
      await settle(page, 250);
      const reduceEnd = await frame();
      ctx.check("reduced motion rests with animated layers visible", reduceEnd === reduceStart,
        `renderer frame ${reduceStart} → ${reduceEnd}`);
    } finally {
      await page.emulateMedia({ reducedMotion: "no-preference" });
    }
    try {
      await withControls(page, async () => {
        for (const name of ["Sea & boats", "Road traffic", "Pedestrians"]) {
          layerStates.push([name, (await layer(page, name).getAttribute("aria-checked")) === "true"]);
          await setLayer(page, name, false);
        }
      });
      await settle(page, 0);
      const idleStart = await frame();
      await settle(page, 250);
      const idleEnd = await frame();
      ctx.check("static scene stops rendering", Number.isFinite(idleStart) && idleEnd === idleStart,
        `renderer frame ${idleStart} → ${idleEnd}`);
      await page.locator("#plus").click();
      await settle(page, 0);
      const zoomed = await frame();
      ctx.check("zoom redraws the static scene", zoomed > idleEnd, `renderer frame ${idleEnd} → ${zoomed}`);
      await page.locator("#reset").click();
    } finally {
      await withControls(page, async () => {
        for (const [name, on] of layerStates) await setLayer(page, name, on);
      });
    }
  } finally {
    await languageButtons[initialLanguage]?.click();
  }
}

async function runShadows(page, ctx) {
  const canvas = page.locator("#city");
  const hour = Number(opt("hour") ?? 15);
  await withControls(page, async () => {
    // Pause through the real control: start the cycle, then pause it again.
    await page.locator("#cycle").click();
    ctx.check("cycle running after click", (await page.locator("#cycle").getAttribute("aria-pressed")) === "true");
    await sleep(500);
    await page.locator("#cycle").click();
    ctx.check("cycle paused", (await page.locator("#cycle").getAttribute("aria-pressed")) === "false");
    await setHour(page, hour); // sun up -> shadows visible (the slider also stops the cycle)
    await setLayer(page, "Sea & boats", false); // sea shader animates; hide for static comparison
    await setLayer(page, "Road traffic", true);
    await setLayer(page, "Pedestrians", false);
  });
  const clock = await page.locator("#clock").innerText();
  ctx.info.clock = clock;
  const click = async (sel, n) => {
    for (let i = 0; i < n; i++) await page.locator(sel).click();
  };
  await click("#plus", 3); // cars are ~4 m long: zoom in so they are a few pixels
  await settle(page, 1500);
  const hourBefore = await page.locator("#clock").innerText();
  const frames = [];
  for (const [i, wait] of [[0, 0], [3, 3000], [6, 3000]]) {
    await sleep(wait);
    frames.push(await canvas.screenshot({ path: ctx.shot(`shadows-t${i}s`) }));
  }
  ctx.check("clock unchanged while paused", (await page.locator("#clock").innerText()) === hourBefore, `${hourBefore}`);

  // Reference: same view, traffic layer hidden (layer toggle forces a shadow-map refresh).
  await withControls(page, () => setLayer(page, "Road traffic", false));
  await settle(page, 1000);
  const off = await canvas.screenshot({ path: ctx.shot("shadows-traffic-off") });
  await withControls(page, () => setLayer(page, "Road traffic", true));

  const THR = 60;
  const mv = await ctx.tools.evaluate(([a, b]) => window.__diff(a, b, 60).then((r) => ({ n: r.n, total: r.total })), [b64(frames[0]), b64(frames[2])]);
  ctx.info.movedPixels_t0_t6 = mv;
  ctx.check("cars move (pixel diff t0 vs t6 > 20 px)", mv.n > 20, `${mv.n} px of ${mv.total}`);
  // Informational only (weak: slow cars overlap themselves): car+shadow pixels vs traffic-off frame, t0 vs t6.
  const ov = await ctx.tools.evaluate(([a, b, c]) => window.__overlap(a, b, c, 60), [b64(frames[0]), b64(frames[2]), b64(off)]);
  const ratio = ov.b ? ov.both / ov.b : 0;
  ctx.info.carVsOff = { ...ov, overlapRatio: +ratio.toFixed(3), threshold: THR };
  // Heuristic: pixels clearly darker than the traffic-off frame in both t0 and t6 (static dark patch = frozen shadow).
  // Calibrated against the pre-fix build (71d8e95^): fixed 0.04-0.08, pre-fix 0.25-0.47 (desktop/mobile).
  const gh = await ctx.tools.evaluate(([a, b, c]) => window.__ghost(a, b, c, 45), [b64(frames[0]), b64(frames[2]), b64(off)]);
  const gr = gh.dark6 ? gh.ghost / gh.dark6 : 0;
  ctx.info.ghostDark = { ...gh, ratio: +gr.toFixed(3) };
  ctx.check("heuristic: darker-than-off pixels do not persist from t0 to t6 (<0.15)", gr < 0.15, `${gh.ghost}/${gh.dark6} = ${gr.toFixed(3)}`);
  // Static source check (scene objects are not reachable at runtime).
  const src = readFileSync(path.join(root, "src/mobility.ts"), "utf8");
  const trafficPart = src.slice(src.indexOf("export function traffic"));
  const endIdx = trafficPart.indexOf("\nexport function", 10);
  const carCode = endIdx < 0 ? trafficPart : trafficPart.slice(0, endIdx);
  ctx.check("static: traffic() code sets no castShadow", !/castShadow/.test(carCode), "source grep, not a runtime scene check");
}

// P0.3 baseline: raw numbers + canonical screenshots; light enough for SwiftShader; no thresholds, no pass/fail on numbers.
async function runBaseline(page, ctx) {
  const i = ctx.info;
  i.startupMs = ctx.readyMs; // wall clock: goto start -> #status hidden + #coverage filled (includes polling granularity)
  i.glRenderer = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2") ?? document.createElement("canvas").getContext("webgl");
    const x = gl?.getExtension("WEBGL_debug_renderer_info");
    return x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl ? "unknown (no WEBGL_debug_renderer_info)" : "no WebGL";
  });
  i.softwareRendering = softwareGL || /swiftshader|software|llvmpipe/i.test(i.glRenderer);
  i.measurementBuild = exposeInfo ? "local measurement build with VITE_EXPOSE_RENDERER_INFO=1 (NOT the deployed site / production bundle)" : "local preview/dev build";
  i.renderInfo = (await page.evaluate(() => typeof window.__gemlikRenderInfo === "function")) ? {} : "not measured: accessor absent (build without --expose-info)";
  const grabInfo = async (label) => {
    if (typeof i.renderInfo !== "object") return;
    await settle(page, 300); // render a couple of frames so info reflects the settled view
    i.renderInfo[label] = await page.evaluate(() => window.__gemlikRenderInfo()); // info of the last render() call (autoReset)
  };
  if (!only) await baselineCaptures(page, ctx);
  await runViews(page, ctx, grabInfo);
}

async function baselineCaptures(page, ctx) {
  const i = ctx.info;
  i.resources = await page.evaluate(() => {
    const row = (e) => ({ name: new URL(e.name).pathname, type: e.initiatorType, transferSize: e.transferSize, encodedBodySize: e.encodedBodySize, decodedBodySize: e.decodedBodySize });
    const rows = [...performance.getEntriesByType("navigation"), ...performance.getEntriesByType("resource")].map(row);
    const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
    return { rows, totalTransfer: sum("transferSize"), totalEncoded: sum("encodedBodySize"), totalDecoded: sum("decodedBodySize") };
  });
  i.heap = await page.evaluate(() => (performance.memory ? { usedJSHeapSize: performance.memory.usedJSHeapSize, totalJSHeapSize: performance.memory.totalJSHeapSize, note: "approximate, Chrome-only" } : null));
  // Frame time on the default view: requestAnimationFrame deltas over ~3 s.
  i.frames = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const t = [];
        const step = (n) => {
          t.push(n);
          if (n - t[0] < 3000) requestAnimationFrame(step);
          else {
            const d = t.slice(1).map((v, k) => v - t[k]).sort((a, b) => a - b);
            const mean = d.reduce((a, b) => a + b, 0) / d.length;
            resolve({ windowMs: n - t[0], frameCount: d.length, meanMs: mean, medianMs: d[d.length >> 1], p95Ms: d[Math.min(d.length - 1, Math.ceil(d.length * 0.95) - 1)], fps: 1000 / mean });
          }
        };
        requestAnimationFrame(step);
      }),
  );
}

async function runViews(page, ctx, grabInfo) {
  const i = ctx.info;
  // Low-sun evening hour for today's date (same declination/equation-of-time formula as src/scene.ts; Gemlik ~40.43 N, 29.15 E approximated).
  const now = new Date(), day = (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(now.getFullYear(), 0, 0)) / 86400000;
  const lat = (40.43 * Math.PI) / 180, decl = 0.4091 * Math.sin((2 * Math.PI * (day - 81)) / 365.25);
  const B = (2 * Math.PI * (day - 81)) / 364, eq = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const vert = (h) => Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(((h - 12 + (29.15 - 45) / 15 + eq / 60) * Math.PI) / 12);
  let dusk = 19;
  for (let h = 12; h <= 23.75; h += 0.25) if (vert(h) <= 0.05) { dusk = h; break; } // first slot with sun ~<=3 deg
  i.duskHourChosen = dusk;
  const shotView = async (label, hour) => {
    await withControls(page, () => setHour(page, hour));
    await settle(page, 1500); // damping + sky/shadow refresh
    i[`clock_${label}`] = await page.locator("#clock").innerText();
    if (!only) await page.screenshot({ path: ctx.shot(label) });
    await grabInfo(label);
  };
  await withControls(page, async () => {
    if ((await page.locator("#cycle").getAttribute("aria-pressed")) === "true") await page.locator("#cycle").click(); // day cycle off
  });
  await page.locator("#reset").click();
  await shotView("day", 14);
  if (!only) await shotView("dusk", dusk);
  await shotView("night", 2);
  await page.locator("#reset").click();
  for (let k = 0; k < 3; k++) await page.locator("#plus").click();
  await shotView("zoomed", 14);
  ctx.check(only ? "renderinfo views visited" : "baseline captured", only ? true : !!i.frames && i.resources.rows.length > 0, only ? "" : `${i.frames.frameCount} frames, ${i.resources.rows.length} resources`);
}

// Close-up views (visual critique of landmarks/trees): needs --expose-info (window.__gemlikFocus) and --preview or dev.
async function runCloseup(page, ctx) {
  if (!(await page.evaluate(() => typeof window.__gemlikFocus === "function"))) {
    ctx.check("closeup needs --expose-info (window.__gemlikFocus)", false);
    return;
  }
  if (roadCloseups) {
    await runRoadCloseups(page, ctx);
    return;
  }
  const vec = JSON.parse(readFileSync(path.join(root, "public/data/vectors.json"), "utf8"));
  const clockTower = JSON.parse(readFileSync(path.join(root, "src/clock-tower.json"), "utf8")); // shared with src/landmarks.ts
  const centre = (list, id) => {
    const r = list.find((f) => f.id === id).rings[0];
    const xs = r.map((p) => p[0]), zs = r.map((p) => p[1]);
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
  };
  const views = [
    ["mosque-asim-kocabiyik", centre(vec.buildings, "w749755666"), 9],
    ["mosque-balik-pazari", centre(vec.buildings, "w1378080523"), 11],
    ["mosque-w317347366", centre(vec.buildings, "w317347366"), 9],
    ["mosque-w393247750", centre(vec.buildings, "w393247750"), 9],
    ["mosque-emetullah", centre(vec.buildings, "w458084789"), 9],
    ["mosque-w1378078003", centre(vec.buildings, "w1378078003"), 9],
    // District clusters (ids from scripts/facade-stats.mjs): waterfront block, commercial core, hillside street.
    ["zone-waterfront", centre(vec.buildings, "w1378080861"), 8],
    ["zone-commercial", centre(vec.buildings, "w1378078160"), 8],
    ["zone-hillside", centre(vec.buildings, "w1378079863"), 8],
    ["pier", centre(vec.areas, "w77362926"), 6],
    ["park-trees", centre(vec.areas, "w393247749"), 8],
    ["park-trees-near", centre(vec.areas, "w393247749"), 14],
    // Clock tower (OSM node n11278530111, placed from lat/lon, not in vectors.json) and two waterfront promenade stretches.
    ["clock-tower", [clockTower.x, clockTower.z], 12],
    ["promenade", vec.roads.find((r) => r.id === "w1217216668/0").path.reduce((p, q, i, l) => (i === Math.floor(l.length / 2) ? q : p)), 12],
    ["promenade-wide", vec.roads.find((r) => r.id === "w1217216676/0").path.reduce((p, q, i, l) => (i === Math.floor(l.length / 2) ? q : p)), 5],
  ];
  // Square art-direction views (estimated detail): tower, quay toward the pier, İskele minibus terminal. The camera
  // orientation is fixed, so each view is a focus point + zoom. `--square` runs only these (keeps the run under 60 s).
  const square = [
    ["square-tower", [clockTower.x, clockTower.z], 16],
    ["square-mall", [clockTower.x + 20, clockTower.z - 45], 7],
    ["square-quay", [-48, -60], 9],
    ["square-quay-north", [-45, -112], 9],
    ["square-iskele", [-14, -92], 11],
  ];
  // Balık Pazarı / old market lanes views (estimated detail). `--market` runs only these.
  const market = [
    ["market-mosque", [-108, -364], 10],
    ["market-south-plaza", [-108, -350], 8],
    ["market-north-plaza", [-109, -389], 8],
    ["market-lane-corner", [-128, -340], 8],
    ["market-mural", centre(vec.buildings, "w1378080531"), 9],
    ["market-hall", centre(vec.buildings, "w1378077445"), 14],
  ];
  // Waterfront pass (estimated detail): pier head / ferry, pier root, north quay, building row, south promenade.
  const waterfront = [
    ["waterfront-pier-head", [-218, -98], 10],
    ["waterfront-pier-mid", [-150, -112], 9],
    ["waterfront-pier-root", [-90, -125], 9],
    ["waterfront-quay-north", [-150, -300], 9],
    ["waterfront-quay-cafes", [-190, -430], 9],
    ["waterfront-row", centre(vec.buildings, "w1378080861"), 8],
    ["waterfront-south", [20, 150], 9],
  ];
  if (process.argv.includes("--waterfront")) views.splice(0, views.length, ...waterfront);
  else if (process.argv.includes("--market")) views.splice(0, views.length, ...market);
  else if (process.argv.includes("--square")) views.splice(0, views.length, ...square);
  else views.push(...square, ...market, ...waterfront);
  await withControls(page, async () => {
    if ((await page.locator("#cycle").getAttribute("aria-pressed")) === "true") await page.locator("#cycle").click();
    await setHour(page, 14);
  });
  for (const [label, [x, z], zoom] of views) {
    await page.evaluate(([a, b, c]) => window.__gemlikFocus(a, b, c), [x, z, zoom]);
    await settle(page, 1200);
    await page.screenshot({ path: ctx.shot(`closeup-${label}`) });
    ctx.info[`closeup_${label}`] = { x: +x.toFixed(1), z: +z.toFixed(1), zoom };
  }
  ctx.check("closeup views captured", true, `${views.length} views`);
}

async function checkNativeRenderer(page, ctx) {
  const renderer = await page.locator("#city").evaluate((canvas) => {
    const gl = canvas.getContext("webgl2");
    const debug = gl?.getExtension("WEBGL_debug_renderer_info");
    return debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null;
  });
  ctx.info.glRenderer = renderer;
  const hardware = !!renderer && !/swiftshader|software|llvmpipe|softpipe|basic render|\bwarp\b/i.test(renderer);
  ctx.check("native GPU renderer available", hardware, renderer ?? "unidentified WebGL renderer");
  return hardware;
}

async function runRoadCloseups(page, ctx) {
  if (!await checkNativeRenderer(page, ctx)) return;
  // Seeded traffic starts on both stretches. Frame several seconds of travel from the home orientation.
  const views = [
    { label: "road-narrow", roadId: "w50447350/0", x: 304, z: -254, zoom: 22 },
    { label: "road-main", roadId: "w260920447/0", x: -155, z: -315, zoom: 19 },
  ];
  await setHour(page, 14);
  for (const { label, ...view } of views) {
    const { x, z, zoom } = view;
    await page.evaluate(([a, b, c]) => window.__gemlikFocus(a, b, c), [x, z, zoom]);
    await settle(page, 0);
    await page.screenshot({ path: ctx.shot(`closeup-${label}`), timeout: cap(5000) });
    ctx.info[`closeup_${label}`] = view;
  }
  ctx.check("road closeups captured", true, `${views.length} views`);
}

// ---- main ---------------------------------------------------------------
try {
  report.url = await startServer();
  const origin = new URL(report.url).origin;
  try {
    browser = await playwright.chromium.launch({ ...launch, timeout: cap(30000) });
  } catch (e) {
    usage(`cannot launch Chrome (${launch.executablePath ?? `channel ${launch.channel}`}): ${String(e.message).split("\n")[0]}. Install Google Chrome, or set CHROME_PATH / BROWSER_CHANNEL.`);
  }
  report.browser = browser.version();

  for (const name of profileNames) {
    const context = await browser.newContext({ ...PROFILES[name], locale: "en-US" });
    context.setDefaultTimeout(cap(30000));
    context.setDefaultNavigationTimeout(cap(30000));
    const res = { checks: [], info: {}, console: [], pageErrors: [], requestFailures: [], badResponses: [], externalRequests: [], screenshots: [] };
    const check = (n, ok, detail = "") => res.checks.push({ name: n, ok: !!ok, detail });
    const tools = roadCloseups ? null : await pixelTools(context);
    const page = await context.newPage();
    page.on("console", (m) => ["error", "warning"].includes(m.type()) && res.console.push({ type: m.type(), text: m.text().slice(0, 300) }));
    page.on("pageerror", (e) => res.pageErrors.push(String(e.message).slice(0, 300)));
    page.on("requestfailed", (r) => res.requestFailures.push(`${r.url()} ${r.failure()?.errorText}`));
    page.on("response", (r) => r.status() >= 400 && res.badResponses.push(`${r.status()} ${r.url()}`));
    page.on("request", (r) => {
      const u = new URL(r.url());
      if (!["data:", "blob:", "about:"].includes(u.protocol) && u.origin !== origin && !(u.protocol === "ws:" && u.host === new URL(origin).host)) res.externalRequests.push(r.url());
    });
    const shot = (label) => {
      const f = `${name}-${label}.png`;
      res.screenshots.push(f);
      return path.join(outDir, f);
    };
    try {
      const tNav = Date.now();
      await page.goto(report.url, { waitUntil: "load" });
      await waitReady(page);
      const readyMs = Date.now() - tNav;
      res.info.coarsePointer = await isMobile(page);
      check(`profile pointer matches (${name})`, res.info.coarsePointer === (name === "mobile"));
      if (!roadCloseups) await page.screenshot({ path: shot("page") });
      const ctx = { check, info: res.info, shot, tools, readyMs };
      await (scenario === "smoke" ? runSmoke : scenario === "baseline" ? runBaseline : scenario === "closeup" ? runCloseup : runShadows)(page, ctx);
      if (scenario === "p1-1-shadows") await runSmoke(page, ctx);
    } catch (e) {
      check("scenario ran without exception", false, String(e.message).split("\n")[0]);
      await page.screenshot({ path: shot("error") }).catch(() => {});
    }
    check("no console errors", !res.console.some((c) => c.type === "error") && res.pageErrors.length === 0, `${res.console.filter((c) => c.type === "error").length} errors, ${res.pageErrors.length} pageerrors`);
    check("no failed requests", res.requestFailures.length === 0, res.requestFailures[0] ?? "");
    check("no HTTP >= 400", res.badResponses.length === 0, res.badResponses[0] ?? "");
    check("same-origin only", res.externalRequests.length === 0, res.externalRequests[0] ?? "");
    res.pass = res.checks.every((c) => c.ok);
    report.pass &&= res.pass;
    report.profiles[name] = res;
    await context.close();
  }
} catch (e) {
  usage(String(e.stack ?? e));
} finally {
  if (!timedOut) {
    clearTimeout(timer);
    await browser?.close().catch(() => {});
    stopServer();
    killDescendants();
  }
}

if (timedOut) await new Promise(() => {}); // timeout handler owns cleanup, report and exit 3

report.finishedAt = new Date().toISOString();
writeFileSync(path.join(outDir, "report.json"), JSON.stringify(report, null, 2));
console.log(`browser-check scenario=${scenario} browser=${report.browser} url=${report.url}\nout: ${outDir}`);
for (const [name, r] of Object.entries(report.profiles)) {
  console.log(`\n[${name}] ${r.pass ? "PASS" : "FAIL"}  warnings=${r.console.filter((c) => c.type === "warning").length}`);
  for (const c of r.checks) console.log(`  ${c.ok ? "ok  " : "FAIL"} ${c.name}${c.detail ? ` — ${c.detail}` : ""}`);
}
console.log(`\n${report.pass ? "PASS" : "FAIL"}`);
process.exit(report.pass ? 0 : 1);
