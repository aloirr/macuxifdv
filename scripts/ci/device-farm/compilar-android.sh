#!/usr/bin/env bash
# Chamado só na homologação descartável, antes de abrir a sessão AWS.
set -euo pipefail
umask 077
: "${RUNNER_TEMP:?}"
log=$(mktemp "$RUNNER_TEMP/gradle-isolado.XXXXXXXX")
trap 'rm -f -- "$log"' EXIT
foojay="could not resolve plugin artifact 'org.gradle.toolchains.foojay-resolver-convention:org.gradle.toolchains.foojay-resolver-convention.gradle.plugin:1.0.0'"
kotlin='Could not find org.jetbrains.kotlin:kotlin-stdlib:2.2.21.'

# No máximo três consultas para o mesmo plugin. Só repetir antes de iniciar tarefas.
opcoes=()
limite=2
for tentativa in 1 2 3; do
  if ./gradlew "${opcoes[@]}" "$@" 2>&1 | tee "$log"; then
    exit 0
  else
    resultado=("${PIPESTATUS[@]}")
  fi
  if (( resultado[1] != 0 )); then exit "${resultado[1]}"; fi
  if (( resultado[0] != 1 || tentativa == limite )) ||
     grep -Eq '(^> Task |^Execution failed for task |^e: |^FAILURE: Build completed with)' "$log"; then
    exit "${resultado[0]}"
  fi
  if grep -Fq "$foojay" "$log"; then
    limite=3
  elif (( tentativa != 1 )) || ! grep -Fq "$kotlin" "$log"; then
    exit 1
  fi
  espera=10
  if (( tentativa == 2 )); then espera=30; fi
  echo "Dependência Android indisponível. Nova consulta ao repositório em $espera segundos."
  sleep "$espera"
  opcoes=(--refresh-dependencies)
done
