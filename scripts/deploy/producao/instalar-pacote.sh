#!/usr/bin/env bash
# Instala ou atualiza o Macuxi FDV a partir de um pacote offline (`macuxifdv-<versao>.tar.gz` + `SHA256SUMS`).
# Zero git, zero pull de registry externo, zero variável de SMTP pré-configurada:
# - Valida integridade via `sha256sum -c SHA256SUMS` (falha fechada se adulterado).
# - Carrega imagens locais com `docker load`.
# - Cria diretórios e chaves locais `0600` preservando cofres cifrados e `setup-concluido.json` em atualizações.
# - Na primeira instalação, sobe em `primeira_configuracao` e exibe o código temporário único + URL de configuração.
#
# Uso:
#   sudo bash instalar-pacote.sh --pacote /caminho/macuxifdv-v1.0.70.tar.gz [--checksums /caminho/SHA256SUMS] [--url-base http://IP:3100] [--apenas-verificar]
set -euo pipefail

PACOTE=""
CHECKSUMS=""
MANIFESTO_ARQ=""
CHAVE_PUB="${MACUXI_PACOTE_ED25519_PUB:-/etc/macuxi/pacote-ed25519.pub}"
EXIGIR_ASSINATURA=0
URL_BASE="${MACUXI_SETUP_URL_BASE:-http://127.0.0.1:3100}"
APENAS_VERIFICAR=0
DIR_APP="${MACUXI_DIR:-/opt/macuxi}"
DIR_CONFIG="${MACUXI_DBCTL_CONFIG_DIR:-/etc/macuxi/fdv}"
DIR_DBCTL="${MACUXI_DBCTL_DIR:-/opt/macuxi-fdv-dbctl}"
DIR_LOG_DBCTL="${MACUXI_DBCTL_LOG_DIR:-/var/log/macuxi-fdv-dbctl}"
DIR_RUN_DBCTL="${MACUXI_DBCTL_RUN_DIR:-/run/macuxi-fdv-dbctl}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

while [ $# -gt 0 ]; do
  case "$1" in
    --pacote) PACOTE="${2:-}"; shift 2 ;;
    --checksums) CHECKSUMS="${2:-}"; shift 2 ;;
    --manifesto) MANIFESTO_ARQ="${2:-}"; shift 2 ;;
    --chave-publica) CHAVE_PUB="${2:-}"; shift 2 ;;
    --exigir-assinatura) EXIGIR_ASSINATURA=1; shift ;;
    --url-base) URL_BASE="${2:-}"; shift 2 ;;
    --apenas-verificar) APENAS_VERIFICAR=1; shift ;;
    -h|--help)
      echo "Uso: $0 --pacote <macuxifdv-vX.Y.Z.tar.zst|.tar.gz> [--checksums <SHA256SUMS>] [--manifesto <manifesto.json>] [--chave-publica <pub>] [--exigir-assinatura] [--url-base <url>] [--apenas-verificar]"
      exit 0
      ;;
    *)
      echo "[instalar] argumento desconhecido: $1" >&2
      exit 2
      ;;
  esac
done

if [ -z "$PACOTE" ] || [ ! -f "$PACOTE" ]; then
  echo "[instalar] ERRO: informe --pacote apontando para um arquivo .tar.zst ou .tar.gz existente." >&2
  exit 2
fi

DIR_PACOTE="$(cd "$(dirname "$PACOTE")" && pwd)"
ARQ_PACOTE="$(basename "$PACOTE")"
PACOTE_ABS="${DIR_PACOTE}/${ARQ_PACOTE}"
CHECKSUMS="${CHECKSUMS:-$DIR_PACOTE/SHA256SUMS}"

if [ ! -f "$CHECKSUMS" ]; then
  echo "[instalar] ERRO: arquivo de integridade SHA256SUMS externo ausente ($CHECKSUMS)." >&2
  exit 1
fi

