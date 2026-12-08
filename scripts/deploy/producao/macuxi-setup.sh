#!/usr/bin/env bash
# Utilitário operacional de Primeira Configuração do Macuxi FDV na VM.
# Uso:
#   macuxi-setup codigo [--produto fdv]
#   macuxi-setup status [--produto fdv]
set -euo pipefail

ACAO="${1:-}"
shift || true
PRODUTO="fdv"

while [ $# -gt 0 ]; do
  case "$1" in
    --produto) PRODUTO="${2:-}"; shift 2 ;;
    -h|--help)
      echo "Uso: macuxi-setup <codigo|status> [--produto fdv]"
      exit 0
      ;;
    *)
      echo "[macuxi-setup] argumento desconhecido: $1" >&2
      exit 2
      ;;
  esac
done

if [ "$PRODUTO" != "fdv" ]; then
  echo "[macuxi-setup] ERRO: este binário atende apenas --produto fdv (recebido: $PRODUTO)." >&2
  exit 2
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
DBCTL_SCRIPT="${MACUXI_DBCTL_SCRIPT:-}"
if [ -z "$DBCTL_SCRIPT" ]; then
  if [ -f "/opt/macuxi-fdv-dbctl/servidor.mjs" ]; then
    DBCTL_SCRIPT="/opt/macuxi-fdv-dbctl/servidor.mjs"
  elif [ -f "$SCRIPT_DIR/dbctl-servidor.mjs" ]; then
    DBCTL_SCRIPT="$SCRIPT_DIR/dbctl-servidor.mjs"
  else
    echo "[macuxi-setup] ERRO: controlador dbctl-servidor.mjs não encontrado." >&2
    exit 1
  fi
fi

NODE_BIN="$(command -v node || echo /usr/bin/node)"

case "$ACAO" in
  codigo)
    SAIDA="$("$NODE_BIN" "$DBCTL_SCRIPT" --setup-gerar-codigo)" || {
      echo "$SAIDA" >&2
      exit 1
    }
    DIR_CFG="${MACUXI_DBCTL_CONFIG_DIR:-/etc/macuxi/fdv}"
    if [ "$(id -u)" -eq 0 ] && [ -f "$DIR_CFG/dbctl-master.key" ] && [ -f "$DIR_CFG/setup-token.json" ]; then
      chown --reference="$DIR_CFG/dbctl-master.key" "$DIR_CFG/setup-token.json" 2>/dev/null || true
    fi
    "$NODE_BIN" -e '
      const r = JSON.parse(process.argv[1]);
      if (!r.ok) { console.error(`[macuxi-setup] ${r.codigo || "ERRO"}: ${r.mensagem || "falha"}`); process.exit(1); }
      console.log(`Código temporário (FDV): ${r.codigo}`);
      console.log(`Válido até (UTC): ${r.expira_em}`);
    ' "$SAIDA"
    ;;
  status)
    "$NODE_BIN" "$DBCTL_SCRIPT" --setup-status
    ;;
  *)
    echo "Uso: macuxi-setup <codigo|status> [--produto fdv]" >&2
    exit 2
    ;;
esac
