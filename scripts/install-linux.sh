#!/usr/bin/env sh
# Linux: adds Knapsack to your applications menu (and the Desktop, if there is one).
# Run from the Knapsack folder:  sh scripts/install-linux.sh
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$APPS"
chmod +x "$ROOT/start.sh"

cat > "$APPS/knapsack.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Knapsack
Comment=Your bags of todos, links, notes and files
Exec=sh "$ROOT/start.sh"
Path=$ROOT
Icon=$ROOT/public/icon.svg
Terminal=false
Categories=Office;Utility;
StartupNotify=false
EOF
chmod +x "$APPS/knapsack.desktop"
echo "Added $APPS/knapsack.desktop"

DESK="$(command -v xdg-user-dir >/dev/null 2>&1 && xdg-user-dir DESKTOP || echo "$HOME/Desktop")"
if [ -d "$DESK" ]; then
  cp "$APPS/knapsack.desktop" "$DESK/knapsack.desktop"
  chmod +x "$DESK/knapsack.desktop"
  # GNOME (Ubuntu) asks you to trust desktop launchers; this does it for you where supported.
  command -v gio >/dev/null 2>&1 && gio set "$DESK/knapsack.desktop" metadata::trusted true 2>/dev/null || true
  echo "Added $DESK/knapsack.desktop"
fi
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APPS" >/dev/null 2>&1 || true
echo "Done. Find Knapsack in your applications menu."
