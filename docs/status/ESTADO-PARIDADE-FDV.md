# Estado da paridade FDV × ERP (01/12/2026, ~09h40 de Manaus)

Pausa pelo limite de uso. Nenhum subagente rodando; nada sem commit nos worktrees (conferido). Todos os branches abaixo estão no `origin`, sem PR aberto por esta sessão. Squash em todo PR, com `Agente: <dono>` no último bloco (alguns commits têm a linha fora do último bloco; o CI aceita a linha em qualquer parte).
Bloqueios desta sessão: sem acesso ao `aloirr/macuxierp` (403) e ao `aloirr/macuxifdv-recados` (403; nenhum recado enviado).

## 1. T-0224 — kit (itens 4, 14, P4b): PRONTO PARA MERGE (corretor, marca e engenheiro liberaram)
| Ordem | Branch | Commits (do dono, em ordem) | Depende de |
|---|---|---|---|
| 1 | `nuvem/T-0224-designer-ux-kit-colunas` (designer-ux) | 31e0286dc6530e71475c57fce3b8f772cb97e712, abe33c587bb423298f599879f4d1d55b4cd727a2, cb7203d696339cad655031c9c6c5c90280c240b9, c9e78ccfba01be46daa31babf1ab98305fd7e4c7, 810168be9b38ebe34e3b9cae07175aea3bb7b923 | — |
| 2 | `nuvem/T-0224-testes-kit-e2e` (testes) | a33737429ac71804f06bb80f15d87e049367a519, ffe172464ddb8baa3e434594c437d453764b330d, 8c26d8154bb09118eb8103cd52cf9b5eedc68d30 | 1 |
| 3 | `nuvem/T-0224-engenheiro-apps-kit-e2e` (engenheiro-apps) | 347f39a10f55440912e0878b405c303bc80bd2d9, d28acdfabdc4f029ad4d4207c83d035ee4d699e2, 418fc1d9c4e3ec4821432dd0c1c45b5f77c35ad8 | 1 |
| 4 | `nuvem/T-0224-engenheiro-software-kit` | 3565e51825c3130ec7efad275683b1cccb9a7973, 1bad53322072d4847cfab32ecc930f8f41233549 | 1 |
| 5 | `nuvem/T-0224-design-de-marca-kit` | 361f282bb8b8f4e0e13db82d2188283b34e3ff32, 1c7c28e6d62df9a19881be01bdfecb7e36244ebb, 71c0661cefe50c2648397c0ad271da056e67f0eb, 6afb19a83c33b16aafd94963eaad34265f6f36c7 | 1 |
| 6 | `nuvem/T-0224-corretor-redundancias-kit` | 2f54ee619b5b1c17fb68f41b85224daec30c5765, a7774a8e9d5998826da21d5058f5f7b109bf90e2, 4aba9dce6e3ef0416a946bfbf24bf89243591ade, 832e7ff6a5b4c1ea4ee9bd261d85320247481a28, 19575da2f713a4478507db2fa045eeb6d103ba48 | 1–5 |
Validação: kit-cadastro 14/14; `@macuxi/ui` 853; `apps/web` 689; portal-zerar:78 4/4. Falham fora do kit (item à parte, engenheiro-apps): portal-zerar:229 (elemento inexistente no main) e portal-integracao:251 (admin não chega à aba Integração). Lote seguinte: RD-4045, RD-4096–4100 do parecer do kit (números colidem com o parecer da T-0226: renumerar). CI: Playwright pede Chromium 1194 (sessão usou 1243). Aviso de vulnerabilidade do Next.js no `next dev` (engenheiro-software decide).

## 2. T-0224 — itens 5 e 9 e fase 2
| Frente | Branch | Head | Falta |
|---|---|---|---|
| Item 5 (servidor) | `nuvem/T-0224-modulo-integracao-colunas` | 75e84a5842947eb340b955ac1b8914dfca8d8a9d | tela (Situação por cadastro, De-para, lote) depois do kit |
| Item 9 (migração 0122) | `nuvem/T-0224-banco-dados-pedido-composicao` | 54d3fe695be221b29a058c29aadf0a829a291c6c | decidir: entra depois das 0119–0121 da T-0221 (recomendado) ou renumera |
| Item 9 (servidor) | `nuvem/T-0224-modulo-vendedor-pedidos-colunas` | ce69184554cad1a0ea14373d21d4c5e898670251 | tela de 18 colunas depois do kit; PR depois da migração |
| Plano e doc 03 (RN-VEN-50, exceção RN-VEN-43) | `nuvem/T-0224-gerente-projetos-plano` | c9ba1823cd8c9d70f585603a9501289a2697475c | PR de docs |
| Fase 2 (item 4 nos módulos) | — | — | depois do kit: core, catálogo, promotor, pesquisa, treinamento, vendedor; 6 `RodapeCadastro` soltos com `linhasComAcoes` |
| Teste instável pre-venda | `nuvem/T-0224-modulo-vendedor-pre-venda-mock` · revisões `nuvem/T-0224-engenheiro-software-pre-venda`, `nuvem/T-0224-corretor-redundancias-pre-venda` | 4c17894297dc75efc1781a7d576a4e8e5ecd3e9a · 739520e86fb4118db42df64cc009da282fae933d · 9d8a63396034a203180bb226d46916281fa17f1c | pronto para merge |
| Simulação e desenho anteriores | `nuvem/T-0224-engenheiro-software-desenho` (ab487d85b…, item 6/12/13 e EQ1) | ab487d85b1c2ddb4c5673673ed07cd2a071b6e84 | PR de docs (EQ1 substituído pela T-0226 onde conflitar) |

