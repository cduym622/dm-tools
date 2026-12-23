#!/bin/zsh
set -e
cd "${0:A:h}"
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"

url="http://localhost:5173/"
if curl -fs --max-time 2 "$url" | grep -Fq '<title>Map Builder</title>'; then
  exec open "$url"
fi

if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  echo "Install Node.js 24 (including npm), then open Start DM Tools again."
  exit 1
fi
if [[ ! -x node_modules/.bin/vite ]]; then
  echo "Installing Map Builder for the first session. This requires internet access."
  npm ci
fi
exec npm start -- --strictPort --open
