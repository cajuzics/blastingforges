import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import Handlebars from "handlebars";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function walk(dir) {
  return readdirSync(dir).flatMap(f => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

test("all Handlebars templates compile", () => {
  const templates = walk(join(root, "templates")).filter(f => f.endsWith(".hbs"));
  assert.ok(templates.length > 0);
  for (const file of templates) {
    assert.doesNotThrow(() => Handlebars.precompile(readFileSync(file, "utf8")), file);
  }
});

test("tab part templates declare their tab id", () => {
  for (const id of ["main", "crew", "lab", "growth", "backpack"]) {
    const html = readFileSync(join(root, "templates/actor/character", `${id === "backpack" ? "backpack" : id}.hbs`), "utf8");
    assert.match(html, new RegExp(`data-tab="${id}"`));
    assert.match(html, /data-group="primary"/);
  }
});
