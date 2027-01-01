#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export npm_config_cache="$PWD/cache/npm"
export ELECTRON_CACHE="$PWD/cache/electron"
export ELECTRON_BUILDER_CACHE="$PWD/cache/electron-builder"
if ! command -v npm >/dev/null 2>&1; then
  echo "Install Node.js 22+ for first-run Electron setup."
  exit 1
fi
if [ ! -x node_modules/.bin/electron ]; then
  npm install
fi
exec npm start
