# T-0223 — Ordem alfabética sempre (parecer do corretor-redundancias)

- **Data:** 30/11/2026, noite de Manaus. Uma rodada.
- **Escopo:** diff de cada head contra `origin/main` b9e3e60c9:
  `nuvem/T-0223-engenheiro-software-comparador` 84dd6456, `-designer-ux-ordem-alfabetica` 7f1c54f2, `-modulo-vendedor-ordem`
  d97ed3ef, `-modulo-catalogo-ordem` 6a4970fd, `-engenheiro-apps-ordem` 6e108683, `-modulo-gestor-ordem` 4573cfbb,
  `-modulo-promotor-ordem` dc31cad9, `-modulo-treinamento-ordem` 36372436, `-modulo-integracao-ordem` adf30ad7,
  `-modulo-core-ordem` d49433f8 e o commit cabb7183 de `nuvem/T-0214-modulo-core-telas`. Sem prints (só código e doc).
- **Resultado:** **LIBERADO** (nenhum 🔴). 10 achados médios (🟡) e 4 baixos (🟢): RD-4017 a RD-4030.

## O que foi olhado e está limpo
- **Comparador único:** `compararPtBr`, `ordenarPorRotulo` e `compararValores` moram só em `packages/comum/src/ordem.ts`; o kit
  (`packages/ui/src/comum/ordem.ts`) só reexporta e acrescenta `opcoesNaOrdem`; `compararRotuloMenu` do SDK delega (o nome fica
  pelo ADR 0050). Nenhuma cópia do `Intl.Collator` fora do `comum`.
- **Testes do comparador:** a suíte do `comum` cobre acento, maiúscula, número e vazio; o teste do kit aponta para ela em vez de
  repetir. Os testes novos dos módulos (gestor `linhasAgora`, catálogo `sistemasDisponiveis`, core `FormNovaTarefa`, apps
  `TelaEscolherFilial`) testam a função ou a tela do módulo, não o comparador.
- **`ordem="recebida"`** só onde a ordem tem sentido (Período do ranking, Situação das trilhas, Prazo e "Em nome de", que já
  vem ordenado por grupo e nome do domínio).
- **Selects à mão** (`<select>` fora do `SelectField`) com `ordenarPorRotulo` no core, promotor, treinamento e catálogo: uma
  ordenação só, sem repetir.
- **`ordenarUsuariosDaDemo`** (login do app): **não é código morto**. O `LoginDemo` ainda abre com `EXPO_PUBLIC_API_MODO=demo`
  (mock-api da Fase M), que é outra coisa que a demo da VM desligada pelo ADR 0051. Nenhum workflow liga esse modo: fica
  `manter?` (RD-4030).

## Achados

