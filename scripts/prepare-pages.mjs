#!/usr/bin/env node
/**
 * Finish a GitHub Pages folder after `vite build` in SPA mode:
 * rewrite Start's `/./assets` script URLs to relative `./assets`, then
 * copy the shell to 404.html so unknown paths still load the game.
 */
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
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

// The installed clients use this tiny file to notice a new Pages deployment.
writeFileSync(join(root,"build.json"), JSON.stringify({build:process.env.GITHUB_SHA || "local"})+"\n");
