
## T-0089 — pagamento e crédito do cliente
- `core.financeiro_cliente@1` (API e aparelho, offline): `{cliente_id}` → `financeiro` (limite, saldo, `credito_disponivel_erp_cents`, bloqueio, `vencidos_qtd`, `vencidos_cents`, `maior_atraso_dias`, `atualizado_erp_em`) ou `null`. Domain: `domain/pagamento-cliente.ts` (RN-VEN-12/13/25).
- Cliente ganha `prazo_medio_max_dias` e `formas_pagamento` (códigos): pull, `core.cadastro_resumo@1`, consumidor do Hub (ausente = não altera; `null`/`[]` = limpa) e BKO (`PUT /v1/core/clientes/:id/pagamento`, ação `cliente.pagamento_editar`, analista e admin).

## T-0151 — preço de venda e desconto máximo no pull do produto
- `ProdutoSyncSchema` ganha `preco_venda_cents` (nulo = sem preço) e `desconto_maximo_pct` (EFETIVO: do produto, senão o parâmetro `desconto_maximo_produto_pct` do tenant, senão 15), ambos opcionais e aditivos. Mudou o padrão do tenant: `PUT produtos/parametros` toca o `updated_at` dos produtos sem desconto próprio para o aparelho repuxar.

## T-0146 — RN-CORE-40 (indicadores de compra da ficha)
- `domain/cliente360.ts`: `mesNaJanela12`, `compraMediaMesCents` (total da janela de 12 meses ÷ 12, sempre), `semComprasNaJanela` e `resumoSemCompras`. Sem compra na janela, a ficha (Campo, Gestão e BKO) mostra "Sem compras em 12 meses" no lugar dos indicadores. A ficha usa só a janela de 12 meses (o 13º mês do sync fica fora). Selo do cabeçalho só "Bloqueado"; motivo e vencidos ficam no Financeiro.

## T-0149 — filial (RN-CORE-39, ADR 0040)
- Contrato `modules/core/contracts/filial.ts`: `Filial`, rotas do BKO e a consulta `core.filiais@1` (API e aparelho; `cliente_ids`, `external_ids`, `escopo: 'carteira'` → `da_carteira`). Sync: entidade `filial` (tenant) e `ClienteSync.filial_id`; `core.cadastro_resumo@1` traz `clientes[].filial_id` efetiva.
- Domain `domain/filial.ts`: `filialEfetiva`, `validarFilial`, `decidirApagarFilial`, `podeEditarFilialDoCliente`, `rotuloDaFilial`, `filialDoClienteDoErp`.
- API `api/filiais.ts`: `GET/POST/PUT/DELETE /v1/core/filiais` (`filial.ver` todos; `filial.editar` admin e analista) e `PUT /v1/core/clientes/:id/filial` (`cliente.filial_editar`; cliente do ERP recusa com 422 `RN-CORE-39`). Consumidor `integracao.filial.atualizado@1` (adota a padrão `0001` pelo código) e `filial_external_id` no consumidor do cliente (ausente não altera, nulo = padrão, desconhecida = `referencia_ausente`).
- BKO: Cadastros › Filiais; linha "Filial" no Cliente 360. Ficha do app: "Filial: 0002 · Boa Vista/RR".

## T-0159 — CNPJ e endereço da filial (RN-CORE-39)
- `core.filiais@1`, o pull `filial` e `/v1/core/filiais` ganham `cnpj` (14 dígitos), `logradouro`, `numero`, `complemento`, `bairro`, `cep` (8 dígitos) e `telefone` (aditivo, opcional na leitura; migração 0059).
- Domain `validarFilial`: CNPJ (dígito verificador) e endereço obrigatórios ao cadastrar/editar o cadastro, com a mensagem do que falta; telefone e complemento opcionais; mudar só situação de filial antiga não exige (`exigirCadastro: false`). `dadosFiscaisDoErp` filtra o que o ERP manda.
- Consumidor `integracao.filial.atualizado@1` grava os campos válidos sem apagar os do BKO. BKO: Cadastros › Filiais com os campos, coluna CNPJ e aviso de cadastro incompleto. O NOT NULL no banco entra depois do preenchimento das filiais existentes.

## T-0147 — fotos do PDV (RN-CORE-38, ADR 0041)
- Contrato `contracts/fotos-pdv.ts`; domain `domain/fotos-pdv.ts` (`PERFIS_DOC_SENSIVEL` = admin, analista, gerente, supervisor; `validarTipoFoto`, `perfisDeLeitura`, `podeAbrirFoto`, `podeEnviarFoto`, `resumoFotos`, `podeVerFotoDoPdv`).
- API `api/fotos-pdv.ts`: tipos em `/v1/core/fotos-tipos` (`foto_tipo.editar`, admin) e `GET /v1/core/clientes/:id/fotos` (`cliente_foto.ver`; `arquivo_id` só nos tipos que o perfil abre). Pull `foto_tipo` (tenant) e `cliente_foto` (carteira, `arquivo_id` nulo no sensível).
- BKO: Cadastros › Fotos do PDV. Ficha do app: seção "Fotos do PDV" (tem/falta, cadeado) e botão "Foto do PDV" (desligado até o shell registrar o visualizador).
- Pendente: push `cliente_foto` e captura (dependem de `perfis_leitura` no SDK e da galeria no shell).
- [Performance e Pesquisa na ficha do cliente](performance-cliente.md) (RN-CORE-50 e 51)
- [Cliente 360 v2: Resumo, Histórico e Documentação](cliente360-v2.md) (T-0186, RN-CORE-40)

