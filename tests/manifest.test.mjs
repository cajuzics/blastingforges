import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = p => readFileSync(join(root, p), "utf8");
const manifest = JSON.parse(read("system.json"));

/** Flatten nested i18n objects into dotted keys. */
function keys(obj, prefix = "") {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]);
}

function walk(dir) {
  return readdirSync(join(root, dir)).flatMap(f => {
    const p = join(dir, f);
    return statSync(join(root, p)).isDirectory() ? walk(p) : [p];
  });
}

test("manifest references files that exist", () => {
  for (const f of [...manifest.esmodules, ...manifest.styles, ...manifest.languages.map(l => l.path)]) {
    assert.ok(existsSync(join(root, f)), `missing ${f}`);
  }
});

test("every language file has the same keys as English", () => {
  const en = new Set(keys(JSON.parse(read("lang/en.json"))));
  for (const { path } of manifest.languages) {
    const other = new Set(keys(JSON.parse(read(path))));
    const missing = [...en].filter(k => !other.has(k));
    const extra = [...other].filter(k => !en.has(k));
    assert.deepEqual({ missing, extra }, { missing: [], extra: [] }, path);
  }
});

test("every document type has a label", () => {
  const en = JSON.parse(read("lang/en.json"));
  for (const [docName, types] of Object.entries(manifest.documentTypes)) {
    for (const type of Object.keys(types)) {
      assert.ok(en.TYPES[docName]?.[type], `TYPES.${docName}.${type}`);
    }
  }
});

test("literal BLASTING.* keys used in templates and code exist", () => {
  const en = new Set(keys(JSON.parse(read("lang/en.json"))));
  const files = [...walk("templates"), ...walk("module")];
  const missing = [];
  for (const f of files) {
    for (const [, key] of read(f).matchAll(/["'](BLASTING\.[A-Za-z0-9_.]+?)["']/g)) {
      if (key.endsWith(".")) continue; // dynamic prefix, e.g. concat "BLASTING.Personality." key
      if (!en.has(key) && ![...en].some(k => k.startsWith(`${key}.`))) missing.push(`${f}: ${key}`);
    }
  }
  assert.deepEqual(missing, []);
});

test("tab ids have labels", () => {
  const en = JSON.parse(read("lang/en.json"));
  for (const id of ["main", "crew", "lab", "growth", "backpack"]) assert.ok(en.BLASTING.Tabs[id]);
});
