#!/usr/bin/env node
// Run with node scripts/visibility-check.mjs (headed Chrome, native GPU).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import net from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const timeoutMs = 15000;
let server;
let chrome;
let profile;
let cleaning;

function stop(child, signal) {
  if (!child?.pid) return;
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
}

function cleanup() {
  return cleaning ??= (async () => {
    stop(server, "SIGTERM");
    stop(chrome, "SIGTERM");
    if (chrome?.pid && chrome.exitCode === null && chrome.signalCode === null) {
      await Promise.race([new Promise((resolve) => chrome.once("exit", resolve)), sleep(500)]);
    }
    stop(chrome, "SIGKILL");
    stop(server, "SIGKILL");
    if (profile) rmSync(profile, { recursive: true, force: true });
  })();
}

async function abort(exitCode) {
  try {
    await cleanup();
  } finally {
    process.exit(exitCode);
  }
}

process.on("SIGINT", () => void abort(130));
process.on("SIGTERM", () => void abort(143));
const deadline = setTimeout(() => {
  console.error("Visibility check timed out after 15 s");
  void abort(3);
}, timeoutMs);

async function startVite() {
  const port = await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const port = probe.address().port;
      probe.close((error) => error ? reject(error) : resolve(port));
    });
  });
  server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
    cwd: root,
    detached: true,
    stdio: "inherit",
    env: { ...process.env, VITE_EXPOSE_RENDERER_INFO: "1" },
  });
  let startupError;
  server.on("error", (error) => { startupError = error; });
  const url = `http://127.0.0.1:${port}/gemlik-live/`;
  while (!startupError && server.exitCode === null && server.signalCode === null) {
    const response = await fetch(url, { signal: AbortSignal.timeout(500) }).catch(() => null);
    if (response?.ok) return url;
    await sleep(100);
  }
  throw startupError ?? new Error("Vite exited before serving the measurement build");
}

function startChrome() {
  const executable = process.env.CHROME_PATH ?? (process.platform === "darwin"
    ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    : "google-chrome");
  profile = mkdtempSync(join(tmpdir(), "gemlik-visibility-"));
  chrome = spawn(executable, [
    `--user-data-dir=${profile}`, "--remote-debugging-pipe", "--no-first-run",
    "--no-default-browser-check", "--disable-background-timer-throttling",
    "--window-size=960,1000", "about:blank",
  ], { detached: true, stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });

  const pending = new Map();
  let nextId = 0;
  let buffer = "";
  let failure;
  function disconnect(error) {
    failure ??= error;
    for (const { reject } of pending.values()) reject(failure);
    pending.clear();
  }
  chrome.on("error", disconnect);
  chrome.on("exit", (code, signal) => disconnect(new Error(`Chrome exited (${code ?? signal})`)));
  chrome.stdio[3].on("error", disconnect);
  chrome.stdio[4].on("error", disconnect);
  chrome.stdio[4].setEncoding("utf8").on("data", (chunk) => {
    buffer += chunk;
    for (let end = buffer.indexOf("\0"); end !== -1; end = buffer.indexOf("\0")) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      const callback = pending.get(message.id);
      if (!callback) continue;
      pending.delete(message.id);
      if (message.error) callback.reject(new Error(`${callback.method}: ${message.error.message}`));
      else callback.resolve(message.result);
    }
  });
  return (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    if (failure) return reject(failure);
    const id = ++nextId;
    pending.set(id, { resolve, reject, method });
    chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
  });
}

async function until(fn) {
  for (;;) {
    const value = await fn();
    if (value) return value;
    await sleep(50);
  }
}

