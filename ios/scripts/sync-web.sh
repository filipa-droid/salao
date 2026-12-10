#!/bin/bash
# Copia a app web (a pasta acima de ios/) para dentro da app do iPhone, com as letras
# guardadas em ios/Salao/fonts para funcionar sem internet.
# O Xcode corre isto sozinho em cada build: não é preciso corrê-lo à mão.
#   scripts/sync-web.sh <pasta-de-destino>
set -euo pipefail
IOS="$(cd "$(dirname "$0")/.." && pwd)"
REPO="$(cd "$IOS/.." && pwd)"
WEB="${1:?indica a pasta de destino}"

rm -rf "$WEB"; mkdir -p "$WEB"
cp -R "$REPO/index.html" "$REPO/manifest.webmanifest" "$REPO/css" "$REPO/js" "$REPO/icons" "$WEB/"
cp -R "$IOS/Salao/fonts" "$WEB/fonts"
# troca as letras do Google pelas que vêm dentro da app
perl -0pi -e 's{<link rel="preconnect" href="https://fonts\.googleapis\.com">\s*}{}; s{<link rel="preconnect" href="https://fonts\.gstatic\.com" crossorigin>\s*}{}; s{<link href="https://fonts\.googleapis\.com/css2[^"]*" rel="stylesheet">}{<link rel="stylesheet" href="fonts/fonts.css">}' "$WEB/index.html"
