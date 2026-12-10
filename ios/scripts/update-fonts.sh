#!/bin/bash
# Só é preciso se mudares as letras (fonts) no index.html: volta a descarregá-las
# para ios/Salao/fonts, para a app do iPhone as ter sem internet.
set -euo pipefail
IOS="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$IOS/Salao/fonts"
UA='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
CSS_URL=$(grep -o 'https://fonts.googleapis.com/css2[^"]*' "$IOS/../index.html" | head -1 | sed 's/&amp;/\&/g')
[ -n "$CSS_URL" ] || { echo "O index.html não usa letras do Google."; exit 1; }
rm -rf "$OUT"; mkdir -p "$OUT"
curl -fsSL -A "$UA" "$CSS_URL" -o "$OUT/fonts.css"
# só latin e latin-ext (português)
perl -0pi -e 's#/\*\s*(?!latin(?:-ext)?\s*\*/)[\w-]+\s*\*/\s*\@font-face\s*\{[^\}]*\}\s*##g' "$OUT/fonts.css"
for u in $(grep -o 'https://fonts.gstatic.com/[^)]*' "$OUT/fonts.css" | sort -u); do
  name=$(echo "$u" | sed 's#https://fonts.gstatic.com/s/##; s#/#-#g')
  curl -fsSL "$u" -o "$OUT/$name"
  perl -pi -e "s#\Q$u\E#$name#g" "$OUT/fonts.css"
done
echo "Letras atualizadas: $(ls "$OUT" | grep -c woff2) ficheiros"
