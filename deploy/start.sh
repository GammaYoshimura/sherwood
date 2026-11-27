#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
umask 077

if (( $# > 1 )) || { (( $# == 1 )) && [[ "$1" != --studio-admin ]]; }; then
  echo 'Uso: bash deploy/start.sh [--studio-admin]' >&2
  exit 1
fi
if [[ "${1:-}" == --studio-admin && ! -t 0 ]]; then
  echo 'La opción --studio-admin requiere una terminal interactiva.' >&2
  exit 1
fi

if [[ ! -e .env ]]; then
  if docker volume inspect sherwood_postgres >/dev/null 2>&1; then
    echo 'El volumen de PostgreSQL ya existe. Restaura el archivo .env de esta instalación.' >&2
    exit 1
  fi
  password="$(openssl rand -hex 32)"
  (set -o noclobber; printf 'POSTGRES_PASSWORD=%s\n' "$password" > .env)
fi

if ! grep -Eq '^POSTGRES_PASSWORD=[a-f0-9]{64}$' .env; then
  echo 'El archivo .env debe contener una contraseña hexadecimal de 64 caracteres.' >&2
  exit 1
fi

if ! grep -q '^AUTH_SECRET=' .env; then
  printf '\nAUTH_SECRET=%s\n' "$(openssl rand -hex 32)" >> .env
fi

if ! grep -Eq '^AUTH_SECRET=[a-f0-9]{64}$' .env; then
  echo 'El archivo .env debe contener AUTH_SECRET con 64 caracteres hexadecimales.' >&2
  exit 1
fi

docker compose build server client studio
docker compose up -d --wait --no-build
curl --silent --show-error --fail --retry 5 --retry-connrefused http://127.0.0.1:3000/api/health/ready
printf '\n'
curl --silent --show-error --fail --retry 5 --retry-connrefused --output /dev/null http://127.0.0.1:4000/
studio_status="$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' http://127.0.0.1:4000/api/studio/workspace)"
if [[ "$studio_status" != 401 ]]; then
  echo "El Studio debe pedir sesión en su API. Respuesta HTTP: $studio_status" >&2
  exit 1
fi
docker compose ps -a
if [[ "${1:-}" == --studio-admin ]]; then
  bash deploy/studio-admin.sh
fi
