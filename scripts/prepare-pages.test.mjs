import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./prepare-pages.mjs", import.meta.url));

test("prepare-pages keeps the slashes in hydration match ids", () => {
  const root = mkdtempSync(join(tmpdir(), "pages-"));
  try {
    const client = join(root, "dist", "client");
    mkdirSync(client, { recursive: true });
    writeFileSync(join(client, "index.html"), '<script src="/./assets/a.js"></script><script>i:"__root__\0"</script>');
    execFileSync(process.execPath, [script], { cwd: root, stdio: "ignore", env: { ...process.env, GITHUB_PAGES: "0" } });
    const html = readFileSync(join(client, "index.html"), "utf8");
    assert.equal(html, '<script src="./assets/a.js"></script><script>i:"__root__\uFFFD"</script>');
    assert.equal(readFileSync(join(client, "404.html"), "utf8"), html);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Pages fingerprints the finished app and rejects incomplete downloads", () => {
  const root = mkdtempSync(join(tmpdir(), "pages-downloads-"));
  const client = join(root, "dist", "client");
  const dir = join(client, "downloads");
  const hash = (bytes, encoding) => createHash("sha256").update(bytes).digest(encoding);
  const build = "a".repeat(40);
  const prepare = () => execFileSync(process.execPath, [script], {
    cwd: root, stdio: "pipe",
    env: { ...process.env, GITHUB_PAGES: "1", GITHUB_SHA: build, GITHUB_RUN_NUMBER: "41" },
  });
  try {
    mkdirSync(dir, {recursive:true});
    mkdirSync(join(client, "assets"));
    writeFileSync(join(client, "index.html"), '<script src="/./assets/a.js"></script>');
    writeFileSync(join(client, "assets/a.js"), "main");
    writeFileSync(join(client, "assets/game.css"), "body{}");
    for (const [platform, ext] of [["android", "apk"], ["windows", "exe"]]) {
      writeFileSync(join(dir, "Nexus-Ward." + ext), ext);
      writeFileSync(join(dir, platform + ".json"), JSON.stringify({sha256: hash(ext, "hex")}));
    }
    prepare();
    const manifest = JSON.parse(readFileSync(join(client, "build.json")));
    assert.equal(manifest.build, build);
    assert.equal(manifest.run, 41);
    assert.deepEqual(Object.keys(manifest.files), ["index.html", "assets/a.js", "assets/game.css"]);
    for (const [name, digest] of Object.entries(manifest.files))
      assert.equal(digest, "sha256-" + hash(readFileSync(join(client, name)), "base64"));
    const guide = readFileSync(join(dir, "index.html"), "utf8");
    assert.ok(!guide.includes("{{"));
    for (const ext of ["apk", "exe"]) {
      assert.ok(guide.includes("Nexus-Ward." + ext + "?v=" + hash(ext, "hex")));
      writeFileSync(join(dir, "Nexus-Ward." + ext), "truncated");
      assert.throws(prepare, /Damaged Pages download/);
      writeFileSync(join(dir, "Nexus-Ward." + ext), ext);
    }
  } finally {
    rmSync(root, {recursive:true, force:true});
  }
});
