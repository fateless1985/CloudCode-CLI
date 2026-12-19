#!/usr/bin/env bash
set -euo pipefail
CLI_DIR="$(cd "$(dirname "$0")" && pwd)"

NODE_BIN="$(command -v node || true)"
NODE_MAJOR=0
if [ -n "$NODE_BIN" ]; then
  NODE_MAJOR="$("$NODE_BIN" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
fi

if [ "${NODE_MAJOR:-0}" -lt 14 ]; then
  for cand in "$HOME"/.nvm/versions/node/v*/bin/node /usr/local/bin/node /opt/homebrew/bin/node; do
    if [ -x "$cand" ]; then
      cand_major="$("$cand" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
      if [ "${cand_major:-0}" -ge 14 ]; then
        NODE_BIN="$cand"
        NODE_MAJOR="$cand_major"
      fi
    fi
  done
fi

if [ -z "$NODE_BIN" ] || [ "${NODE_MAJOR:-0}" -lt 14 ]; then
  echo "CloudCode CLI requires Node.js 14+ (found: ${NODE_BIN:-none}, major=${NODE_MAJOR:-0})." >&2
  exit 1
fi

exec "$NODE_BIN" "${CLI_DIR}/cloudcode-cli.js" "$@"
