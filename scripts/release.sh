#!/bin/bash
# Release build: universal (Apple silicon + Intel) TeleProm.app, ad hoc signed,
# packed into dist/TeleProm-<version>.dmg ready to attach to a GitHub Release.
# The disk image opens a Finder window with the app, the Applications folder
# and an arrow: installing is dragging one onto the other.
# Usage: scripts/release.sh            (version is read from src/Info.plist)
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" src/Info.plist)
MIN_OS=$(/usr/libexec/PlistBuddy -c "Print :LSMinimumSystemVersion" src/Info.plist)
# The staging folder ends in .noindex so Spotlight and Launchpad never list this copy
# as a second TeleProm; it is unregistered and deleted once the disk image exists.
APP="dist/stage.noindex/TeleProm.app"
DMG="dist/TeleProm-$VERSION.dmg"
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
rm -rf dist && mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

# Sparkle, the updater: downloaded once into .sparkle/ (see scripts/sparkle.sh).
source scripts/sparkle.sh
sparkle_fetch

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
for arch in arm64 x86_64; do
  swiftc -swift-version 5 -O -target "$arch-apple-macos$MIN_OS" "${SPARKLE_SWIFT_FLAGS[@]}" src/main.swift -o "$TMP/TeleProm-$arch"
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
sparkle_embed "$APP" -
codesign --force --sign - "$APP"
codesign --verify --deep --strict "$APP"

# Disk image with the drag-to-Applications window (layout in scripts/dmg-settings.py).
# dmgbuild writes the Finder layout itself, so no Finder automation is needed.
VENV=".dmgbuild"
if [ ! -x "$VENV/bin/dmgbuild" ]; then
  python3 -m venv "$VENV"
  "$VENV/bin/pip" install --quiet dmgbuild
fi
# The guide past the first-launch notice travels in the image, next to the app.
cp src/dmg-guide.html "$TMP/Primeros pasos.html"
swiftc -swift-version 5 src/dmg-background.swift -o "$TMP/dmg-background"
"$TMP/dmg-background" "$TMP/bg.png" 1
"$TMP/dmg-background" "$TMP/bg@2x.png" 2
tiffutil -cathidpicheck "$TMP/bg.png" "$TMP/bg@2x.png" -out "$TMP/background.tiff" 2>/dev/null
"$VENV/bin/dmgbuild" -s scripts/dmg-settings.py -D app="$APP" -D guide="$TMP/Primeros pasos.html" -D background="$TMP/background.tiff" "TeleProm" "$DMG"

"$LSREGISTER" -u "$PWD/$APP" >/dev/null 2>&1 || true
rm -rf dist/stage.noindex

shasum -a 256 "$DMG" | tee "$DMG.sha256"
echo "Ready: $DMG"
