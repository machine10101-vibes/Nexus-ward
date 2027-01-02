import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash, sign, verify, X509Certificate } from "node:crypto";
import { join } from "node:path";

const write = process.argv.includes("--sign");
const dir = new URL("../public/downloads/", import.meta.url);
const read = (path) => readFileSync(new URL(path, import.meta.url));
// Android won't install an update signed by a different publisher. Catch a
// mismatched signing backup before a release reaches existing installations.
function verifyAndroid(apk) {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  let signer = process.env.BUILD_TOOLS && join(process.env.BUILD_TOOLS, "apksigner");
  if (!signer && sdk) {
    const tools = join(sdk, "build-tools");
    signer = readdirSync(tools)
      .filter(v => /^\d+\.\d+\.\d+$/.test(v))
      .sort((a,b) => b.localeCompare(a, "en", {numeric:true}))
      .map(v => join(tools, v, "apksigner")).find(p => existsSync(p));
  }
  if (!signer) {
    if (process.env.GITHUB_ACTIONS === "true" || write)
      throw Error("Android build tools required for publishing");
    return;
  }
  // SDK 35 and 37 label the same V3 signer differently. Verify the actual
  // certificate so the display format cannot break a release.
  const report = execFileSync(signer, ["verify", "--print-certs-pem", fileURLToPath(apk)], {encoding:"utf8"});
  const certs = report.match(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g) ?? [];
  const expected = "b3c593d6593f7809c40c8df0c1f4b501638fc8f4bdf215ded9b4142ac5f3f55f";
  if (certs.length !== 1 ||
      new X509Certificate(certs[0]).fingerprint256.replaceAll(":", "").toLowerCase() !== expected)
    throw Error("Unexpected Nexus Ward Android signing certificate");
}
verifyAndroid(new URL("Nexus-Ward.apk", dir));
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
