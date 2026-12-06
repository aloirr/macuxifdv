# ADR 0091 — Banco de Dados Gerenciado pelo Superadmin (`/config › Banco de Dados`) e Controlador Local `macuxi-fdv-dbctl`

- **Status:** Aceita (Fase 1 — Backend, Controlador da VM, Scripts de Deploy e Testes; telas aguardando aprovação visual dos PNGs pelo dono do produto)
- **Data:** 05/12/2026 (Manaus, UTC−4)
- **Autor:** `engenheiro-software`
- **Frente:** Frente D — `/config › Banco de Dados` no Macuxi FDV
- **Contrato de referência externo:** **ADR 0028** do Macuxi ERP (`aloirr/macuxierp`, paridade 1:1)
- **Relacionadas / Evolui:**
  - ADR 0024 (DBaaS PostgreSQL 16 sem `SUPERUSER`, Plano B: B0 papéis, B1 `macuxi_manutencao`, `pgvector >= 0.8`);
  - ADR 0028 (produção na VM `macuxi-prod-se1`, `implantar.sh`, `banco-dbaas.sh`, `macuxi-backup.timer`);
  - ADR 0029 / ADR 0031 / ADR 0052 (portal do super-admin, papel `macuxi_portal`, reautenticação Argon2id e `plataforma.auditoria_plataforma`);
  - ADR 0071 (unificação `fdv.macuxifdv.com.br/config`);
  - Requisitos e regras: `RF-BD-01` a `RF-BD-14` (`docs/produto/02-modulos-e-requisitos.md`) e `RN-BD-01` a `RN-BD-16` (`docs/produto/03-regras-de-negocio.md`).

---

## 1. Contexto e Problema

Na VM de produção da Magalu Cloud (`macuxi-prod-se1`), o **Macuxi FDV** (`/opt/macuxi`) e o **Macuxi ERP** (`/opt/macuxierp`) conectam-se ao PostgreSQL 16 (DBaaS por IP privado na VPC, sempre com TLS). Antes desta ADR:

1. O portal Superadmin (`/config`) não exibia telemetria real de saúde do banco (latência, espaço em disco, conexões ativas/máximo, versão do PostgreSQL e do `pgvector`, integridade dos papéis `macuxi_app`/`macuxi_worker`/`macuxi_portal`/`macuxi_manutencao`, conferência de RLS `conferir-rls.sql`, maiores tabelas e status do `macuxi-backup.timer`).
2. Migrar ou trocar a instância PostgreSQL exigia acesso SSH à VM e edição manual dos Secrets do GitHub (`PROD_PG_*`), com risco de sobrescrita silenciosa no deploy seguinte pelo workflow `.github/workflows/producao-publicar.yml`.
3. Faltava uma forma guiada, auditada e com falha segura de **copiar 100% do banco atual para um novo servidor PostgreSQL**, conferir a integridade (contagem de linhas origem × destino, migrações, papéis e RLS), ativar o novo banco com **rollback automático ≤ 30 s** e **reverter** para o banco anterior enquanto acessível.

---

## 2. Opções Avaliadas

| Opção | Descrição | Decisão |
|---|---|---|
| (a) Montar `/var/run/docker.sock` e `/opt/macuxi` no contêiner `api` | A API alteraria `.env` e chamaria o Docker Engine diretamente. | **Descartada.** Equivale a conceder privilégio `root` no host a uma API exposta à internet; viola `cap_drop: [ALL]`, menor privilégio e isolamento FDV ↔ ERP. |
| (b) Disparar workflow do GitHub Actions a partir da API | A API enviaria credenciais via `workflow_dispatch`. | **Descartada.** Exigiria token de escrita no GitHub dentro da API, trafegaria senha do banco pela API externa e não ofereceria diagnóstico instantâneo nem rollback sub-minuto. |
| (c) **Controlador local mínimo no host (`macuxi-fdv-dbctl`) sobre Unix socket dedicado (`/run/macuxi-fdv-dbctl/fdv.sock`) + protocolo JSON fechado** | Serviço systemd mínimo no host, sem porta TCP, ouvindo apenas em socket Unix dedicado por produto, com armazenamento cifrado AES-256-GCM (`0600`), cópia assíncrona em 4 etapas, trava global da VM e rollback automático ≤ 30 s. | **Escolhida.** Zero `root` e zero `docker.sock` na API; superfície auditável mínima; isolamento estrito FDV ↔ ERP; 100% compatível com a VM atual. |

