#!/usr/bin/env bash

set -euo pipefail

cd "$(dirname "$0")/.."

umask 077

mkdir -p .omega/locks

exec 9>.omega/locks/supervisor.lock

if ! flock -n 9; then
    echo "[SAFETY] Another NightGuard Supervisor is running."
    exit 75
fi

echo "[SAFETY] Supervisor execution lock acquired."

exec node --import tsx src/supervisor.ts "$@"
