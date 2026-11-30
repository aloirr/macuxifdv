# Hierarquia por superior imediato, acesso ao sistema, histórico da carteira e fotografia (0116 e 0117)

Dono: banco-dados. Tarefa T-0214 (v1.0.46), ADR 0081, desenho `docs/desenho/T-0214.md` §3. Regras: RN-CORE-83 a RN-CORE-88.
Teste: `db/testes/hierarquia-superior.db.test.ts`. Diagnóstico: `db/scripts/diagnostico-0116.sql`.
Este arquivo reúne o dicionário das duas migrações até a etapa B da T-0214, quando os trechos de `core` e `plataforma` passam
para `docs/banco/core.md` e `docs/banco/plataforma.md` (travados pela v1.0.44 até o merge dela). O do Vendedor já está em
`docs/banco/vendedor.md`.

## 0116 — `0116_core_hierarquia_superior_acesso_carteira`

### `core.usuario` (colunas novas)
| Coluna | Tipo | Regra |
|---|---|---|
| `superior_id` | uuid nulo | Superior imediato; **fonte** da hierarquia. FK composta `usuario_superior_fk` (mesmo tenant); CHECK `usuario_superior_nao_proprio`; índice `usuario_superior_ix (tenant_id, superior_id)` dos vivos. Cargo aceito no superior: regra do domain/API (RN-CORE-83); o banco confere só tenant, o próprio e o ciclo. |
| `acessa_sistema` | boolean not null default true | Sem acesso: não entra, não conta licença (`licencas_em_uso`), não conta como admin (`usuario_admin_com_gestao`), não entra no portal (`usuario_entra_no_portal`). RN-CORE-85. |

`macuxi_leitura`: SELECT nas duas colunas (SELECT por coluna desde a 0078).

**Backfill.** `superior_id` = `core.superior_pela_equipe` (a derivação da view da 0069: quem chefia equipe viva e ativa, a de
menor id, recebe o responsável da equipe-pai viva; os demais, o responsável da equipe viva de `equipe_id`; nunca o próprio).
Ciclo vindo da árvore de equipes: o superior do membro de menor id do ciclo fica nulo. `acessa_sistema = false` só para quem
nunca entrou e não entra sem ação do admin (sem senha, sem senha temporária, sem último login, sem convite vivo), exceto o admin
com a gestão do acesso. Os dois backfills não andam `updated_at`.

### Projeção `core.equipe` ← `superior_id`
Gatilhos de restrição adiados (COMMIT), função `core.hierarquia_projetar()` (SECURITY DEFINER, sem EXECUTE para ninguém):
`usuario_projetar_hierarquia` (insert; update de `superior_id`, `perfil`, `ativo`, `deleted_at`),
`usuario_perfil_projetar_hierarquia` (insert; update de `perfil_id`, `deleted_at`) e `perfil_projetar_hierarquia` (update de
`cargo`). Para o usuário gravado e os subordinados diretos dele:

| Invariante | O banco mantém |
|---|---|
| I1 vendedor, promotor | `equipe_id` = a equipe chefiada pelo superior (nula sem superior). |
| I2 supervisor, gerente | chefia uma equipe viva e ativa (sem nenhuma, cria `uuid_de_chave(tenant:core.equipe:usuario)`, nome "Equipe de <nome curto ou nome>"); `equipe_pai_id` = a equipe chefiada pelo superior; `equipe_id` = a dele. |
| I3 administrativo | `equipe_id` nulo. |
| I4 | subir por `superior_id` termina em até 10 passos sem repetir; senão `23514 usuario_superior_ciclo`, hint `RN-CORE-83`. |

Linha já coerente (a equipe dá o mesmo superior e o supervisor/gerente chefia uma equipe) não muda.

