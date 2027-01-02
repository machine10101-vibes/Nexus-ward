import { readFileSync, writeFileSync } from "node:fs";
import { createHash, sign, verify } from "node:crypto";
import { join } from "node:path";

const write = process.argv.includes("--sign");
const dir = new URL("../public/downloads/", import.meta.url);
const read = (path) => readFileSync(new URL(path, import.meta.url));
const android = Number(
  read("android/AndroidManifest.xml")
    .toString()
    .match(/android:versionCode="(\d+)"/)[1],
);
const windows = Number(
  read("windows/updates.go")
    .toString()
    .match(/const build = (\d+)/)[1],
);
for (const [os, ext, version] of [
  ["android", "apk", android],
  ["windows", "exe", windows],
]) {
  const data = readFileSync(new URL("Nexus-Ward." + ext, dir));
  const sha256 = createHash("sha256").update(data).digest("hex");
  const file = new URL(os + ".json", dir);
  const info = write ? { version, sha256 } : JSON.parse(readFileSync(file));
  if (!version || version !== info.version || sha256 !== info.sha256)
    throw Error(os + " download does not match release");
  if (os === "windows") {
    const message = Buffer.from(
      "NexusWard/Windows/amd64/" + version + "/" + sha256,
    );
    if (write)
      info.signature = sign(
        null,
        message,
        readFileSync(join(process.env.KEY_DIR, "windows-release.pem")),
      ).toString("base64");
    if (
      !verify(
        null,
        message,
        read("windows/release.pub"),
        Buffer.from(info.signature, "base64"),
      )
    )
      throw Error("Invalid Windows update signature");
  }
  if (write) writeFileSync(file, JSON.stringify(info, null, 2) + "\n");
  console.log(os, version, sha256);
}
