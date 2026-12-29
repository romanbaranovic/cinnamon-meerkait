#!/bin/sh
# Installs the applet and the hook for the current user, no root needed.
# ./install.sh remove takes everything away again.
set -eu
cd "$(dirname "$0")"
UUID=meerkait@romanbaranovic
DATA=${XDG_DATA_HOME:-$HOME/.local/share}
if [ "${1:-}" = remove ]; then
  python3 hooks/connect.py --remove
  rm -rf "$DATA/cinnamon/applets/$UUID" "$HOME/.local/bin/meerkait-hook"
  rm -f "$DATA"/locale/*/LC_MESSAGES/$UUID.mo
  echo "Removed. Take MeerkAIt out of the panel if it is still there."
  exit
fi
mkdir -p "$DATA/cinnamon/applets" "$HOME/.local/bin"
rm -rf "$DATA/cinnamon/applets/$UUID"
cp -r "$UUID" "$DATA/cinnamon/applets/"
for po in "$UUID"/po/*.po; do
  lang=$(basename "$po" .po)
  mkdir -p "$DATA/locale/$lang/LC_MESSAGES"
  msgfmt -o "$DATA/locale/$lang/LC_MESSAGES/$UUID.mo" "$po"
done
install -m 755 hooks/meerkait-hook "$HOME/.local/bin/meerkait-hook"
python3 hooks/connect.py
echo "Installed. Add MeerkAIt in System Settings > Applets."
