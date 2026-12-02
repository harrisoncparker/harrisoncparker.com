#!/usr/bin/env bash
# Build a standalone copy of /characters (JS bundle + inlined Tailwind CSS + face PNGs).
# Usage: scripts/artifact/build.sh <out-dir>
set -euo pipefail
OUT=${1:?out dir}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
mkdir -p "$OUT/face"
cp "$ROOT"/public/characters/face/*.png "$OUT/face/"
npx esbuild "$ROOT/scripts/artifact/entry.tsx" --bundle --minify --format=iife --jsx=automatic \
  --target=es2020 --loader:.glb=base64 --define:process.env.NODE_ENV='"production"' --outfile="$OUT/app.js" --log-level=warning
node "$ROOT/scripts/artifact/build-css.mjs" "$OUT/app.css"