---

## 3. Decisão Arquitetural

### 3.1. Isolamento e Superfície de Segurança (`macuxi-fdv-dbctl`)

- **Socket dedicado por produto:** `/run/macuxi-fdv-dbctl/fdv.sock` (`0660`, grupo GID `1000`), montado via diretório `/run/macuxi-fdv-dbctl:/run/macuxi-fdv-dbctl` **exclusivamente** no serviço `api` do `compose.yml` (`worker`, `bko`, `cloudflared` nunca recebem o socket). O socket do FDV opera exclusivamente em `/etc/macuxi/fdv/` e `/opt/macuxi/`.
- **Sem porta TCP e sem `root`:** o serviço `macuxi-fdv-dbctl.service` roda como o usuário de deploy (`$USUARIO`), grupo primário GID `1000` (compatível com o usuário `node` UID/GID `1000` dentro do contêiner `api`, sem `0666`), grupo suplementar `docker`, com sandboxing systemd (`NoNewPrivileges=yes`, `PrivateTmp=yes`, `ProtectSystem=strict`, `ProtectHome=read-only`, `ReadWritePaths=/etc/macuxi/fdv /opt/macuxi /run/lock /var/log/macuxi-fdv-dbctl /run/macuxi-fdv-dbctl`, `RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK`).
- **Dependências no host (idempotentes):** `preparar-vm.sh` instala Node.js 22 LTS (NodeSource) e `postgresql-client-16` (`psql`, `pg_dump`, `pg_restore`, fallback `postgresql-client`), desabilita/remove eventual unidade legada `macuxi-dbctl.service`, e valida o serviço ativo + sonda JSON `status` no socket antes de concluir (nunca falha em silêncio).
- **Zero shell livre:** o servidor `/opt/macuxi-fdv-dbctl/servidor.mjs` executa comandos exclusivamente via `execFile`/`spawn` com caminhos absolutos fixos e credenciais passadas por `env`/`stdin` (nunca em `argv`).
- **Armazenamento cifrado (`0600`):**
  - Chave mestra própria do FDV: `/etc/macuxi/fdv/dbctl-master.key` (`0600`, 32 bytes aleatórios, migrada automaticamente com `cp -p` de `/etc/macuxi/dbctl-master.key` se presente, ou gerada uma única vez pelo `preparar-vm.sh`).
  - Cofre cifrado: `/etc/macuxi/fdv/banco-gerenciado.env.enc` (`0600`), cifrado em **AES-256-GCM** com IV aleatório de 12 bytes e `AAD = "macuxi-dbctl:fdv:v1"`.
  - Metadados públicos (sem segredo): `/etc/macuxi/fdv/banco-gerenciado.meta.json` (`0640`).
  - Certificado CA público opcional: `/etc/macuxi/fdv/dbaas-ca.pem` (`0644`).
  - Snapshot anterior para rollback/reversão: `/etc/macuxi/fdv/banco-anterior/` (`0700`).
  - Auditoria local append-only: `/var/log/macuxi-fdv-dbctl/auditoria.jsonl` (`0640`, sem segredos).

### 3.2. Protocolo JSON Fechado (7 Verbos)

Comunicação linha-a-linha JSON (`\n`, limite 128 KiB):