async function attachPage(send, targetId) {
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const command = (method, params) => send(method, params, sessionId);
  async function evaluate(fn, arg = null) {
    const { result, exceptionDetails } = await command("Runtime.evaluate", {
      expression: `(${fn})(${JSON.stringify(arg)})`, returnByValue: true, awaitPromise: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }
  async function click(selector) {
    const { x, y, hit } = await evaluate((selector) => {
      const element = document.querySelector(selector);
      const { left, top, width, height } = element.getBoundingClientRect();
      const x = left + width / 2;
      const y = top + height / 2;
      return { x, y, hit: element.contains(document.elementFromPoint(x, y)) };
    }, selector);
    assert.ok(hit, `${selector} must be visible and receive clicks`);
    for (const type of ["mousePressed", "mouseReleased"])
      await command("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  }
  return { command, evaluate, click, activate: () => send("Target.activateTarget", { targetId }) };
}

async function checkMasthead(page) {
  const failures = [];
  await page.evaluate(() => document.fonts.ready.then(() => true));
  for (const width of [721, 768, 800]) {
    await page.command("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
    for (const language of ["TR", "EN"]) {
      await page.click(`#language${language === "TR" ? "Tr" : "En"}`);
      const layout = await page.evaluate(() => {
        const mast = document.querySelector(".mast");
        const bounds = (node) => {
          const { left, right, width } = node.getBoundingClientRect();
          return { left, right, width, scrollWidth: node.scrollWidth, clientWidth: node.clientWidth };
        };
        const groups = [...mast.children].filter((node) => node.getBoundingClientRect().width > 0);
        return {
          viewport: document.documentElement.clientWidth,
          documentWidth: document.documentElement.scrollWidth,
          language: document.documentElement.lang,
          mast: bounds(mast),
          groups: groups.map((group) => ({ label: group.className || group.tagName, ...bounds(group) })),
        };
      });
      const label = `${width}px ${language}`;
      console.log("Masthead", label, JSON.stringify(layout));
      if (layout.language !== language.toLowerCase()) failures.push(`${label}: language did not switch`);
      if (layout.viewport !== width) failures.push(`${label}: viewport width differs`);
      if (layout.documentWidth > layout.viewport) failures.push(`${label}: page overflows horizontally`);
      for (const [i, group] of layout.groups.entries()) {
        if (group.left < layout.mast.left - 1 || group.right > layout.mast.right + 1)
          failures.push(`${label}: ${group.label} extends beyond masthead`);
        if (group.scrollWidth > group.clientWidth + 1) failures.push(`${label}: ${group.label} content overflows`);
        if (i > 0 && group.left < layout.groups[i - 1].right - 1)
          failures.push(`${label}: ${group.label} overlaps its neighbour`);
      }
    }
  }
  return failures;
}

const snapshot = (page) => page.evaluate(() => ({
  hidden: document.hidden,
  clock: document.getElementById("clock").textContent,
  frame: window.__gemlikRenderInfo().render.frame,
}));
const visibility = (page, hidden) =>
  until(() => page.evaluate((value) => document.hidden === value, hidden));
const advance = (page, before) =>
  until(() => page.evaluate(({ clock, frame }) =>
    document.getElementById("clock").textContent !== clock &&
    window.__gemlikRenderInfo().render.frame > frame, before));
const cyclePressed = (page) =>
  page.evaluate(() => document.getElementById("cycle").getAttribute("aria-pressed"));

async function checkVisibility(page, targetId, send) {
  await page.activate();
  await visibility(page, false);
  await page.click("#cycle");
  assert.equal(await cyclePressed(page), "true");
  const initial = await snapshot(page);
  assert.ok(Number.isFinite(initial.frame), "renderer frame counter available");
  await advance(page, initial);
  console.log("Before switching tabs", { initial, active: await snapshot(page) });

  const { targetId: second } = await send("Target.createTarget", { url: "about:blank" });
  const { windowId } = await send("Browser.getWindowForTarget", { targetId });
  assert.equal((await send("Browser.getWindowForTarget", { targetId: second })).windowId,
    windowId, "tabs share one Chrome window");
  await send("Target.activateTarget", { targetId: second });
  await visibility(page, true);
  const hidden = await snapshot(page);
  await sleep(600);
  const background = await snapshot(page);
  console.log("While backgrounded", { hidden, background });
  assert.equal(background.hidden, true);
  assert.deepEqual(background, hidden, "background rendering and time remain paused");

  await page.activate();
  await visibility(page, false);
  await advance(page, background);
  console.log("After returning to the tab", await snapshot(page));
  await page.click("#cycle");
  assert.equal(await cyclePressed(page), "false");
}

try {
  const url = await startVite();
  const send = startChrome();
  const target = await until(async () => {
    const { targetInfos } = await send("Target.getTargets");
    return targetInfos.find(({ type, url }) => type === "page" && url === "about:blank");
  });
  const page = await attachPage(send, target.targetId);
  const navigation = await page.command("Page.navigate", { url });
  assert.equal(navigation.errorText, undefined, navigation.errorText);
  await until(() => page.evaluate(() => document.getElementById("status")?.hidden === true &&
    typeof window.__gemlikRenderInfo === "function"));
  const failures = await checkMasthead(page);
  for (const failure of failures) console.error(failure);
  await checkVisibility(page, target.targetId, send);
  assert.equal(failures.length, 0, "masthead checks failed");
  console.log("PASS: masthead fits in EN and TR, and the active day cycle suspends and resumes on a real tab switch");
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await cleanup();
  clearTimeout(deadline);
}
