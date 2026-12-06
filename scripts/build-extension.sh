#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
EXT_DIR="$ROOT_DIR/extension"
DIST_DIR="$ROOT_DIR/dist"

# 1. Ensure PNG icons exist
if [ ! -f "$EXT_DIR/icons/icon128.png" ]; then
  echo "Generating PNG icons..."
  python3 "$ROOT_DIR/scripts/generate_icons.py"
fi

rm -rf "$DIST_DIR"
mkdir -p "$DIST_DIR"

VERSION="$(node -e "console.log(require('$EXT_DIR/manifest.json').version)")"

build_target() {
  local TARGET="$1"
  local STAGE="$DIST_DIR/stage-$TARGET"
  local ZIP_FILE="$DIST_DIR/commentlens-$TARGET-v$VERSION.zip"

  mkdir -p "$STAGE"
  cp -R "$EXT_DIR"/* "$STAGE/"

  # Remove local-only secrets and junk files
  rm -f "$STAGE/secrets.js" "$STAGE/.DS_Store" "$STAGE"/*.zip "$STAGE"/*.map

  # Strip <script src="secrets.js"></script> from packaged HTML files
  for html_file in "$STAGE"/*.html; do
    [ -f "$html_file" ] || continue
    node -e '
      const fs = require("fs");
      const p = process.argv[1];
      const cleaned = fs.readFileSync(p, "utf8").replace(/\s*<script[^>]+src=["\x27]secrets\.js["\x27][^>]*><\/script>\s*/gi, "\n");
      fs.writeFileSync(p, cleaned);
    ' "$html_file"
  done

  # Normalize manifest.json per browser store
  node -e '
    const fs = require("fs");
    const target = process.argv[1];
    const manifestPath = process.argv[2];
    const m = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

    m.icons = {
      "16": "icons/icon16.png",
      "48": "icons/icon48.png",
      "128": "icons/icon128.png"
    };
    if (m.action) {
      m.action.default_icon = {
        "16": "icons/icon16.png",
        "48": "icons/icon48.png",
        "128": "icons/icon128.png"
      };
    }

    // Validate host_permissions have no mid-domain wildcards
    for (const pat of m.host_permissions || []) {
      const host = pat.replace(/^https?:\/\//, "").split("/")[0];
      if (host.includes("*") && !host.startsWith("*.")) {
        throw new Error(`Invalid host_permission wildcard for store submission: ${pat}`);
      }
    }

    if (target === "chrome") {
      delete m.browser_specific_settings;
    } else if (target === "firefox") {
      m.browser_specific_settings = m.browser_specific_settings || {};
      m.browser_specific_settings.gecko = {
        id: "commentlens@abhishek2775.dev",
        strict_min_version: "109.0",
        ...(m.browser_specific_settings.gecko || {})
      };
    }

    fs.writeFileSync(manifestPath, JSON.stringify(m, null, 2) + "\n");
  ' "$TARGET" "$STAGE/manifest.json"

  python3 -c '
    import os, sys, zipfile
    stage, out_zip = sys.argv[1], sys.argv[2]
    with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as zf:
        for root, _, files in os.walk(stage):
            for f in files:
                full = os.path.join(root, f)
                zf.write(full, os.path.relpath(full, stage))
    ' "$STAGE" "$ZIP_FILE"
  rm -rf "$STAGE"
  echo "Built: $ZIP_FILE"
}

build_target "firefox"
build_target "chrome"

echo "Done! Upload dist/commentlens-firefox-v$VERSION.zip to AMO and dist/commentlens-chrome-v$VERSION.zip to Chrome Web Store."
