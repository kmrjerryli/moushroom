import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import viteConfig from "../vite.config.js";

function assertValidBuiltServiceWorker(sw) {
  assert.match(sw, /"moushroom-shell-[0-9a-f]{10}"/);
  assert.doesNotMatch(sw, /__MOUSHROOM_CACHE__|__MOUSHROOM_PRECACHE__|__MOUSHROOM_CMAPS__/);
  assert.match(sw, /assets\/pdf\.worker\.min-[^"]+\.mjs/);
  assert.match(sw, /assets\/index-[^"]+\.js/);
  assert.match(sw, /assets\/index-[^"]+\.css/);
  assert.match(sw, /pdfjs\/standard_fonts\/LiberationSans-Regular\.ttf/);
  assert.match(sw, /pdfjs\/cmaps\/[^"]+\.bcmap/);
}

test("service worker build plugin injects hashed cache name, pdf.worker, and CMaps", () => {
  const plugin = viteConfig.plugins.find((entry) => entry?.name === "moushroom-service-worker");
  assert.ok(plugin, "moushroom-service-worker plugin should be registered");

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "moushroom-sw-plugin-"));
  try {
    fs.mkdirSync(path.join(tempDir, "assets"), { recursive: true });
    fs.mkdirSync(path.join(tempDir, "icons"), { recursive: true });
    fs.mkdirSync(path.join(tempDir, "pdfjs/standard_fonts"), { recursive: true });
    fs.mkdirSync(path.join(tempDir, "pdfjs/cmaps"), { recursive: true });

    fs.copyFileSync(path.resolve("public/sw.js"), path.join(tempDir, "sw.js"));
    fs.writeFileSync(path.join(tempDir, "index.html"), "<!doctype html><html></html>");
    fs.writeFileSync(path.join(tempDir, "assets/index-abc123.js"), "");
    fs.writeFileSync(path.join(tempDir, "assets/index-abc123.css"), "");
    fs.writeFileSync(path.join(tempDir, "assets/pdf.worker.min-def456.mjs"), "");
    fs.writeFileSync(path.join(tempDir, "icons/icon.svg"), "");
    fs.writeFileSync(path.join(tempDir, "pdfjs/standard_fonts/LiberationSans-Regular.ttf"), "");
    fs.writeFileSync(path.join(tempDir, "pdfjs/standard_fonts/LICENSE_LIBERATION"), "");
    fs.writeFileSync(path.join(tempDir, "pdfjs/cmaps/Adobe-GB1-0.bcmap"), "");

    plugin.writeBundle({ dir: tempDir });
    const sw = fs.readFileSync(path.join(tempDir, "sw.js"), "utf8");
    assertValidBuiltServiceWorker(sw);
    assert.doesNotMatch(sw, /LICENSE_LIBERATION/);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("dist/sw.js (when built) contains valid precache and CMap manifests", () => {
  const distSwPath = path.resolve("dist/sw.js");
  if (!fs.existsSync(distSwPath)) return;
  const sw = fs.readFileSync(distSwPath, "utf8");
  assertValidBuiltServiceWorker(sw);
});
