#!/bin/bash
# Faz o ficheiro ios/dist/Agenda.ipa (sem assinatura) para instalar com o SideInstaller,
# que o assina no iPhone com a conta Apple.
set -euo pipefail
IOS="$(cd "$(dirname "$0")/.." && pwd)"; cd "$IOS"
xcodebuild -project Salao.xcodeproj -scheme Salao -configuration Release -sdk iphoneos \
  -destination 'generic/platform=iOS' -derivedDataPath build \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" build -quiet
rm -rf build/ipa dist/Agenda.ipa; mkdir -p build/ipa/Payload dist
cp -R build/Build/Products/Release-iphoneos/Agenda.app build/ipa/Payload/
(cd build/ipa && zip -qry ../../dist/Agenda.ipa Payload)
echo "Feito: $IOS/dist/Agenda.ipa"
