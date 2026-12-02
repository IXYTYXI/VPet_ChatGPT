#!/usr/bin/env bash
set -euo pipefail

# Fetch default VPet character assets (0000_core) from LorisYounger/VPet (Apache-2.0)
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TARGET_MOD_DIR="$ROOT_DIR/assets/mods/0000_core"
TMP_REPO="/tmp/vpet-upstream-cache"

echo "==> Preparing LorisYounger/VPet (Apache-2.0) sparse checkout..."
if [ ! -d "$TMP_REPO/.git" ]; then
  git clone --depth 1 --filter=blob:none --sparse https://github.com/LorisYounger/VPet.git "$TMP_REPO"
fi

if [ "${1:-}" = "--full" ]; then
  git -C "$TMP_REPO" sparse-checkout set VPet-Simulator.Windows/mod/0000_core/pet
else
  git -C "$TMP_REPO" sparse-checkout set \
    VPet-Simulator.Windows/mod/0000_core/pet/vup/Default \
    VPet-Simulator.Windows/mod/0000_core/pet/vup/StartUP \
    VPet-Simulator.Windows/mod/0000_core/pet/vup/Shutdown \
    VPet-Simulator.Windows/mod/0000_core/pet/vup/Touch_Head \
    VPet-Simulator.Windows/mod/0000_core/pet/vup/Touch_Body \
    VPet-Simulator.Windows/mod/0000_core/pet/vup/Pinch \
    VPet-Simulator.Windows/mod/0000_core/pet/vup/Raise \
    VPet-Simulator.Windows/mod/0000_core/pet/vup/Say \
    VPet-Simulator.Windows/mod/0000_core/pet/vup/Think \
    VPet-Simulator.Windows/mod/0000_core/pet/vup/Sleep \
    VPet-Simulator.Windows/mod/0000_core/pet/vup/MOVE \
    VPet-Simulator.Windows/mod/0000_core/pet/vup/IDEL \
    VPet-Simulator.Windows/mod/0000_core/pet/vup/Music \
    VPet-Simulator.Windows/mod/0000_core/pet/vup/Switch \
    VPet-Simulator.Windows/mod/0000_core/pet/vup/State
fi

mkdir -p "$TARGET_MOD_DIR/pet"
cp "$TMP_REPO/LICENSE" "$TARGET_MOD_DIR/LICENSE.VPet.txt"
cp "$TMP_REPO/VPet-Simulator.Windows/mod/0000_core/info.lps" "$TARGET_MOD_DIR/info.lps"
if [ -f "$TMP_REPO/VPet-Simulator.Windows/mod/0000_core/icon.png" ]; then
  cp "$TMP_REPO/VPet-Simulator.Windows/mod/0000_core/icon.png" "$TARGET_MOD_DIR/icon.png"
fi
rsync -a --delete "$TMP_REPO/VPet-Simulator.Windows/mod/0000_core/pet/" "$TARGET_MOD_DIR/pet/"

echo "==> Done! Default VPet mod installed at: $TARGET_MOD_DIR"
