#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_JAR:?}" "${BUILD_TOOLS:?}" "${KEY_DIR:?}"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp -r res "$tmp/"
mkdir -p "$tmp/res/drawable-nodpi" "$tmp/res/mipmap-xxxhdpi" "$tmp/classes" "$tmp/dex"
cp ../../public/brand/ward-mask.png "$tmp/res/drawable-nodpi/ward_foreground.png"
cp ../../public/brand/ward-192.png "$tmp/res/mipmap-xxxhdpi/ward.png"
"$BUILD_TOOLS/aapt2" compile --dir "$tmp/res" -o "$tmp/res.zip"
"$BUILD_TOOLS/aapt2" link -I "$ANDROID_JAR" --manifest AndroidManifest.xml -o "$tmp/raw.apk" "$tmp/res.zip"
if [[ -n "${ECJ:-}" ]]; then
 java -jar "$ECJ" -1.8 -proc:none -bootclasspath "$ANDROID_JAR:$BUILD_TOOLS/core-lambda-stubs.jar" -d "$tmp/classes" *.java
else
 javac -source 8 -target 8 -bootclasspath "$ANDROID_JAR:$BUILD_TOOLS/core-lambda-stubs.jar" -d "$tmp/classes" *.java
fi
"$BUILD_TOOLS/d8" --release --lib "$ANDROID_JAR" --min-api 28 --output "$tmp/dex" "$tmp"/classes/online/nexusward/game/*.class
(cd "$tmp/dex" && zip -q ../raw.apk classes.dex)
"$BUILD_TOOLS/zipalign" -f 4 "$tmp/raw.apk" "$tmp/aligned.apk"
apk=../../public/downloads/Nexus-Ward.apk
"$BUILD_TOOLS/apksigner" sign --ks "$KEY_DIR/nexus-ward.p12" --ks-pass "file:$KEY_DIR/apk-password.txt" --v4-signing-enabled false --out "$apk" "$tmp/aligned.apk"
"$BUILD_TOOLS/apksigner" verify --verbose --print-certs "$apk"
