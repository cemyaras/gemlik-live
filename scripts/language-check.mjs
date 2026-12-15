import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { browserLanguage, initialLanguage, rememberLanguage } from "../src/language.ts";
import { osmObjectUrl } from "../src/osm-link.ts";
import { DATA_DIALOG_FORMAT, DATA_DIALOG_TEXT } from "../src/data-dialog-text.ts";
import { UI_FORMAT, UI_TEXT } from "../src/ui-text.ts";

test("HTML keys resolve to text in both languages", () => {
  const html = ["../index.html", "../src/data-dialog.html"].map((path) =>
    readFileSync(new URL(path, import.meta.url), "utf8")).join("\n");
  const keys = [...html.matchAll(/\bdata-(?:text|label|title|description)="([^"]+)"/g)];
  assert.ok(keys.length > 0);
  assert.deepEqual(Object.keys(UI_TEXT.en).sort(), Object.keys(UI_TEXT.tr).sort());
  for (const [, key] of keys) {
    for (const language of ["en", "tr"]) {
      assert.ok((UI_TEXT[language][key] ?? DATA_DIALOG_TEXT[language][key])?.trim(), `${language}: ${key}`);
    }
  }
  assert.deepEqual(Object.keys(UI_FORMAT.en).sort(), Object.keys(UI_FORMAT.tr).sort());
  assert.deepEqual(Object.keys(DATA_DIALOG_TEXT.en).sort(), Object.keys(DATA_DIALOG_TEXT.tr).sort());
  assert.deepEqual(Object.keys(DATA_DIALOG_FORMAT.en).sort(), Object.keys(DATA_DIALOG_FORMAT.tr).sort());
});

test("Turkish browser language variants use Turkish, other locales use English", () => {
  for (const locale of ["tr", "tr-TR", "tr-CY", "TR-tr"]) {
    assert.equal(browserLanguage(locale), "tr");
  }
  for (const locale of ["en", "en-US", "de", ""]) {
    assert.equal(browserLanguage(locale), "en");
  }
});

test("explicit selection persists and invalid or blocked storage falls back", (t) => {
  let stored = null;
  let blocked = false;
  t.mock.method(globalThis, "navigator", () => ({ language: "tr-TR" }), { getter: true });
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      get localStorage() {
        if (blocked) throw new Error("storage blocked");
        return {
          getItem: () => stored,
          setItem: (_, value) => { stored = value; },
        };
      },
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "window", original);
    else delete globalThis.window;
  });
  assert.equal(initialLanguage(), "tr");
  rememberLanguage("en");
  assert.equal(initialLanguage(), "en");
  rememberLanguage("tr");
  assert.equal(initialLanguage(), "tr");
  stored = "invalid";
  assert.equal(initialLanguage(), "tr");
  blocked = true;
  assert.doesNotThrow(() => rememberLanguage("en"));
  assert.equal(initialLanguage(), "tr");
});

test("OSM links resolve split footprints and exclude other providers", () => {
  assert.equal(osmObjectUrl("OpenStreetMap", "w42/1"), "https://www.openstreetmap.org/way/42");
  assert.equal(osmObjectUrl("OpenStreetMap", "r42"), "https://www.openstreetmap.org/relation/42");
  assert.equal(osmObjectUrl("OpenStreetMap", "n42"), "https://www.openstreetmap.org/node/42");
  assert.equal(osmObjectUrl("Overture Maps", "w42"), undefined);
  assert.equal(osmObjectUrl("OpenStreetMap", "w42/../"), undefined);
});
