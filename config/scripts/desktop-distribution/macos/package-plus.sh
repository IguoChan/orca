#!/bin/bash
set -euo pipefail

export ORCA_BACKGROUND_LAUNCH=1
export ORCA_REUSE_PREPARED_NATIVE_RUNTIME=1
export CSC_IDENTITY_AUTO_DISCOVERY=false
export PLUS_TAG="${PLUS_TAG:-v$(node -p "require('./package.json').version")-plus}"

node -e "require('./config/electron-builder.plus.cjs')"
pnpm run ensure:electron-runtime
pnpm exec electron-builder --config config/electron-builder.plus.cjs --mac dir --arm64 --publish never

app='dist/mac-arm64/Orca Plus.app'
plist="$app/Contents/Info.plist"
exe="$app/Contents/MacOS/Orca Plus"
test "$(plutil -extract CFBundleIdentifier raw "$plist")" = com.iguochan.orca.plus
test "$(plutil -extract CFBundleURLTypes.0.CFBundleURLSchemes.0 raw "$plist")" = orca-plus
test -f "$app/Contents/Resources/LICENSE-orca.txt"
test ! -e "$app/Contents/Resources/app-update.yml"
lipo "$exe" -verify_arch arm64
# Re-sign renamed Electron bundles separately to preserve the entitlements of native helpers.
for component in "$app"/Contents/Frameworks/*.app "$app"/Contents/Frameworks/*.framework; do
  codesign --force --deep --sign - --timestamp=none "$component"
done
codesign --force --sign - --timestamp=none "$app"
codesign --verify --deep --strict "$app"
"$app/Contents/Resources/bin/orca" --version | grep -F "${PLUS_TAG#v}"

image=Orca-Plus-arm64.dmg
ln -s /Applications dist/mac-arm64/Applications
hdiutil create -volname 'Orca Plus' -srcfolder dist/mac-arm64 -format UDZO -ov "dist/$image"
hdiutil verify "dist/$image"
(cd dist && shasum -a 256 "$image" > SHA256SUMS.txt)
