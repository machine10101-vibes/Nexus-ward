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
    execFileSync(process.execPath, [script], { cwd: root, stdio: "ignore" });
    const html = readFileSync(join(client, "index.html"), "utf8");
    assert.equal(html, '<script src="./assets/a.js"></script><script>i:"__root__\uFFFD"</script>');
    assert.equal(readFileSync(join(client, "404.html"), "utf8"), html);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