## T-0221 — exclusão da conta pedida pelo próprio usuário (RN-CORE-97, ADR 0088)
- Contrato `contracts/conta-exclusao.ts`; domain `domain/conta-exclusao.ts` (`decidirPedidoDeExclusao`, `decidirDecisaoDaExclusao`, `planoDeAnonimizacao`, `ehContaAnonimizada`, `podeAtivarUsuario`); API `api/conta-exclusao.ts`.
- Pedir: `POST /v1/core/conta/exclusao` (BKO logado, ação `conta_exclusao.pedir`, todo perfil) e push `conta_exclusao` do app (offline, UUID do aparelho). O usuário é sempre o da sessão. A rota pública do `apps/api` chama só `pedirExclusaoPublica(banco, { id, email, senha, agora, publicador }, deps?)` (`@macuxi/core/api`): empresa pelo e-mail, as duas conferências de senha do login, `estadoDoLogin` e `avaliarSenhaDoLogin` (senha vencida e usuário bloqueado não gravam), depois `registrarPedidoDeExclusao`; devolve `{ resultado, tenantId }` para o log, sem revelar o e-mail. Textos únicos em `TEXTOS_EXCLUSAO_CONTA` (`apagado`, `guardaLegal`, `naFila`).
- Decidir (só `admin`, ação `conta_exclusao.decidir`): `GET /v1/core/conta/exclusao/solicitacoes?situacao=`, `POST .../solicitacoes/:id/executar` e `.../recusar` (motivo de 10 a 500 letras). Decisão única: de novo, 422 `RN-CORE-97`. O admin não decide o próprio pedido. A recusa chega ao usuário pelo sino.
- Executar, numa transação: login desativado, `sessao_versao + 1`, sessões revogadas, aparelhos sem nome nem token (linha fica por causa da FK da sessão e do bloqueio do aparelho), `ponto_trajeto` e `deslocamento_dia` apagados, foto e contato apagados, nome e e-mail anonimizados (`excluido+<id>@excluido.invalid`), telefone, casa e base nulos. Fica o `external_id`. Eventos `core.usuario.exclusao_pedida@1` (consumido pelo próprio Core: aviso a cada admin) e `core.usuario.anonimizado@1`.
- RN-CORE-97 (d) e RN-CORE-85: "outro administrador" e o aviso do pedido contam só admin ativo com `acessa_sistema`; a conferência pública é a do login (`estadoDoLoginComAcesso`). A anonimização revoga o convite de 1º acesso pendente. O aviso ao admin diz `Decida em Acesso › Pedidos de exclusão.` (sem link: o CHECK `notificacao_link_formato` só aceita rota do app, `/m/...`).
- RN-CORE-97 (g): a carga do ERP (`consumidores-erp-vendedor.ts`) e a reativação no BKO (`PUT usuarios/:id/ativo`, 422) não reativam a conta anonimizada.
- App: item "Excluir minha conta" no menu do Perfil (slot `menu.itens`) e tela `/m/excluir-conta`. BKO: Acesso › Pedidos de exclusão. testIDs em `test-ids.md`.
## T-0217 — sino de notificações do BKO (RN-CORE-93 a RN-CORE-96, ADR 0084)
- Rotas `api/notificacoes-bko.ts` (superfície `bko`, ação `notificacao.ler`, licença do Core, tenant pela sessão): `GET /v1/core/notificacoes/bko?cursor&limite` → `{ itens, nao_lidas, proximo_cursor }` (`notificacao@v1` do SDK; limite 20, máximo 50; cursor `<publicado_em>~<id>`), `POST .../bko/:id/lida` e `POST .../bko/lidas`. Contrato em `packages/platform-sdk/src/comunicado.ts`.
- Lê só `core.comunicado` (uma linha por empresa, escrita pelas `sa_*` do portal) e grava o lido por usuário em `core.comunicado_leitura`. Publicado antes da criação do usuário conta como lido. Comunicado de outra empresa, retirado ou inexistente: 404 `NOTIFICACAO_NAO_ENCONTRADA`. Sem a migração 0117: 503 `NOTIFICACOES_INDISPONIVEIS`.
- RN-CORE-96: a recusa do ERP e demais pendências ficam em `core.notificacao` e nunca aparecem no sino.
- Domain `domain/comunicados/`: `comunicadoLido`, `ordenarComunicados`, `limiteDaPagina`, `paginaDeNotificacoes`.
