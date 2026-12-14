#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ ! -f web/package.json ]; then
  echo "web/package.json is missing. The frontend build is not on this branch." >&2
  exit 1
fi
npm ci --prefix web
npm run build --prefix web
npm run deploy --prefix pipeline -- --keep-vars
