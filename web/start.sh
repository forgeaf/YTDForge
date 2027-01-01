#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "ERROR: Install Node.js 18 or newer."
  exit 1
fi
exec node launch.js
