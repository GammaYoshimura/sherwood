#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
if [[ ! -t 0 ]]; then
  echo 'Ejecuta este script desde una terminal interactiva.' >&2
  exit 1
fi

IFS= read -r -p 'Correo del ADMIN [admin@sherwood.local]: ' email
email="${email:-admin@sherwood.local}"
IFS= read -r -s -p 'Contraseña del ADMIN: ' password
printf '\n'
IFS= read -r -s -p 'Repite la contraseña: ' confirmation
printf '\n'
if [[ "$password" != "$confirmation" ]]; then
  echo 'Las contraseñas deben coincidir.' >&2
  exit 1
fi
printf '%s\n%s\n' "$email" "$password" | docker compose exec -T server pnpm staff:bootstrap "$@"