| ID | Onde | Tipo | O que se repete | Impacto | Severidade | Proposta | Dono |
|---|---|---|---|---|---|---|---|
| RD-4017 | Catálogo: `api/rotas.ts:394, 557, 660, 698, 747`; `domain/arvore.ts:33`, `busca-consulta.ts:121`, `consulta.ts:154`, `conteudo.ts:101`, `estoque.ts:41` (`ordemPorNome`), `exportacao.ts:36`, `veiculo-filtro.ts:15` (`ptBr`), `vitrine.ts:283`; `web/exportacao/layout.ts:25` (`const cmp = compararPtBr`) | código | 13 `localeCompare(…, 'pt-BR')` soltos que refazem o comparador (alguns sem `sensitivity`/`numeric`, então ordenam diferente) e um apelido `cmp` | manutenção; critério 1 da T-0223 ("nenhuma ordenação por `localeCompare` solta") | média | `import { compararPtBr } from '@macuxi/comum/ordem'` e trocar cada `x.localeCompare(y, 'pt-BR'…)` por `compararPtBr(x, y)`; em `layout.ts` usar `compararPtBr` direto, sem o `cmp`; `ordemPorNome` e `ptBr` viram `compararPtBr` | modulo-catalogo |
| RD-4018 | Core: `api/perfis-v2.ts:270`, `api/tarefas.ts:420`, `domain/carteira-cliente.ts:33`, `farol.ts:134`, `filtro-padrao.ts:11`, `fotos-pdv.ts:133`, `inicio.ts:100`, `web/components/documentos/permissoes-panel.tsx:33`, `web/lib/documentos-permissoes.ts:41`, `routes.ts:567`, `rules.ts:28-30`, `hierarquia-usuario.ts:36` (no `nuvem/T-0214-modulo-core-telas`); `web/lib/filial-usuario.ts:18` (`filiaisEmOrdem`) | código | 14 `localeCompare(…, 'pt-BR')` soltos (o `usuarios.ts:125` do `-modulo-core-ordem` já sai no cabb7183); `filiaisEmOrdem` refaz o `ordenarPorRotulo` | manutenção; critério 1 | média | trocar por `compararPtBr`; `filiaisEmOrdem = (f) => ordenarPorRotulo(f, (x) => x.nome)` (o empate já fica na ordem recebida) | modulo-core |
| RD-4019 | Gestor: `domain/numeros.ts:27` | código | `a.localeCompare(b, 'pt-BR', { sensitivity: 'base' })` refaz o comparador | manutenção; critério 1 | média | `compararPtBr(a, b) \|\| (a < b ? -1 : a > b ? 1 : 0)` | modulo-gestor |
| RD-4020 | Treinamento: `domain/painel.ts:128` e `domain/ranking.ts:83` (`compararTexto`) | código | 2 cópias do comparador pt-BR com `sensitivity: 'base'` | manutenção; critério 1 | média | `compararPtBr(a.nome, b.nome) \|\| …` e `compararTexto` delega a `compararPtBr` | modulo-treinamento |
| RD-4021 | Integração: `api/bko-lotes-acoes.ts:106` e `:204` × `web/components/autorizar-reprocessamento.tsx:36` | código | 2 `localeCompare` soltos na API; os autorizadores são ordenados **duas vezes** (API `:106` e tela `:36`) | manutenção; critério 1 | média | API: `compararPtBr`; tela: volta a `const itens = autorizadores.data?.itens ?? []` (a API já entrega ordenado) | modulo-integracao |
| RD-4022 | Integração: `web/lib/apresentacao.ts:44` (`TIPOS_MAPEAMENTO_ORDENADOS`), `apresentacao.test.ts:56-60`, `de-para-page.tsx:139, 259`; `lote-drawer.tsx:103` | código · teste | lista ordenada à parte e o teste dela, para dois `SelectField`, que já ordenam as `<option>` (§4.11); `ordenarPorRotulo(CODIGOS_ERRO_LINHA)` dentro de outro `SelectField` | manutenção (duas ordenações do mesmo seletor) | média | sai `TIPOS_MAPEAMENTO_ORDENADOS` e o teste; `de-para-page.tsx` volta a `TIPOS_MAPEAMENTO.map(…)`; `lote-drawer.tsx` volta a `CODIGOS_ERRO_LINHA.map(…)` | modulo-integracao |
| RD-4023 | Vendedor: `domain/pdf-pedido.ts:391`; `domain/filtro-vendedor.ts:27` × `app/screens/orders-screen.tsx:435`; `app/lib/novo-pedido.ts:403` × `app/components/campo-transportadora.tsx:17` | código | 1 `localeCompare` solto; vendedores e transportadoras ordenados **duas vezes** (domínio e `ListaSuspensa`/`CampoEscolha`, que agora ordenam por padrão) | manutenção | média | `pdf-pedido.ts`: `compararPtBr` (o `numeric` já vem nele); `ListaSuspensa` de `orders-screen.tsx` e `CampoEscolha` de `campo-transportadora.tsx` com `ordem="recebida"`, porque o domínio já ordena (resolve também o "Todos os vendedores", ver defeitos abaixo) | modulo-vendedor |
| RD-4024 | Apps: `apps/web/lib/portal-modulos.ts:14` e `apps/web/components/portal/tela-diagnosticos.tsx:98` | código | 2 `localeCompare(…, 'pt-BR')` soltos; `portal-modulos` reordena o que `modulosContrataveis` já entrega ordenado | manutenção; critério 1 | média | `compararPtBr(a.nome, b.nome)` e `compararPtBr(b, a)` | engenheiro-apps |
| RD-4025 | Catálogo: `web/pages/tabelas-preco-page.tsx:132, 139, 273`; `web/pages/catalogo-page.tsx:549` × `api/rotas.ts:557` | código | `ordenarPorRotulo` dentro de 3 `SelectField` (que já ordenam); marcas concorrentes ordenadas na API e de novo na tela | manutenção | média | `tabelas-preco-page.tsx`: voltar a `tabelas.map(…)`/`filiais.map(…)`; `catalogo-page.tsx:549`: voltar a `marcas.data?.map(…)` (a API ordena) | modulo-catalogo |
| RD-4026 | `docs/design/componentes.md` §4.11, 1º item | doc | "`compararPtBr` (`packages/ui/src/comum/ordem.ts`…)" aponta o kit como fonte, mas a comparação mora em `@macuxi/comum/ordem` e o kit só reexporta; o mesmo item repete a configuração do `Intl.Collator` que está no código | leitura; risco de 2ª cópia | média | "**Uma comparação só**: `compararPtBr` de `@macuxi/comum/ordem` (o kit web e mobile reexporta). Acento e maiúscula não mudam a ordem; "7 dias" vem antes de "30 dias"; empate fica na ordem recebida. …" | designer-ux |
| RD-4027 | `packages/ui/src/comum/ordem.test.ts:41-46` | teste | "data ISO decrescente" testa `compararValores` (do `comum`) e repete o caso de pedidos de `tabela-ordem.test.ts:36-39` | manutenção | baixa (só teste) | sai o `describe('T-0223: ordem da coluna de data da tabela')` e o import de `compararValores` | designer-ux |
| RD-4028 | `packages/ui/src/web/select-ordem.ts:23-38` | código | ordenação estável com índice refeita à mão (`ordenaveis.sort(… \|\| a.i - b.i)`) em vez de `ordenarPorRotulo` | manutenção | baixa | `return [...fixos, ...ordenarPorRotulo(ordenaveis, (o) => o.texto).map((o) => o.no)]` e sai o campo `i` | designer-ux |
| RD-4029 | `modules/promotor/web/lib/web.test.ts:71-76` | teste | testa `ordenarPorRotulo` do `comum` com dados soltos; não toca a `cadastros-page` | manutenção | baixa (só teste) | sai o `describe("ordem dos seletores do cadastro de trade")`, ou passa a renderizar o `FormularioGaveta` com concorrentes fora de ordem | modulo-promotor |
| RD-4030 | `apps/mobile/src/lib/acesso.ts:22-27` (`ordenarUsuariosDaDemo`) e `acesso.test.ts:15-26` | código · teste | função e teste novos só para o `LoginDemo` (mock-api da Fase M, `EXPO_PUBLIC_API_MODO=demo`), que nenhum workflow liga | manutenção | baixa · `manter?` | manter na T-0223 (o modo existe); o gerente decide numa tarefa à parte se o modo da Fase M fica; se sair, saem `LoginDemo`, esta função e o teste | engenheiro-apps |

## Defeitos funcionais vistos (do `testes`, sem catalogar)
1. `modules/vendedor/app/screens/orders-screen.tsx:435`: a `ListaSuspensa` "Vendedor" agora ordena por padrão; a opção
   "Todos os vendedores" (1ª de `opcoesDeVendedor`) passa a ficar no meio dos nomes, entre os que começam por "T". A proposta do
   RD-4023 (`ordem="recebida"`) resolve.
2. `modules/vendedor/app/lib/pull.ts:262`: `condicoesDoCliente` deixou de pôr a condição **padrão** primeiro; o
   `new-order-screen.tsx:294` usa `condicoes[0]` como padrão, então o pedido sem formas no aparelho abre com a 1ª em ordem
   alfabética, não com a padrão do tenant.

## Recados
Sem acesso aos recados nesta sessão (HTTP 403 na caixa). Os achados e os 2 defeitos vão aos donos e ao `testes` pela entrega à
sessão-pai (gerente-projetos).