**Tradução do jeito antigo** (até a etapa B, para o código do Core, a fixture e os seeds que ainda gravam pela equipe): gatilhos
imediatos `usuario_hierarquia_legado` (BEFORE insert/update de `equipe_id`: grava `superior_id` pela equipe quando a mesma gravação
não trouxe `superior_id`) e `equipe_hierarquia_legado` (AFTER insert/update de `responsavel_id`, `equipe_pai_id`, `deleted_at`,
`ativo`: refaz o superior do responsável antigo e novo, dos membros e dos responsáveis das filhas). As gravações da projeção levam a
marca `app.hierarquia_projecao = '1'` e não voltam pela tradução. Sai numa migração futura, quando nenhum gravador usar a equipe.

`usuario_conferir_promotor` (0069) passa a disparar também no update de `superior_id`; `core.conferir_promotores` sai logo
no tenant sem promotor vivo, ativo e com equipe (medido: 200 vendedores + 25 chefes numa transação, 6,6 s antes da 0116 e
~5 s depois, com a projeção).

### View `core.v_usuario_hierarquia`
Mesmas 9 colunas da 0069, na mesma ordem e com o mesmo sentido, + 2 no fim:
`tenant_id, usuario_id, perfil_id, cargo, equipe_id, equipe_nome, supervisor_id, gerente_id, updated_at, superior_id, acessa_sistema`.
- `supervisor_id`: o superior do vendedor ou do promotor quando o cargo dele é supervisor.
- `gerente_id`: gerente herdado (RN-CORE-84), o 1º de cargo gerente vivo subindo a partir do superior (até 10 níveis).
- `updated_at`: o maior entre usuário, vínculo, perfil, equipe e a cadeia de superiores.
- `security_invoker`; select do `macuxi_app`.

### Funções
| Função | Para quê | EXECUTE |
|---|---|---|
| `core.cargo_do_usuario(tenant, usuario)` | cargo do perfil vivo | `macuxi_app` |
| `core.equipe_chefiada_por(tenant, usuario)` | equipe viva e ativa chefiada (menor id) | `macuxi_app` |
| `core.superior_pela_equipe(tenant, usuario, equipe)` | superior que a árvore de equipes dá | `macuxi_app` |
| `core.cadeia_de_superiores(tenant, usuario)` | superiores (nivel, usuario_id, cargo, vivo, updated_at) | `macuxi_app` |
| `core.fotografia_da_hierarquia(tenant, usuario)` | `(supervisor_id, gerente_id)` pela RN-CORE-88 | `macuxi_app` |
| `core.situacao_da_cadeia(tenant, usuario)` | `null` \| `ciclo` \| `ciclo_acima` \| `fundo` | ninguém |
| `core.projetar_hierarquia(tenant, usuarios[])` | projeção I1 a I4 | ninguém |

Todas invoker (sob a RLS de quem chama), menos a função de gatilho `core.hierarquia_projetar()`.

**Fotografia (RN-CORE-88):** `supervisor_id` = o próprio, se supervisor; senão o superior, se supervisor; senão nulo.
`gerente_id` = o próprio, se gerente; senão o gerente herdado.

### `core.carteira_movimento` (nova; histórico, só acréscimo, RN-CORE-87)
| Coluna | Tipo | Regra |
|---|---|---|
| `operacao_id` | uuid | id da operação (BKO; evento na carga do ERP; determinístico na migração) |
| `operacao` | text | `transferir`, `acrescentar`, `retirar`, `vincular`, `desvincular`, `erp`, `migracao` |
| `origem` | text | `bko`, `erp`, `csv`, `sistema` |
| `cliente_id`, `usuario_id` | uuid | FKs compostas |
| `papel` | text | `vendedor` \| `promotor` |
| `efeito` | text | `entrou` \| `saiu` |
| `ocorrido_em` | timestamptz | UTC |
| `autor_id` | uuid nulo | FK composta; nulo na carga do ERP e na migração |
| `motivo` | text nulo | 1 a 200 caracteres; sem dado pessoal |

