#!/bin/bash
# Release build: universal (Apple silicon + Intel) TeleProm.app, ad hoc signed,
# zipped into dist/TeleProm-<version>.zip ready to attach to a GitHub Release.
# Usage: scripts/release.sh            (version is read from src/Info.plist)
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" src/Info.plist)
MIN_OS=$(/usr/libexec/PlistBuddy -c "Print :LSMinimumSystemVersion" src/Info.plist)
APP="dist/TeleProm.app"
ZIP="dist/TeleProm-$VERSION.zip"
rm -rf dist && mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
for arch in arm64 x86_64; do
  swiftc -swift-version 5 -O -target "$arch-apple-macos$MIN_OS" src/main.swift -o "$TMP/TeleProm-$arch"
done
lipo -create "$TMP/TeleProm-arm64" "$TMP/TeleProm-x86_64" -output "$APP/Contents/MacOS/TeleProm"
cp src/Info.plist "$APP/Contents/"

cp -R src/web "$APP/Contents/Resources/web"
cp -R src/skills "$APP/Contents/Resources/skills"
find "$APP" -name .DS_Store -delete

mkdir "$TMP/AppIcon.iconset"
swiftc -swift-version 5 src/icon.swift -o "$TMP/icon"
"$TMP/icon" "$TMP/AppIcon.iconset"
iconutil -c icns "$TMP/AppIcon.iconset" -o "$APP/Contents/Resources/AppIcon.icns"

# Ad hoc signature: no personal certificate inside the download.
# Without an Apple Developer ID + notarization, Gatekeeper asks the user to approve it once.
codesign --force --sign - "$APP"
codesign --verify --strict "$APP"

ditto -c -k --keepParent "$APP" "$ZIP"
shasum -a 256 "$ZIP" | tee "$ZIP.sha256"
echo "Ready: $ZIP"
