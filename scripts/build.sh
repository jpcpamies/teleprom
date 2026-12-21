#!/bin/bash
# Development build: compiles TeleProm.app for this Mac and installs it in /Applications.
# For a downloadable build, use scripts/release.sh.
# Usage: scripts/build.sh [--no-install]
set -euo pipefail
cd "$(dirname "$0")/.."

# The staging folder ends in .noindex so Spotlight and Launchpad never list this copy
# as a second TeleProm next to the one in /Applications.
APP="build/stage.noindex/TeleProm.app"
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
rm -rf build && mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

# Sparkle, the updater: downloaded once into .sparkle/ (see scripts/sparkle.sh).
source scripts/sparkle.sh
sparkle_fetch

# Same macOS floor as the release build, so an API newer than it fails here too.
MIN_OS=$(/usr/libexec/PlistBuddy -c "Print :LSMinimumSystemVersion" src/Info.plist)
swiftc -swift-version 5 -O -target "$(uname -m)-apple-macos$MIN_OS" "${SPARKLE_SWIFT_FLAGS[@]}" src/main.swift -o "$APP/Contents/MacOS/TeleProm"
cp src/Info.plist "$APP/Contents/"

# The whole interface is a local web app shown in a WKWebView; the skills are
# the downloadable instructions for writing scripts with an AI assistant.
cp -R src/web "$APP/Contents/Resources/web"
cp -R src/skills "$APP/Contents/Resources/skills"
find "$APP" -name .DS_Store -delete

# Icon (Jordi's icon style: white tile, lilac→blue shape, glass details; see icon.swift)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
mkdir "$TMP/AppIcon.iconset"
swiftc -swift-version 5 src/icon.swift -o "$TMP/icon"
"$TMP/icon" "$TMP/AppIcon.iconset"
iconutil -c icns "$TMP/AppIcon.iconset" -o "$APP/Contents/Resources/AppIcon.icns"

# Sign with the local self-signed identity (login keychain) so the signature's
# designated requirement stays the same across rebuilds, and macOS keeps the
# microphone and speech-recognition permissions. Falls back to ad hoc.
IDENTITY="Jordi Local Code Signing"
if ! security find-identity -p codesigning | grep -q "\"$IDENTITY\""; then
  echo "warning: '$IDENTITY' not found, signing ad-hoc" >&2
  IDENTITY=-
fi
sparkle_embed "$APP" "$IDENTITY"
codesign --force --sign "$IDENTITY" "$APP"
codesign --verify --deep --strict "$APP"

if [ "${1:-}" = "--no-install" ]; then
  echo "Built: $APP"
  exit 0
fi
rm -rf "/Applications/TeleProm.app"
cp -R "$APP" /Applications/
touch "/Applications/TeleProm.app"
"$LSREGISTER" -f "/Applications/TeleProm.app"
# Only the installed copy may stay known to macOS.
"$LSREGISTER" -u "$PWD/$APP" >/dev/null 2>&1 || true
rm -rf build/stage.noindex
echo "Installed: /Applications/TeleProm.app"