Único `carteira_movimento_uk (tenant_id, operacao_id, cliente_id, usuario_id, papel, efeito)` (reenvio não duplica). Índices
por cliente e por usuário (`ocorrido_em desc`) e por operação. RLS forçado (`isolamento_tenant`, `manutencao`, `leitura`);
`macuxi_app` só SELECT e INSERT. Fora do sync. Backfill: cada `core.carteira` = `entrou` em `coalesce(inicio, created_at)` e, se
apagada, `saiu` em `deleted_at`; `operacao = migracao`, `origem = sistema`.

### `core.meta` (colunas novas)
`supervisor_id`, `gerente_id` (uuid nulos, FKs compostas `meta_supervisor_fk`, `meta_gerente_fk`; índices `meta_supervisor_ix`,
`meta_gerente_ix (tenant_id, x, periodo)` dos vivos). A API grava a fotografia a cada gravação da meta. Backfill das vivas pela
hierarquia do dia, sem andar `updated_at`. Fora do pull.

### `public.hierarquia_conferencia_0116` (conferência)
`supervisor_id` e `gerente_id` da view da 0069 no dia da migração, por usuário. Tabela de controle da migração, como
`public.macuxi_migracao`: fora dos schemas de domínio (sem RLS, sync, espelho Drizzle ou fixture), sem acesso de nenhum papel da
aplicação; só o admin lê, pelo diagnóstico. A empresa fica em `empresa_id` (e não `tenant_id`) para o backup e a exclusão do
tenant (0072) não a tratarem como dado do tenant. Sai numa migração futura.

### Plataforma
- `licencas_em_uso`: conta só `ativo and acessa_sistema` (nos 2 caminhos).
- `usuario_admin_com_gestao`: só quem tem acesso (último admin, RN-CORE-35).
- `usuario_conferir_acesso` (gatilho recriado com `acessa_sistema`): tirar o acesso do último admin = `23514 tenant_ultimo_admin`.
- `usuario_entra_no_portal`: recusa quem está sem acesso.

## 0117 — `0117_vendedor_pedido_fotografia_e_empresa_no_bko`

- `vendedor.pedido.supervisor_id`, `gerente_id`: ver `docs/banco/vendedor.md` ("0117").
- `core.nota_erp.supervisor_id`, `gerente_id` (uuid nulos, FKs compostas `nota_erp_supervisor_fk`, `nota_erp_gerente_fk`;
  índices parciais `nota_erp_supervisor_mes_ix`, `nota_erp_gerente_mes_ix (tenant_id, x, ano_mes)`): **H3, a nota copia o trio do
  pedido** (decisão do dono do produto, 30/11/2026). Backfill: com pedido = o supervisor e o gerente do pedido; sem pedido = a
  fotografia do `usuario_id` da nota no dia. `usuario_id` (vem do ERP) não é reescrito; a divergência com o vendedor do pedido
  sai na consulta 4 do diagnóstico. O consumidor do Core copia do pedido nas notas novas (etapa B).
- `plataforma.dados_da_empresa_atual()` e `plataforma.gravar_dados_da_empresa_atual(p jsonb)`: Empresa › Dados cadastrais no
  BKO, só do `plataforma.tenant_atual()` (sem contexto = 42501), SECURITY DEFINER, EXECUTE só do `macuxi_app`. Mesmas chaves e
  validações da `sa_dados_da_empresa`/`sa_gravar_dados_da_empresa` (0102); a gravação devolve também `campos_alterados` (só os
  nomes) para a auditoria da API. CNPJ, logo e nome fantasia ficam fora.

## Volta
`0117…down.sql` apaga as 2 funções e as colunas do pedido e da nota (perde a fotografia). `0116…down.sql` apaga gatilhos,
funções, `core.carteira_movimento` (perde o histórico gravado pela API), a conferência e as colunas, e volta a view e as funções
da plataforma aos textos da 0069, 0109 e 0046. `core.equipe` e `equipe_id` ficam (coerentes), então o modelo da 0069 volta sem
perda. Volte antes o código que lê as colunas novas.