echo "[instalar] verificando integridade SHA-256 externa de $ARQ_PACOTE..."
(
  cd "$DIR_PACOTE"
  grep -E "[[:space:]](\./)?${ARQ_PACOTE}$" "$CHECKSUMS" | sha256sum -c -
)

TMP_EXTRAI="$(mktemp -d)"
trap 'rm -rf "$TMP_EXTRAI"' EXIT
case "$PACOTE_ABS" in
  *.tar.zst)
    command -v zstd >/dev/null 2>&1 || { echo "[instalar] ERRO: zstd ausente para extrair $ARQ_PACOTE." >&2; exit 1; }
    zstd -dc "$PACOTE_ABS" | tar -xf - -C "$TMP_EXTRAI"
    ;;
  *)
    tar -xzf "$PACOTE_ABS" -C "$TMP_EXTRAI"
    ;;
esac

PASTA_RAIZ="$(find "$TMP_EXTRAI" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
if [ -z "$PASTA_RAIZ" ] || [ ! -f "$PASTA_RAIZ/MANIFEST.json" ] || [ ! -f "$PASTA_RAIZ/deploy/compose.yml" ]; then
  echo "[instalar] ERRO: estrutura do pacote inválida (MANIFEST.json ou deploy/compose.yml ausente)." >&2
  exit 1
fi
if [ ! -f "$PASTA_RAIZ/SHA256SUMS" ]; then
  echo "[instalar] ERRO: pacote inválido — SHA256SUMS interno obrigatório ausente." >&2
  exit 1
fi

echo "[instalar] verificando integridade SHA-256 interna dos artefatos..."
(
  cd "$PASTA_RAIZ"
  sha256sum -c SHA256SUMS >/dev/null
) || { echo "[instalar] ERRO: falha na verificação SHA256SUMS interna do pacote." >&2; exit 1; }

# Validação criptográfica Ed25519 offline (obrigatória com --exigir-assinatura ou quando manifesto.json.sig existir)
if [ -z "$MANIFESTO_ARQ" ] && [ -f "$DIR_PACOTE/manifesto.json" ] && [ -f "$DIR_PACOTE/manifesto.json.sig" ]; then
  MANIFESTO_ARQ="$DIR_PACOTE/manifesto.json"
fi
if [ "$EXIGIR_ASSINATURA" -eq 1 ] || [ -n "$MANIFESTO_ARQ" ]; then
  if [ -z "$MANIFESTO_ARQ" ] || [ ! -f "$MANIFESTO_ARQ" ]; then
    echo "[instalar] ERRO: manifesto.json obrigatório ausente para verificação Ed25519." >&2
    exit 1
  fi
  VERIFICADOR_MANIFESTO="$SCRIPT_DIR/manifesto-pacote.mjs"
  [ -f "$VERIFICADOR_MANIFESTO" ] || VERIFICADOR_MANIFESTO="$PASTA_RAIZ/deploy/manifesto-pacote.mjs"
  [ -f "$VERIFICADOR_MANIFESTO" ] || { echo "[instalar] ERRO: manifesto-pacote.mjs ausente." >&2; exit 1; }
  echo "[instalar] validando assinatura Ed25519 offline contra $CHAVE_PUB..."
  node "$VERIFICADOR_MANIFESTO" verificar \
    --manifesto "$MANIFESTO_ARQ" \
    --sig "${MANIFESTO_ARQ}.sig" \
    --chave-publica "$CHAVE_PUB" \
    --pacote "$PACOTE_ABS" \
    --sha256sums-interno "$PASTA_RAIZ/SHA256SUMS" \
    --produto fdv >/dev/null
fi

if [ "$APENAS_VERIFICAR" = "1" ]; then
  echo "[instalar] verificação SHA-256 (externa + interna) concluída com sucesso."
  exit 0
fi

VERSAO="$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).versao || '')" "$PASTA_RAIZ/MANIFEST.json")"
IMAGEM_API="$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).imagem_api || '')" "$PASTA_RAIZ/MANIFEST.json")"
IMAGEM_BKO="$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).imagem_bko || '')" "$PASTA_RAIZ/MANIFEST.json")"

