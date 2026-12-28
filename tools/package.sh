#!/bin/zsh
# 先运行 ./build.sh，再为当前架构制作本地安装包。
set -eu
cd "${0:A:h:h}/dist"
app="狗狗光标.app"
version=$(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist")
arch=$(uname -m)
base="DogCursor-$version-macOS-$arch"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/root"
ditto --norsrc --noextattr "$app" "$stage/root/$app"
codesign --verify --strict "$stage/root/$app"
# 固定安装到应用程序目录，避免更新时定位到开发目录中的同名应用。
pkgbuild --analyze --root "$stage/root" "$stage/components.plist"
plutil -replace 0.BundleIsRelocatable -bool false "$stage/components.plist"
pkgbuild --root "$stage/root" --component-plist "$stage/components.plist" \
  --install-location /Applications --identifier io.github.dogcursor.macos.pkg \
  --version "$version" "$stage/$base.pkg"
pkgutil --payload-files "$stage/$base.pkg" | grep 'Contents/MacOS/DogCursor$'
ditto -c -k --norsrc --noextattr --keepParent "$stage/root/$app" "$stage/$base.zip"
unzip -tq "$stage/$base.zip"
ln -s /Applications "$stage/root/Applications"
hdiutil create -volname "狗狗光标 $version" -srcfolder "$stage/root" -format UDZO "$stage/$base.dmg"
hdiutil verify "$stage/$base.dmg"
mv "$stage/$base".{pkg,zip,dmg} .
shasum -a 256 "$base".{pkg,dmg,zip} "DogCursor-macOS-$arch.zip" > SHA256SUMS.txt
shasum -a 256 -c SHA256SUMS.txt
