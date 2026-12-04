#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
if [[ -z "${DEMO_STUDIO_PASSWORD:-}" ]]; then
  if [[ ! -t 0 ]]; then
    echo 'Indica DEMO_STUDIO_PASSWORD o ejecuta el script en una terminal.' >&2
    exit 1
  fi
  read -r -s -p 'Contraseña del administrador de Studio: ' DEMO_STUDIO_PASSWORD
  printf '\n'
fi
export DEMO_STUDIO_PASSWORD
docker compose exec -T -e DEMO_STUDIO_PASSWORD server node dist/seed-demo-wolf.js
