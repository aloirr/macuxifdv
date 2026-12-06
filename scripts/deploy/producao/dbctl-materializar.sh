#!/usr/bin/env bash
# Materializa /opt/macuxi/{banco,admin}.env (0600) e certs/dbaas-ca.pem (0644) a partir do cofre cifrado
# /etc/macuxi/fdv/banco-gerenciado.env.enc (ADR 0091 / RN-BD-12). Nunca imprime segredos.
set -euo pipefail

PRODUTO="${1:-fdv}"
if [ "$PRODUTO" != "fdv" ]; then
  echo "[materializar] produto inválido para o FDV: $PRODUTO" >&2
  exit 2
fi

COFRE="/etc/macuxi/fdv/banco-gerenciado.env.enc"
if [ ! -s "$COFRE" ]; then
  exit 0
fi

ORIGEM="$(cd "$(dirname "$0")" && pwd)"
NODE_BIN="$(command -v node || echo /usr/bin/node)"
exec "$NODE_BIN" "$ORIGEM/servidor.mjs" --materializar
