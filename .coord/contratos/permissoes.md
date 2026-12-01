# Permissões por perfil de acesso (ADR 0033)

> Dono: engenheiro-software. Código: `packages/platform-sdk/src/permissoes-perfil.ts` (chaves, fábrica, `pode`, limites).
> Valor de fábrica = o abaixo (plataforma) + o `perfis` de cada ação do manifesto do módulo (`acoes`, ADR 0004).
> O tenant muda pela página Perfis de acesso do BKO (só o que mudou fica no banco). Mudar um valor de fábrica de chave existente
> muda os tenants que não a sobrepuseram: avise todos e registre aqui.
> Ninguém compara perfil com nome fixo: consulte `pode(ctx.usuario.perfis, chave, alvo?)` ou declare `acao` na rota.

## Chaves da plataforma (módulo dono: core)

| Chave | Área | Valor | Fábrica | Limite travado |
|---|---|---|---|---|
| `acesso.campo` | acesso | sim/não | vendedor, promotor | — |
| `acesso.gestao` | acesso | sim/não | supervisor, gerente | — |
| `acesso.bko` | acesso | sim/não | gerente, analista, assistente, admin | nunca em base vendedor/promotor/supervisor (RN-CORE-33) |
| `acesso.portal` | acesso | sim/não | admin | só base admin (RN-CORE-33) |
| `dados.escopo` | dados | nível escopo | carteira (vendedor, promotor), equipe (supervisor), equipes_abaixo (gerente), tenant (analista, assistente, admin) | nunca acima do da base (RN-CORE-04) |
| `usuario.criar` | usuarios | sim/não | admin | gestão do último admin (RN-CORE-35, proposta) |
| `usuario.editar` | usuarios | sim/não | admin | idem |
| `usuario.desativar` | usuarios | sim/não, nunca no próprio | admin | idem |
| `senha.redefinir` | usuarios | alvos (códigos de perfil ou `*`) | admin: `*` | nunca o próprio nem perfil de base admin (P7) |
| `perfil.gerir` | usuarios | sim/não | admin | gestão do último admin |

## Limites de tenant (validarAcessoDoTenant, em toda escrita)
- 7 perfis de fábrica presentes e ativos; base do personalizado imutável; código único.
- Todo usuário com ao menos um perfil ativo (RN-CORE-01).
- Sempre um usuário ativo com perfil de base admin, `acesso.bko` e a gestão (`perfil.gerir`, `usuario.criar|editar|desativar`); quem a tem não a tira de si.
- Multiperfil: união; RN-CORE-33 e RN-PRO-01 pela regra mais restritiva (basta um perfil do usuário).

## Ações dos módulos
As do `acoes` de cada `modules/<m>/manifest.ts`, agrupadas por área (`areaDaAcao`). Níveis por ação (pedido, aprovar, metas) entram quando o desenho da página for aprovado.

### Rastreamento (T-0156, ADR 0061, desenho `docs/desenho/tracking.md` §6; a declarar pelo modulo-core no manifesto)
As 3 ações (`trajeto.ver_equipe`, `rastreamento.configurar` e `ausencia.cadastrar`), os perfis de fábrica e o que cada uma deixa ver estão no desenho, §6 (fonte única). A área de cada uma vem do `areaDaAcao` do platform-sdk.

### Supervisor em campo no Gestão (T-0187, ADR 0063, desenho `docs/desenho/T-0187.md` §2; a declarar pelo modulo-core no manifesto)
Ação nova `visita.registrar_gestao` (chave `core.visita.registrar_gestao`), fábrica supervisor e gerente, área Clientes: rota, check-in e checkout no Gestão. Sem ela, o push de visita de supervisor ou gerente volta `rejeitado` com `PERFIL_SEM_ACESSO`. As demais ações do desenho §2 já existem.

### Exclusão da conta pedida pelo próprio usuário (T-0221, RN-CORE-97, ADR 0088; declaradas no manifesto do core; catálogo v3)
- **Novas:** `conta_exclusao.pedir` (todos os 7 perfis, promotor inclusive: não é pedido de venda): pedir a exclusão da PRÓPRIA conta no app (push `conta_exclusao`) e no BKO (`POST /v1/core/conta/exclusao`); o usuário vem sempre do token. `conta_exclusao.decidir` (admin): lista, executar e recusar (`/v1/core/conta/exclusao/solicitacoes*`), decisão única e auditada; o super-admin do portal não decide.
- A página pública (`POST /v1/publico/conta/exclusao`, `apps/api`) não tem ação: sem login, o usuário vem da conferência do e-mail e da senha.
- `CATALOGO_PERMISSOES_VERSAO` 2 → 3 (instantâneo em `apps/api/test/catalogo-permissoes.instantaneo.json`). Pendente do banco-dados: `plataforma.modelo_permissao` v3 e a aplicação do catálogo v3 por tenant (como a 0108 fez com a v2), no mesmo lote; sem ela, todo tenant em `concessao` com `catalogo_aplicado` v2 volta ao motor `base` (`motorDePermissao`: versão aplicada < versão do código) até a v3 ser aplicada.

### Pré-cadastro recusado e campos obrigatórios (v1.0.30, ADR 0069; declaradas no manifesto do core)
- **Novas:** `cliente.pre_cadastro_recusados` (analista, admin): lista e detalhe dos recusados pelo ERP, com motivo, erros por campo e histórico das revisões. `cliente.pre_cadastro_corrigir` (analista, admin): corrigir no BKO e reenviar como revisão nova.
- **Trocadas:** `parametro.campos_obrigatorios` (analista, admin) e `parametro.campos_obrigatorios_editar` (só admin) no lugar de `parametro.pre_cadastro` e `parametro.pre_cadastro_editar` (v1.0.28), com a lista única de Parâmetros › Clientes (RN-CORE-16, RN-CORE-79).
- `cliente.pre_cadastrar` continua; passa a cobrir também a correção do recusado da própria carteira pelo app (RN-CORE-78).
