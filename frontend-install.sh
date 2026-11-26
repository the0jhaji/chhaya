#!/usr/bin/env sh
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
command -v node >/dev/null 2>&1 || { echo "CHHAYA: Install Node.js 20 or newer and add it to PATH." >&2; exit 1; }
exec node "$ROOT/scripts/chhaya.mjs" install-frontend