## 3. T-0225 — BM2 (gaveta ☰) e EQ1
- Simulação e regra §5.9 (só §5.9 e checklist 13): `nuvem/T-0225-designer-ux-bm1-menu` @ 922c9beb385917fbc27f5d8286fda16e4e6540c6; pareceres `nuvem/T-0225-design-de-marca-parecer` @ bb9bc99745f0d4301e703c16061a5353b9244adf e `nuvem/T-0225-corretor-redundancias-parecer` @ 6fc47fa1bea34194aa7ea34ea941d526b4db7168; tarefa `nuvem/T-0225-gerente-projetos-tarefa` @ be61a4288d2fe4da131a6ee5f4deb8827814fabd (tira o app iPhone do doc 01).
- Falta: "aprovado" do dono (decisões 1, 4, 7 da T-0225 e 1–6 do EQ1); código depois da T-0222 e da T-0223 (ainda fora do main).

## 4. T-0226 — login único + casca do ERP + MN1–MN3
- Tarefa e estado: `nuvem/T-0226-gerente-projetos-tarefa` @ b1b85f08bfa5b46d2cf03490415b420b540ef2ad.
- Desenho e Emenda 2 da ADR 0031: `nuvem/T-0226-engenheiro-software-login-unico` @ ab03d43bedf8e830d71e1711d67992425efcfac9 (duas sessões, um `/login`; `POST /v1/auth/entrar` no core; sem migração; super-admin sem empresa = 422).
- Simulação (liberada): `nuvem/T-0226-designer-ux-simulacao` @ eae6c65f633270f64ad3182add89ea71b8b34605; pareceres marca `nuvem/T-0226-design-de-marca-parecer` @ a06815f31f73bc4b16a3b9db544f9fd76c75b209 e corretor `nuvem/T-0226-corretor-redundancias-parecer` @ 5eb4d0cb92a716b5292512aa650f6d60bf774358.
- MN1–MN3 aprovados: Plataforma = Auditoria, Empresas, Frases da carga, Integração, Notificações, Usuários (Perfis só Master); Comunicados → Notificações; Diagnósticos dentro de Integração.
- Falta: "aprovado" do dono (decisões 1–4 da simulação; corte v1.0.48 = login único + redirecionamentos, v1.0.49 = casca do ERP); código: SDK `app+portal` → `auth/entrar` (modulo-core) → 4a (engenheiro-apps). Estimativa +15%: 1.386 min (login) + ~1.200 min (casca/telas).

## 5. Agentes do ERP no FDV
Não feito: `.claude/agents/*` é do Alexandre e esta sessão não lê o ERP. Próximo passo: com o ERP legível, o gerente monta o patch em `.coord/` (com `git apply --check`); a aplicação no branch `alexandre/...` fica com o Alexandre ou a BAP Central. Conferir o número da tarefa (T-0221 é a da Play Store).

## 6. TST-0019 (app Campo)
Diagnóstico: `nuvem/TST-0019-gerente-projetos-diagnostico` @ 5ebe63ef09c6efae1899e2f17e29769aef930747 (`docs/status/2026-12-01-tst-0019-diagnostico.md`). Hipótese: 426 `APP_DESATUALIZADO` no meio do uso só marca o bloqueio (tela troca na próxima entrada); a passada de sincronização não tem teto nem erro na tela; Início sem dados. Correção proposta por dono (engenheiro-apps, modulo-core, testes, engenheiro-software). Nada corrigido.

## 7. T-0221 (Play Store) e migrações
As migrações 0119–0121 estão nos branches da T-0221 (fora do main); a 0122 da T-0224 depende delas. A Play Store ficou para depois da paridade, por pedido do dono.
