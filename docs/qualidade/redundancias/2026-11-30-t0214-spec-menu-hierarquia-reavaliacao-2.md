# Redundâncias: T-0214, segunda reavaliação da especificação visual (30/11/2026, noite de Manaus)

- **Avaliado:** `nuvem/T-0214-designer-ux-spec` @ `2478b8690d7b23355acaac421a6513762c80cafb`, pasta `docs/design/T-0214/`, a partir de um `git archive` no scratchpad, sem checkout. Li o `git diff d2ec3077 2478b869` (14 arquivos: README, `base.css`, `gerar.mjs`, 4 HTML, 6 PNG e o diário do designer-ux) e os prints mudados em 1366 e 390 px.
- **Parecer anterior:** `d2ec3077`, NÃO LIBERADO, RD-3850 a RD-3852 ([relatório](2026-11-30-t0214-spec-menu-hierarquia-reavaliacao.md)).
- **Recados:** não foram gravados, porque o repositório de recados respondeu HTTP 403 nesta sessão. O gerente-projetos repassa este relatório ao designer-ux.

## Parecer

| Dono | Branch | SHA | Parecer |
|---|---|---|---|
| designer-ux | `nuvem/T-0214-designer-ux-spec` | `2478b8690d7b23355acaac421a6513762c80cafb` | **LIBERADO**: RD-3850, RD-3851 e RD-3852 corrigidos; nenhum achado novo nos arquivos mudados. |

## Reteste

| RD | Status | Evidência em 2478b869 |
|---|---|---|
| RD-3850 | corrigido | `gerar.mjs`: `enviar('api')` devolve só `<span class="nota">Pela API</span>`. Prints `empresa-integracao-conector-1366` e `seletor-empresa-aberto-1366`: a linha Estoque mostra só "Pela API", sem caixa, igual ao print a 390 e ao README §4. |
| RD-3851 | corrigido | README §3 (linha 94) e §7 (linha 195): em Plataforma › Empresas, o "Ações ▾" tem **"Zerar a empresa"** · Suspender; `gerar.mjs:348` igual. "Zerar dados" ficou só na base, em Empresa › Integração (README linhas 43, 90 e 121). |
| RD-3852 | corrigido | README §5 (linha 162) e §8: "Para" com **só o nome**. Prints `transferir-carteira-1366/390` ("Júlia Nunes") e `transferir-carteira-para-aberto-1366/390` ("Júlia Nunes", "Otávio Reis"), sem " · Vendedor". O "Nome · Perfil" continua só no "Superior imediato", onde distingue Supervisores e Gerentes. |

## Dados de exemplo (encaminhamento anterior ao testes)
- Coerentes. O README (linha 8) mantém o conjunto único com **23 de 25** e declara uma variante só para o print `usuario-janela-sem-licenca-*`: **25 de 25**, sem licença livre. O §5 (linha 150) descreve o cenário do print: Otávio Reis, hoje sem acesso (`gerar.mjs:118`, acesso `false`, selo "Sem acesso" na lista), recebendo "Sim". O erro "Nenhuma licença livre" bate com 25 de 25, e a janela não repete a contagem, que fica só em Empresa › Licenças.
- O "25 de 25" aparece 2 vezes no README (linha 8, dados de exemplo; linha 150, cenário do print). As seções têm funções diferentes (o conjunto de dados do roteiro e a descrição do print), por isso não catalogo.

## Arquivos mudados sem achado
- **`base.css`, botão desabilitado** (`.btn.pri:disabled`, fundo `#ECEEF1`, texto `#5B6673`): troca a transparência por cor fixa (MC-2008). Não repete nada. O "Transferir 212 clientes" desabilitado sem "Para" escolhido mantém o número, que é o rótulo da ação (já avaliado no RD-3840). A cor é do design-de-marca.
- **Comentário em `gerar.mjs:233`** ("Variante dos dados de exemplo: 25 de 25 ..."): explica a variante no gerador e não vai para a tela. Não é achado.
- **Diário do designer-ux:** uma linha, sem repetição.

## Redundância útil (manter)
Continuam valendo os itens dos pareceres anteriores: o grupo Empresa do portal com as páginas do BKO, com a condição de reaproveitar as peças, e o seletor de empresa junto com o "Abrir" em Plataforma › Empresas.
