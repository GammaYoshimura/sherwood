#!/usr/bin/env bash
set -euo pipefail

if (( EUID != 0 )); then
  echo 'Ejecuta este script con sudo.' >&2
  exit 1
fi

source /etc/os-release
architecture="$(dpkg --print-architecture)"
if [[ "$ID" != ubuntu || "$VERSION_ID" != 26.04 || "$architecture" != arm64 ]]; then
  echo 'Este instalador requiere Ubuntu 26.04 en ARM64.' >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get -o Acquire::Retries=3 update
apt-get install -y --no-install-recommends ca-certificates curl git openssl

install -d -m 0755 /etc/apt/keyrings
key="$(mktemp)"
trap 'rm -f -- "$key"' EXIT
curl --fail --silent --show-error --location --retry 3 \
  https://download.docker.com/linux/ubuntu/gpg --output "$key"
install -m 0644 "$key" /etc/apt/keyrings/docker.asc

cat > /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: ${UBUNTU_CODENAME:-$VERSION_CODENAME}
Components: stable
Architectures: $architecture
Signed-By: /etc/apt/keyrings/docker.asc
EOF

apt-get -o Acquire::Retries=3 update
apt-get install -y --no-install-recommends docker-ce docker-ce-cli containerd.io \
  docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker
docker info --format 'Docker {{.ServerVersion}} · {{.Architecture}}'
docker compose version