1. **`status`**: lê metadados locais, origem (`superadmin` | `secrets_github`), `banco.env`, modo TLS em `imagens.env`, status do `macuxi-backup.timer`, existência/elegibilidade de `banco-anterior/` (`pode_reverter`) e estado da trava da VM.
2. **`testar`**: valida formato de `host` (bloqueio SSRF: `localhost`, `127.0.0.0/8`, `::1`, `0.0.0.0`, `169.254.0.0/16`, `fe80::`), rota VPC (`ip -o route get` fora de `docker*`/`br-*`/`veth*`/`lo`), `porta` (`1024..65535`), identificadores PG, `ca_pem` via `openssl x509 -noout` (recusa `PRIVATE KEY`); testa conexão TLS obrigatória (`pg_stat_ssl.ssl = t`), PostgreSQL 16, `CREATEDB` + `CREATEROLE`, extensão `vector >= 0.8`, espaço livre no destino e se o banco destino já possui dados (`banco_tem_dados`). Emite `operacao_id` (UUID) vinculado ao hash SHA-256 canônico dos parâmetros, válido por 30 minutos.
3. **`preparar`**: valida `operacao_id` e prepara o banco destino (modo `superadmin` apenas com migrações + papéis SCRAM + conta Master atual, ou modo `completo`).
4. **`copiar`**: inicia execução **assíncrona** rastreada por `operacao_id` em **4 etapas reais**:
   - **Etapa 1 (`validar_destino`):** valida TLS obrigatório, PostgreSQL 16, `vector >= 0.8`, `CREATEDB`/`CREATEROLE`, espaço livre no destino ≥ tamanho do banco atual e presença de dados no destino (exigindo `confirmar_sobrescrita: true` se houver dados).
   - **Etapa 2 (`pausar_worker`):** adquire `/var/lock/macuxi-producao-vm.lock` e pausa temporariamente o `worker` de escrita (`docker compose stop worker`) para garantir consistência da cópia.
   - **Etapa 3 (`preparar_e_copiar`):** cria o banco se faltar, garante `CREATE EXTENSION IF NOT EXISTS vector`, cria/garante os papéis (`macuxi_app`, `macuxi_worker`, `macuxi_portal`, `macuxi_manutencao`) com as senhas SCRAM-SHA-256 locais da VM, executa `pg_dump --format=custom --no-owner --no-privileges` e `pg_restore --no-owner --no-privileges --exit-on-error` (sem exigir `SUPERUSER` no DBaaS Magalu) em pasta temporária `0700` limpa em `finally`, e reaplica `banco-dbaas.sh` no destino.
   - **Etapa 4 (`conferencia_pos_copia`):** compara contagem de linhas das tabelas principais origem × destino, confere última migração aplicada (`public.macuxi_migracao`), confere papéis e executa conferência de RLS (`conferir-rls.sql = 0`).
   - **Falha segura:** em qualquer erro (ou conclusão), retoma o `worker` no banco atual em `finally`, remove arquivos temporários, mantém o banco atual 100% intacto e devolve motivo limpo sem vazar senhas.
5. **`operacao`**: devolve o progresso em tempo real (`GET /v1/plataforma/banco/operacoes/:id`) das 4 etapas, percentuais, conferência pós-cópia e flag `pronto_para_ativar`.
6. **`ativar`**:
   - **Trava pré-ativação:** só permite ativar se o `operacao_id` estiver válido (não expirado, mesmo hash de parâmetros) e tiver concluído com sucesso `testar`, `preparar` ou `copiar`.
   - Adquire `flock` exclusivo em `/var/lock/macuxi-producao-vm.lock`.
   - Salva snapshot atômico em `/etc/macuxi/fdv/banco-anterior/`.
   - Grava `/etc/macuxi/fdv/banco-gerenciado.env.enc` (`0600`), materializa `/opt/macuxi/{banco,admin}.env` e `certs/dbaas-ca.pem`, atualiza modo TLS em `imagens.env` e recria `api` e `worker`.
   - Valida `/v1/saude` (`"banco":"ok"`) + sanidade da conexão em até **30 segundos**.
   - **Rollback automático ≤ 30 s:** diante de qualquer falha na subida ou na saúde, restaura imediatamente `banco-anterior/`, recria `api` e `worker` no banco antigo, confirma a saúde, audita `rollback` e retorna erro `503 ROLLBACK_EXECUTADO` (`rollback_executado: true`).
7. **`reverter`**: enquanto `banco-anterior/` existir e o banco anterior continuar acessível (validado com TLS + PG 16), reverte atomicamente a configuração sob `/var/lock/macuxi-producao-vm.lock`, recria `api` e `worker`, valida `/v1/saude` em ≤ 30 s e audita `reverter`.

### 3.3. Rotas HTTP da API (`/v1/plataforma/banco/*`)

Todas as rotas respondem com `Cache-Control: private, no-store`, auditam em `plataforma.auditoria_plataforma` (`sa.banco.*`) e exigem **exclusivamente perfil Master** (`tipo === 'super_admin'` e `perfil_plataforma === 'superadmin'` — `admin_cliente`, `administrador` e `consulta_equipe` recebem `403 PERFIL_SEM_ACESSO`):

