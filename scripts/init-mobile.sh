#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

echo "==> [VPet-GPT Mobile] Building frontend PWA/Mobile bundle..."
npm run build

if [[ -n "${ANDROID_HOME:-}" || -d "$HOME/Library/Android/sdk" || -d "$HOME/Android/Sdk" ]]; then
  export ANDROID_HOME="${ANDROID_HOME:-$( [[ -d "$HOME/Library/Android/sdk" ]] && echo "$HOME/Library/Android/sdk" || echo "$HOME/Android/Sdk" )}"
  echo "==> Initializing Tauri v2 Android project (ANDROID_HOME=$ANDROID_HOME)..."
  npx tauri android init --ci
  if [[ -f src-tauri/gen/android/app/build.gradle.kts ]]; then
    python3 -c '
from pathlib import Path
p = Path("src-tauri/gen/android/app/build.gradle.kts")
p.write_text(p.read_text().replace("[\"usesCleartextTraffic\"] = \"false\"", "[\"usesCleartextTraffic\"] = \"true\""))
'
  fi
  echo "    Android project ready at src-tauri/gen/android"
else
  echo "==> Skipping local Android init (ANDROID_HOME not detected; GitHub Actions builds signed .apk automatically)."
fi

if [[ "$(uname -s)" == "Darwin" && -d "/Applications/Xcode.app" ]]; then
  echo "==> Initializing Tauri v2 iOS project..."
  npx tauri ios init --ci
  echo "    iOS Xcode project ready at src-tauri/gen/apple"
else
  echo "==> Skipping local iOS init (full Xcode.app not installed locally; GitHub Actions macOS runner builds .ipa automatically)."
fi
