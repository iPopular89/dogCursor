#!/bin/zsh
set -eu
cd "${0:A:h}"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
app="$stage/狗狗光标.app"
icons="$stage/AppIcon.iconset"
mkdir -p "$app/Contents/"{MacOS,Resources} "$icons" dist
for size in 16 32 128 256; do
    sips -z $size $size AppIcon.png --out "$icons/icon_${size}x${size}.png" >/dev/null
    sips -z $((size*2)) $((size*2)) AppIcon.png --out "$icons/icon_${size}x${size}@2x.png" >/dev/null
done
# Pack PNG entries directly for headless builds.
python3 - "$icons" "$app/Contents/Resources/AppIcon.icns" <<'PYTHON'
from pathlib import Path
from struct import pack
import sys
def chunk(key, data):
    return key.encode() + pack(">I", len(data)+8) + data
entries = []
for size, normal, retina in [(16,"icp4","ic11"),(32,"icp5","ic12"),(128,"ic07","ic13"),(256,"ic08","ic14")]:
    for key, suffix in [(normal,""), (retina,"@2x")]:
        if key == "ic08": continue  # ic13 already carries the 256px image.
        image = Path(sys.argv[1], f"icon_{size}x{size}{suffix}.png")
        entries.append(chunk(key, image.read_bytes()))
Path(sys.argv[2]).write_bytes(chunk("icns", b"".join(entries)))
PYTHON
cp Resources/{index.html,rig.js,dog.js,desktop.js,motion.js} LICENSE "$app/Contents/Resources/"
cp -R Resources/animal Resources/fur "$app/Contents/Resources/"
cp Info.plist "$app/Contents/"
arch=$(uname -m)
# Some mixed Command Line Tools installs declare SwiftBridging twice.
flags=()
headers="$(xcode-select -p)/usr/include/swift"
if grep -qs 'module SwiftBridging' "$headers/module.modulemap" && grep -qs 'module SwiftBridging' "$headers/bridging.modulemap"; then
    touch "$stage/empty"
    echo "{ 'version': 0, 'roots': [{ 'type': 'file', 'name': '$headers/bridging.modulemap', 'external-contents': '$stage/empty' }] }" > "$stage/overlay.yaml"
    flags=(-vfsoverlay "$stage/overlay.yaml")
fi
xcrun swiftc "${flags[@]}" -module-cache-path "$stage/modules" -Osize -target "$arch-apple-macosx14.0" main.swift Pointer.swift -o "$app/Contents/MacOS/DogCursor"
strip -x "$app/Contents/MacOS/DogCursor"
xattr -cr "$app"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
ditto -c -k --norsrc --noextattr --keepParent "$app" "$stage/DogCursor.zip"
mv "$stage/DogCursor.zip" "dist/DogCursor-macOS-$arch.zip"
# Replace the bundle as a unit so retired skin files do not survive an update.
if [[ -d "dist/狗狗光标.app" ]]; then
    mv "dist/狗狗光标.app" "$stage/previous.app"
fi
if ! mv "$app" "dist/狗狗光标.app"; then
    [[ ! -d "$stage/previous.app" ]] || mv "$stage/previous.app" "dist/狗狗光标.app"
    exit 1
fi
codesign --verify "dist/狗狗光标.app"