# 1. Carrega imagens locais obrigatórias sem acessar registry externo
for img_tar in "$PASTA_RAIZ"/imagens/*.tar; do
  if [ -f "$img_tar" ]; then
    echo "[instalar] carregando imagem offline: $(basename "$img_tar")..."
    docker load -i "$img_tar"
  fi
done

# 2. Cria diretórios seguros (0750) preservando cofres e setup-concluido.json
USUARIO_DBCTL="${MACUXI_DBCTL_USER:-${SUDO_USER:-root}}"
SOCK_GRP="root"
if [ "$(id -u)" -eq 0 ]; then
  SOCK_GRP="$(getent group 1000 | cut -d: -f1 || true)"
  if [ -z "$SOCK_GRP" ]; then
    groupadd -g 1000 macuxi-fdv-sock
    SOCK_GRP=macuxi-fdv-sock
  fi
  if [ "$USUARIO_DBCTL" != "root" ] && id "$USUARIO_DBCTL" >/dev/null 2>&1; then
    usermod -aG "$SOCK_GRP" "$USUARIO_DBCTL" 2>/dev/null || true
    usermod -aG docker "$USUARIO_DBCTL" 2>/dev/null || true
  fi
fi

install -d -m 750 "$DIR_CONFIG" "$DIR_APP" "$DIR_APP/certs" "$DIR_LOG_DBCTL" "$DIR_RUN_DBCTL"
install -d -m 770 "$DIR_APP/dados/arquivos"
install -d -m 755 "$DIR_DBCTL"
if [ "$(id -u)" -eq 0 ]; then
  chown "$USUARIO_DBCTL:$SOCK_GRP" "$DIR_CONFIG" "$DIR_APP" "$DIR_APP/certs" "$DIR_LOG_DBCTL" "$DIR_RUN_DBCTL" 2>/dev/null || true
  chown 1000:1000 "$DIR_APP/dados/arquivos" 2>/dev/null || true
fi

# 3. Gera chave mestra do dbctl (0600) SOMENTE se não existir
CHAVE_MESTRA="$DIR_CONFIG/dbctl-master.key"
if [ ! -s "$CHAVE_MESTRA" ]; then
  openssl rand -hex 32 > "$CHAVE_MESTRA"
  chmod 600 "$CHAVE_MESTRA"
  [ "$(id -u)" -eq 0 ] && chown "$USUARIO_DBCTL:$SOCK_GRP" "$CHAVE_MESTRA" 2>/dev/null || true
  echo "[instalar] chave mestra gerada em $CHAVE_MESTRA (0600)"
fi

# 4. Gera segredos locais (.env e portal.env, 0600) SOMENTE se não existirem
if [ ! -s "$DIR_APP/.env" ]; then
  umask 077
  cat > "$DIR_APP/.env" <<EOF
MACUXI_PG_APP_SENHA=$(openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | head -c 32)
MACUXI_PG_WORKER_SENHA=$(openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | head -c 32)
MACUXI_JWT_SEGREDO=$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 48)
MACUXI_HUB_CHAVE_PEPPER=$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 48)
MACUXI_HUB_CHAVE_CIFRA=v1:$(openssl rand -base64 32)
MACUXI_JWT_SEGREDO_PLATAFORMA=$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 48)
MACUXI_CHAVE_TOTP=$(openssl rand -base64 32)
MACUXI_CHAVE_SEGREDOS_V1=$(openssl rand -base64 32)
MACUXI_BACKUP_EMPRESA_CHAVE=$(openssl rand -base64 32)
EOF
  chmod 600 "$DIR_APP/.env"
  [ "$(id -u)" -eq 0 ] && chown "$USUARIO_DBCTL:$SOCK_GRP" "$DIR_APP/.env" 2>/dev/null || true
  echo "[instalar] segredos locais gerados em $DIR_APP/.env (0600)"
fi

if [ ! -s "$DIR_APP/portal.env" ]; then
  umask 077
  echo "MACUXI_PG_PORTAL_SENHA=$(openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | head -c 32)" > "$DIR_APP/portal.env"
  chmod 600 "$DIR_APP/portal.env"
  [ "$(id -u)" -eq 0 ] && chown "$USUARIO_DBCTL:$SOCK_GRP" "$DIR_APP/portal.env" 2>/dev/null || true
  echo "[instalar] credencial local gerada em $DIR_APP/portal.env (0600)"
fi

# 5. Instala controlador local, CLI macuxi-setup (wrapper unificado ERP+FDV) e compose.yml
install -m 755 "$PASTA_RAIZ/deploy/dbctl-servidor.mjs" "$DIR_DBCTL/servidor.mjs"
install -m 755 "$PASTA_RAIZ/deploy/dbctl-materializar.sh" "$DIR_DBCTL/materializar.sh"
install -m 755 "$PASTA_RAIZ/deploy/macuxi-setup.sh" "$DIR_DBCTL/macuxi-setup.sh"
if [ -f "$PASTA_RAIZ/db/sql/reaplicar-grants-pos-restore.sql" ]; then
  install -m 644 "$PASTA_RAIZ/db/sql/reaplicar-grants-pos-restore.sql" "$DIR_DBCTL/reaplicar-grants-pos-restore.sql"
fi
if [ "$(id -u)" -eq 0 ]; then
  cat > /usr/local/bin/macuxi-setup <<'WRAP'
#!/usr/bin/env bash
set -euo pipefail
PROD=""
PREV=""
for a in "$@"; do
  if [ "$PREV" = "--produto" ]; then PROD="$a"; break; fi
  PREV="$a"
done
if [ "$PROD" = "erp" ] && [ -x /opt/macuxi-erp-dbctl/macuxi-setup.sh ]; then
  exec /opt/macuxi-erp-dbctl/macuxi-setup.sh "$@"
fi
if [ "$PROD" = "fdv" ] && [ -x /opt/macuxi-fdv-dbctl/macuxi-setup.sh ]; then
  exec /opt/macuxi-fdv-dbctl/macuxi-setup.sh "$@"
fi
if [ -x /opt/macuxi-fdv-dbctl/macuxi-setup.sh ]; then
  exec /opt/macuxi-fdv-dbctl/macuxi-setup.sh "$@"
fi
if [ -x /opt/macuxi-erp-dbctl/macuxi-setup.sh ]; then
  exec /opt/macuxi-erp-dbctl/macuxi-setup.sh "$@"
fi
echo "[macuxi-setup] nenhum produto instalado." >&2
exit 1
WRAP
  chmod 755 /usr/local/bin/macuxi-setup
fi
install -m 644 "$PASTA_RAIZ/deploy/compose.yml" "$DIR_APP/compose.yml"
install -d -m 755 "$DIR_APP/scripts/deploy/producao"
for script_s3 in instalar-pacote.sh aplicar-release-s3.sh verificar-pos-deploy.mjs manifesto-pacote.mjs; do
  if [ -f "$PASTA_RAIZ/deploy/$script_s3" ]; then
    install -m 755 "$PASTA_RAIZ/deploy/$script_s3" "$DIR_APP/scripts/deploy/producao/$script_s3"
  fi
done

# 6. Materializa cofres existentes (preserva banco e SMTP já configurados em atualizações)
MACUXI_DIR="$DIR_APP" MACUXI_DBCTL_CONFIG_DIR="$DIR_CONFIG" MACUXI_DBCTL_MASTER_KEY="$CHAVE_MESTRA" \
  node "$DIR_DBCTL/servidor.mjs" --materializar || true
if [ "$(id -u)" -eq 0 ]; then
  chown "$USUARIO_DBCTL:$SOCK_GRP" "$DIR_APP/banco.env" "$DIR_APP/admin.env" "$DIR_APP/email.env" 2>/dev/null || true
fi

# 7. Atualiza imagens.env preservando portas host ja configuradas nesta VM (coabitacao com ERP)
if [ -f "$DIR_APP/imagens.env" ]; then
  if [ -z "${MACUXI_API_PORTA_HOST:-}" ]; then
    MACUXI_API_PORTA_HOST="$(grep -E '^MACUXI_API_PORTA_HOST=' "$DIR_APP/imagens.env" | head -n1 | cut -d= -f2- || true)"
  fi
  if [ -z "${MACUXI_BKO_PORTA_HOST:-}" ]; then
    MACUXI_BKO_PORTA_HOST="$(grep -E '^MACUXI_BKO_PORTA_HOST=' "$DIR_APP/imagens.env" | head -n1 | cut -d= -f2- || true)"
  fi
  if [ -z "${MACUXI_HTTP_BIND:-}" ]; then
    MACUXI_HTTP_BIND="$(grep -E '^MACUXI_HTTP_BIND=' "$DIR_APP/imagens.env" | head -n1 | cut -d= -f2- || true)"
  fi
fi
PERFIS="bko"
if [ -s "$DIR_APP/tunel.env" ]; then
  PERFIS="bko,tunel"
fi
SSL_LIBPQ="require"
SSL_NODE="no-verify"
if [ -s "$DIR_APP/certs/dbaas-ca.pem" ]; then
  SSL_LIBPQ="verify-full"
  SSL_NODE="verify-full"
fi
umask 077
cat > "$DIR_APP/imagens.env" <<EOF
MACUXI_IMAGEM_API=${IMAGEM_API}
MACUXI_IMAGEM_BKO=${IMAGEM_BKO}
MACUXI_VERSAO=${VERSAO}
COMPOSE_PROFILES=${PERFIS}
MACUXI_PG_SSL_NODE=${SSL_NODE}
MACUXI_PG_SSL_LIBPQ=${SSL_LIBPQ}
MACUXI_HTTP_BIND=${MACUXI_HTTP_BIND:-127.0.0.1}
MACUXI_API_PORTA_HOST=${MACUXI_API_PORTA_HOST:-8100}
MACUXI_BKO_PORTA_HOST=${MACUXI_BKO_PORTA_HOST:-3100}
EOF
chmod 600 "$DIR_APP/imagens.env"
[ "$(id -u)" -eq 0 ] && chown "$USUARIO_DBCTL:$SOCK_GRP" "$DIR_APP/imagens.env" 2>/dev/null || true

# 8. Instala/ativa serviço systemd macuxi-fdv-dbctl (GID 1000 para o contêiner api)
if [ "$(id -u)" -eq 0 ] && command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  NODE_BIN="$(command -v node)"
  TRAVA_VM="/var/lock/macuxi-producao-vm.lock"
  touch "$TRAVA_VM"
  chown "root:$SOCK_GRP" "$TRAVA_VM" 2>/dev/null || true
  chmod 660 "$TRAVA_VM" 2>/dev/null || true
  cat > /etc/systemd/system/macuxi-fdv-dbctl.service <<UNIT
# Gerado por scripts/deploy/producao/instalar-pacote.sh do Macuxi FDV.
[Unit]
Description=Macuxi FDV: controlador local de banco e SMTP (Unix socket sem TCP)
After=docker.service network.target
ConditionPathExists=${DIR_DBCTL}/servidor.mjs

[Service]
Type=simple
User=${USUARIO_DBCTL}
Group=${SOCK_GRP}
SupplementaryGroups=docker
RuntimeDirectory=macuxi-fdv-dbctl macuxi-fdv-dbctl/tmp
RuntimeDirectoryMode=0750
RuntimeDirectoryPreserve=yes
Environment=MACUXI_DBCTL_SOCKET=${DIR_RUN_DBCTL}/fdv.sock
Environment=MACUXI_DBCTL_CONFIG_DIR=${DIR_CONFIG}
Environment=MACUXI_DBCTL_MASTER_KEY=${CHAVE_MESTRA}
Environment=MACUXI_DIR=${DIR_APP}
Environment=MACUXI_DBCTL_AUDIT=${DIR_LOG_DBCTL}/auditoria.jsonl
Environment=MACUXI_DBCTL_LOCK=${TRAVA_VM}
Environment=MACUXI_DBCTL_TMP=${DIR_RUN_DBCTL}/tmp
Environment=MACUXI_DBCTL_GRANTS_SQL=${DIR_DBCTL}/reaplicar-grants-pos-restore.sql
Environment=MACUXI_API_PORTA_HOST=${MACUXI_API_PORTA_HOST:-8100}
ExecStart=${NODE_BIN} ${DIR_DBCTL}/servidor.mjs
Restart=on-failure
RestartSec=3
NoNewPrivileges=yes
PrivateTmp=yes

[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload
  systemctl enable --now macuxi-fdv-dbctl.service
  systemctl restart macuxi-fdv-dbctl.service
  for _ in $(seq 1 20); do
    [ -S "${DIR_RUN_DBCTL}/fdv.sock" ] && break
    sleep 0.5
  done
fi

# 8-B. Em atualizações já configuradas, aplica migrações pendentes e reaplica GRANTs idempotentes ANTES de subir a nova versão
if [ -f "$DIR_CONFIG/setup-concluido.json" ] && [ -s "$DIR_APP/banco.env" ] && [ -s "$DIR_APP/admin.env" ]; then
  echo "[instalar] aplicando migrações pendentes no banco do Macuxi FDV..."
  (
    cd "$DIR_APP"
    for t in 1 2 3; do
      if docker compose --env-file .env --env-file imagens.env --profile ferramentas run --rm --no-deps -T banco migrar up; then
        break
      fi
      [ "$t" = 3 ] && { echo "[instalar] ERRO: migrações do Macuxi FDV falharam 3 vezes" >&2; exit 1; }
      echo "[instalar] migração falhou (tentativa $t); tentando novamente em 5 s..."
      sleep 5
    done
    echo "[instalar] reaplicando GRANTs idempotentes pós-migração (BD-02)..."
    docker compose --env-file .env --env-file imagens.env --profile ferramentas run --rm --no-deps -T banco reaplicar-grants
  )
fi

# 9. Sobe contêineres offline
(
  cd "$DIR_APP"
  docker compose --env-file .env --env-file imagens.env up -d
)

# 10. Primeira instalação vs atualização
if [ ! -f "$DIR_CONFIG/setup-concluido.json" ]; then
  JSON_COD="$(MACUXI_DIR="$DIR_APP" MACUXI_DBCTL_CONFIG_DIR="$DIR_CONFIG" MACUXI_DBCTL_MASTER_KEY="$CHAVE_MESTRA" \
    node "$DIR_DBCTL/servidor.mjs" --setup-gerar-codigo)"
  [ "$(id -u)" -eq 0 ] && chown "$USUARIO_DBCTL:$SOCK_GRP" "$DIR_CONFIG/setup-token.json" 2>/dev/null || true
  CODIGO="$(node -e "const r=JSON.parse(process.argv[1]); if(!r.ok) process.exit(1); console.log(r.codigo)" "$JSON_COD")"
  EXPIRA="$(node -e "const r=JSON.parse(process.argv[1]); console.log(r.expira_em)" "$JSON_COD")"
  echo "========================================================================"
  echo " Macuxi FDV ${VERSAO} instalado em modo PRIMEIRA CONFIGURAÇÃO"
  echo " URL de configuração: ${URL_BASE%/}/primeira-configuracao"
  echo " Código temporário único: ${CODIGO}"
  echo " Validade (UTC): ${EXPIRA}"
  echo " Para gerar um novo código depois: macuxi-setup codigo --produto fdv"
  echo "========================================================================"
else
  echo "[instalar] atualização do Macuxi FDV ${VERSAO} concluída (cofres cifrados e setup-concluido.json preservados)."
  echo "[instalar] Biblioteca de Conhecimento servida via Host header em biblioteca.macuxifdv.com.br (túnel macuxi-aws-lightsail → serviço bko)."
fi
