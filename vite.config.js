import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";

function collectRelativeFiles(rootDir, subDir, filter = () => true) {
  const dir = path.join(rootDir, subDir);
  if (!fs.existsSync(dir)) return [];
  const results = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && filter(entry.name, fullPath)) {
        results.push(path.relative(rootDir, fullPath).split(path.sep).join("/"));
      }
    }
  };
  walk(dir);
  return results.sort();
}

function moushroomServiceWorkerPlugin() {
  return {
    name: "moushroom-service-worker",
    apply: "build",
    writeBundle(options) {
      const outDir = options.dir ? path.resolve(options.dir) : path.resolve("dist");
      const swPath = path.join(outDir, "sw.js");
      if (!fs.existsSync(swPath)) return;

      const assetFiles = collectRelativeFiles(outDir, "assets");
      const iconFiles = collectRelativeFiles(outDir, "icons");
      const standardFontFiles = collectRelativeFiles(
        outDir,
        "pdfjs/standard_fonts",
        (name) => !name.startsWith("LICENSE"),
      );
      const cmapFiles = collectRelativeFiles(
        outDir,
        "pdfjs/cmaps",
        (name) => name.endsWith(".bcmap"),
      );

      const precachePaths = [...new Set([
        "index.html",
        "manifest.webmanifest",
        "manifest.webmanifest?v=4",
        "icons/icon-192.png?v=4",
        "icons/icon-512.png?v=4",
        "icons/maskable-512.png?v=4",
        "icons/apple-touch-icon.png?v=4",
        ...assetFiles,
        ...iconFiles,
        ...standardFontFiles,
      ])];

      const swTemplate = fs.readFileSync(swPath, "utf8");
      const indexHtmlPath = path.join(outDir, "index.html");
      const indexHtml = fs.existsSync(indexHtmlPath) ? fs.readFileSync(indexHtmlPath, "utf8") : "";
      const hash = crypto
        .createHash("sha256")
        .update(indexHtml)
        .update(assetFiles.join("\n"))
        .update(swTemplate)
        .digest("hex")
        .slice(0, 10);

      const output = swTemplate
        .replace('"__MOUSHROOM_CACHE__"', JSON.stringify(`moushroom-shell-${hash}`))
        .replace(/\/\*\s*__MOUSHROOM_PRECACHE__\s*\*\/\s*\[[\s\S]*?\]/, JSON.stringify(precachePaths, null, 2))
        .replace(/\/\*\s*__MOUSHROOM_CMAPS__\s*\*\/\s*\[\s*\]/, JSON.stringify(cmapFiles, null, 2));

      fs.writeFileSync(swPath, output, "utf8");
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [moushroomServiceWorkerPlugin()],
});
