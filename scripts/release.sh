#!/bin/bash
# Release build: universal (Apple silicon + Intel) TeleProm.app, ad hoc signed,
# packed into dist/TeleProm-<version>.dmg ready to attach to a GitHub Release.
# The disk image opens a Finder window with the app, the Applications folder
# and an arrow: installing is dragging one onto the other.
#
# It also writes dist/appcast.xml, the feed the installed copies read to update
# themselves (Sparkle). BOTH files go into the GitHub Release, under the tag v<version>:
# the apps ask for releases/latest/download/appcast.xml, so the feed and the disk image
# it points to are published in the same step and can never disagree.
# The feed carries the EdDSA signature of the disk image. The private key lives in the
# login keychain of the Mac that publishes (never in this repository); its public half
# is SUPublicEDKey in src/Info.plist.
#
# Before running it: bump CFBundleShortVersionString AND CFBundleVersion in src/Info.plist
# (Sparkle compares CFBundleVersion: it must grow with every release) and give the
# version its own "## <version>" section in CHANGELOG.md (they are the update notes).
# Usage: scripts/release.sh            (version is read from src/Info.plist)
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" src/Info.plist)
BUILD=$(/usr/libexec/PlistBuddy -c "Print :CFBundleVersion" src/Info.plist)
REPO_URL="https://github.com/jpcpamies/teleprom"
# Where the disk image will be downloaded from. Only a local test of the updater changes it.
DOWNLOAD_BASE="${TELEPROM_DOWNLOAD_BASE:-$REPO_URL/releases/download/v$VERSION}"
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

# Fail now, not after the whole build, if the update could not be signed or described.
if ! grep -q "^## $VERSION\( \|\$\)" CHANGELOG.md; then
  echo "error: CHANGELOG.md has no '## $VERSION' section (it becomes the update notes)" >&2
  exit 1
fi
PUBLIC_KEY=$(/usr/libexec/PlistBuddy -c "Print :SUPublicEDKey" src/Info.plist)
if [ "$("$SPARKLE_DIR/bin/generate_keys" -p 2>/dev/null)" != "$PUBLIC_KEY" ]; then
  echo "error: the Sparkle private key in this Mac's keychain is missing or is not the pair of SUPublicEDKey." >&2
  echo "       Updates signed with another key are rejected by every installed copy." >&2
  exit 1
fi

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

# The appcast: this version, its notes and the signature of the disk image.
SIGNATURE=$("$SPARKLE_DIR/bin/sign_update" -p "$DMG")
"$SPARKLE_DIR/bin/sign_update" --verify "$DMG" "$SIGNATURE"
python3 scripts/appcast.py --version "$VERSION" --build "$BUILD" --min-os "$MIN_OS" --repo "$REPO_URL" \
  --url "$DOWNLOAD_BASE/TeleProm-$VERSION.dmg" --length "$(stat -f %z "$DMG")" --signature "$SIGNATURE" \
  --changelog CHANGELOG.md --out dist/appcast.xml

echo "Ready: $DMG"
echo "       dist/appcast.xml"
echo "Publish both in the GitHub Release v$VERSION."