- `GET  /v1/plataforma/banco/status`: combina telemetria SQL real (`SELECT 1` latência, `pg_database_size`, `pg_stat_activity`, `pg_extension` para `vector`, `pg_roles` + `pg_auth_members` + grants do `macuxi_portal`, top 15 tabelas por `pg_total_relation_size`/`reltuples`, contagem e violações de RLS, última migração) + retorno de `status` do `macuxi-fdv-dbctl` (`ultimo_backup_timer`, volume contratado, origem, `pode_reverter`).
- `POST /v1/plataforma/banco/testar`: rate limit 10 req/min por super-admin; valida destino e aciona `testar` no `macuxi-fdv-dbctl`.
- `POST /v1/plataforma/banco/preparar`: aciona `preparar` (exige confirmação forte se `modo_preparo === 'completo'`).
- `POST /v1/plataforma/banco/copiar`: exige **confirmação forte obrigatória** (senha Argon2id do super-admin + código 2FA/TOTP de 6 dígitos quando ativo na conta), exige `confirmar_sobrescrita: true` se o banco destino já tiver dados, e retorna `202` com `operacao_id` e progresso das 4 etapas.
- `GET  /v1/plataforma/banco/operacoes/:id`: consulta o progresso assíncrono em tempo real das 4 etapas da operação.
- `POST /v1/plataforma/banco/ativar`: exige **confirmação forte obrigatória** (senha + 2FA se ativo), valida trava pré-ativação (`testar`/`preparar`/`copiar` concluído) e executa a virada com rollback automático ≤ 30 s.
- `POST /v1/plataforma/banco/reverter`: exige **confirmação forte obrigatória** (senha + 2FA se ativo) e reverte para o banco anterior acessível.

### 3.4. Convivência com Scripts de Deploy e Governança

1. **`scripts/deploy/producao/implantar.sh`**: adquire `flock` exclusivo em `/var/lock/macuxi-producao-vm.lock` (mesma trava do ERP), se `/etc/macuxi/fdv/banco-gerenciado.env.enc` existir chama `/opt/macuxi-fdv-dbctl/materializar.sh fdv` antes de `banco-dbaas.sh`, e após `conferir` executa sonda obrigatória de dentro do contêiner `api` contra `/run/macuxi-fdv-dbctl/fdv.sock` (falha/rollback se `controlador_disponivel: false`).
2. **`scripts/deploy/producao/banco-dbaas.sh`** e **`scripts/deploy/producao/compose.yml`**: passam a respeitar `MACUXI_PG_BANCO` lido de `banco.env` (fallback `macuxi`) e montam `/run/macuxi-fdv-dbctl:/run/macuxi-fdv-dbctl` apenas no contêiner `api`.
3. **`scripts/deploy/producao/preparar-vm.sh`**: instala Node.js 22 LTS e `postgresql-client-16` (idempotente), garante grupo GID `1000`, cria `/etc/macuxi/fdv` e `/var/log/macuxi-fdv-dbctl`, migra ou gera `/etc/macuxi/fdv/dbctl-master.key` (`0600`), instala `/opt/macuxi-fdv-dbctl/{servidor.mjs,materializar.sh}`, remove unit legada `macuxi-dbctl.service`, ativa `macuxi-fdv-dbctl.service` e valida o socket JSON `status`.
4. **`.github/workflows/producao-publicar.yml` (PR de governança separado, `Agente: alexandre`):** no passo `"segredos do GitHub na VM"`, testar `test -s /etc/macuxi/fdv/banco-gerenciado.env.enc`; se existir, pular a sobrescrita de `banco.env`, `admin.env` e `certs/dbaas-ca.pem`, emitir `::notice::` e chamar `/opt/macuxi-fdv-dbctl/materializar.sh fdv`.
5. **Escape hatch via SSH:** remover `/etc/macuxi/fdv/banco-gerenciado.env.enc` e `/etc/macuxi/fdv/banco-gerenciado.meta.json` faz o próximo deploy voltar automaticamente aos Secrets `PROD_PG_*` do GitHub.

---

## 4. Consequências

- **Positivas:** visibilidade completa da saúde do PostgreSQL + `pgvector` + RLS no portal; troca e cópia 100% guiadas sem acesso SSH; zero privilégio elevado na API; rollback automático em ≤ 30 s; reversão manual segura; auditoria dupla e zero vazamento de credenciais.
- **Trade-offs:** exige um serviço systemd extra mínimo (`macuxi-fdv-dbctl.service`) instalado e validado automaticamente pelo `preparar-vm.sh`, e um pequeno ajuste de governança no workflow `producao-publicar.yml` para prevalência sobre `PROD_PG_*`.
