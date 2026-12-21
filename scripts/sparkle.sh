# Sparkle (https://sparkle-project.org): the framework that looks for a new version,
# downloads it, replaces the app and opens it again.
# Sourced by build.sh and release.sh; not meant to be run on its own.
#
# The 2.9 series is the last one that runs on macOS 10.15: Sparkle 2.10 needs macOS 12.
# The download is the official release archive, checked against its SHA-256.
SPARKLE_VERSION=2.9.6
SPARKLE_SHA256=52bf9e88cdd972fc0c81501377a880e90d47031bd8ca5462488f843e2609e192
SPARKLE_DIR=".sparkle/$SPARKLE_VERSION"
# What swiftc needs to compile and link against the framework inside the app.
SPARKLE_SWIFT_FLAGS=(-F "$SPARKLE_DIR" -framework Sparkle -Xlinker -rpath -Xlinker @executable_path/../Frameworks)

# Downloads Sparkle into .sparkle/ (outside git) the first time.
sparkle_fetch() {
  [ -d "$SPARKLE_DIR/Sparkle.framework" ] && return
  local archive=".sparkle/Sparkle-$SPARKLE_VERSION.tar.xz"
  mkdir -p .sparkle
  curl -fsSL -o "$archive" "https://github.com/sparkle-project/Sparkle/releases/download/$SPARKLE_VERSION/Sparkle-$SPARKLE_VERSION.tar.xz"
  echo "$SPARKLE_SHA256  $archive" | shasum -a 256 -c - >/dev/null
  rm -rf "$SPARKLE_DIR.tmp" && mkdir "$SPARKLE_DIR.tmp"
  tar -xJf "$archive" -C "$SPARKLE_DIR.tmp"
  mv "$SPARKLE_DIR.tmp" "$SPARKLE_DIR"
}

# Puts the framework in <app>/Contents/Frameworks and signs it from the inside out:
# Sparkle's two helpers first, then the framework. The caller signs the app afterwards.
# Usage: sparkle_embed <app> <signing identity, or - for ad hoc>
sparkle_embed() {
  local app="$1" identity="$2"
  local fw="$app/Contents/Frameworks/Sparkle.framework"
  mkdir -p "$app/Contents/Frameworks"
  cp -R "$SPARKLE_DIR/Sparkle.framework" "$app/Contents/Frameworks/"
  # Not needed inside an app: the XPC services are only for sandboxed apps (TeleProm is not),
  # and headers and module maps are only for compiling.
  local extra
  for extra in XPCServices Headers PrivateHeaders Modules; do
    rm -rf "$fw/Versions/B/$extra" "$fw/$extra"
  done
  codesign --force --sign "$identity" "$fw/Versions/B/Autoupdate"
  codesign --force --sign "$identity" "$fw/Versions/B/Updater.app"
  codesign --force --sign "$identity" "$fw"
}
