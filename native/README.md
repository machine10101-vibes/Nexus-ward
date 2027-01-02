# Nexus Ward launchers

The [title screen](https://machine10101-vibes.github.io/Nexus-ward/) offers a signed Android APK (Android 9+, current Android System WebView, OpenGL ES 3) and a portable x64 Windows executable (Edge WebView2). Both use the online game and require internet. Each uses its own local save profile. The Windows executable has no Authenticode certificate.

The [download page](https://machine10101-vibes.github.io/Nexus-ward/downloads/) works without JavaScript or a working GPU. The Pages build generates file sizes, SHA-256 values and versioned links from the actual published downloads.

## Game releases

Merging the game into main publishes the new game and build.json through Pages. The clients open a fresh URL on launch. While the game is running, a release check can reload only at the visible title screen. At the title, automatic checks run on entry, every 90 seconds and on reconnect or foregrounding. The check validates the next HTML, JavaScript and CSS against the new manifest before navigating. Leaving the title cancels a pending download. A failed check retries without discarding the running game. Keep the Pages workflow run number increasing across releases. Set GITHUB_SHA and GITHUB_RUN_NUMBER to simulate successive builds locally.

No launcher rebuild or signing key is needed for a game-only change.

## Launcher releases

Use the original private signing backup in a restricted directory outside this repository. Never publish the backup or place its contents under public. KEY_DIR must point to the directory containing nexus-ward.p12, apk-password.txt and windows-release.pem. The Windows public verification key is embedded from windows/release.pub. Keep that key stable for installed launchers.

Run from the repository root with Node 22, Bash and zip. For Android use a JDK, platform 35 and Android build tools 35. Set ANDROID_JAR to the absolute path of android.jar and BUILD_TOOLS to the absolute build tools directory. For Windows use Go 1.24.4 with the Go binary directory on PATH.

1. Increment Android versionCode and versionName in android/AndroidManifest.xml when changing the APK. For a Windows release increment build in windows/updates.go and the version in windows/app.manifest.
2. Rebuild only the affected platforms. Android uses `bash native/android/build.sh`. Windows uses `go install github.com/akavel/rsrc@v0.10.2`, `(cd native/windows && go test ./...)` and `bash native/windows/build.sh`.
3. With KEY_DIR and BUILD_TOOLS exported, run `node native/release.mjs --sign` and then `node native/release.mjs`. Verify the APK certificate with apksigner. The original SHA-256 fingerprint is `b3c593d6593f7809c40c8df0c1f4b501638fc8f4bdf215ded9b4142ac5f3f55f`.
4. Test on target devices with an older installed build. Publish the changed sources, binaries and JSON under public/downloads together. Pages validates both file hashes, the original APK signing certificate using the Android SDK on the runner, and the Windows update signature on every build.

Android checks at startup and resume. Before offering the system installer at the title screen, it verifies the new APK's size limit, hash, version, package and signing identity. The user must approve installation. Windows checks on launch and stages newer, signed builds under LocalAppData/NexusWard. The original EXE verifies and starts the staged version on subsequent launches. Do not delete the original EXE. See [Windows distribution notices](../public/downloads/NOTICE.txt).
