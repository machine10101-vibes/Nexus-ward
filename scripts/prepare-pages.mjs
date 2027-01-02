#!/usr/bin/env node
/**
 * Finish a GitHub Pages folder after `vite build` in SPA mode:
 * rewrite Start's `/./assets` script URLs to relative `./assets`, then
 * copy the shell to 404.html so unknown paths still load the game.
 */
import { createHash } from "node:crypto";
import { readdirSync, copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(process.cwd(), "dist", "client");
const index = join(root, "index.html");
if (!existsSync(index)) {
  console.error("[pages] dist/client/index.html is missing");
  process.exit(1);
}
// The router's bootstrap data spells the "/" in route ids as NUL. Deleting it
// breaks hydration (React error #418), so write the character an HTML parser
// would turn it into, which the router reads back as "/".
const html = readFileSync(index, "utf8").replaceAll("/./", "./").replaceAll("\0", "\uFFFD");
writeFileSync(index, html);
copyFileSync(index, join(root, "404.html"));
console.log("[pages] rewrote asset URLs and wrote dist/client/404.html");

// Keep build for v1 clients. The sequence prevents an older CDN response
// from rolling back a newer game. Hash the final, rewritten HTML.
const build = process.env.GITHUB_SHA || "local";
const run = Number(process.env.GITHUB_RUN_NUMBER || 0);
const files = {};
const chunks = existsSync(join(root, "assets")) ? readdirSync(join(root, "assets"))
  .filter(n => /[.](js|css)$/.test(n)).sort().map(n => "assets/" + n) : [];
for (const path of ["index.html", ...chunks]) {
  files[path] = "sha256-" + createHash("sha256").update(readFileSync(join(root, path))).digest("base64");
}
writeFileSync(join(root, "build.json"), JSON.stringify({ build, run, files }) + "\n");

const downloads = join(root, "downloads");
if (process.env.GITHUB_PAGES === "1" || existsSync(downloads)) {
  let guide = readFileSync(new URL("../native/downloads.html", import.meta.url), "utf8");
  for (const [platform, ext] of [["android", "apk"], ["windows", "exe"]]) {
    const data = readFileSync(join(downloads, "Nexus-Ward." + ext));
    const hash = createHash("sha256").update(data).digest("hex");
    const info = JSON.parse(readFileSync(join(downloads, platform + ".json")));
    if (info.sha256 !== hash) throw Error("Damaged Pages download: " + platform);
    const size = data.length < 1048576 ? Math.ceil(data.length / 1024) + " KiB" :
      (data.length / 1048576).toFixed(2) + " MiB";
    guide = guide.replaceAll("{{" + ext + "Hash}}", hash)
      .replaceAll("{{" + ext + "Size}}", size);
  }
  writeFileSync(join(downloads, "index.html"), guide);
}
