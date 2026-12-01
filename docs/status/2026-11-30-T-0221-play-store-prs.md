# T-0221 — Play Store (PS1): branches prontos para PR

> Dono: gerente-projetos. 30/11/2026, noite (Manaus). Tarefa: [T-0221](../../.coord/tarefas/T-0221.md).
> Revisão final do engenheiro-software: `docs/desenho/T-0221-revisao.md` §7 (branch do desenho). Parecer do corretor: `docs/qualidade/redundancias/2026-11-30-t0221-play-store.md` §10 (lote LIBERADO). Validação do testes: `docs/testes/T-0221.md`.

## PRs na ordem (base `main` 0f003325 em todos; cada um mescla limpo)

| # | Branch | Head | Dono | Forma | Frase do dono do produto |
|---|---|---|---|---|---|
| 1 | `nuvem/T-0221-gerente-projetos-tarefa` | (este commit) | gerente-projetos | squash | não |
| 2 | `nuvem/T-0221-engenheiro-software-desenho` | c48b312d | engenheiro-software | squash | não |
| 3 | `nuvem/T-0221-banco-dados-conta-exclusao` | f1e0bded | banco-dados | merge sem squash | não |
| 4 | `nuvem/T-0221-engenheiro-software-conta-exclusao-publica` (leva o core 3f559e68) | 2931f7e1 | engenheiro-software + modulo-core | merge sem squash, exceção de vários donos | **sim**, com o SHA exato |
| 5 | `nuvem/T-0221-engenheiro-apps-pagina-excluir-conta` | f90aa258 | engenheiro-apps | squash, depois do 4 | não |
| 6 | `nuvem/T-0221-engenheiro-apps-canal-loja` | bf574240 | engenheiro-apps | squash | não |
| 7 | `nuvem/T-0221-engenheiro-apps-aviso-localizacao` | 0092e86e | engenheiro-apps | squash (contém o 6) | não |
| 8 | `nuvem/T-0221-alexandre-android-aab` | 6fad980a | alexandre (governança) | squash | **sim** |
| 9 | `nuvem/T-0221-designer-ux-ficha-loja` | 9c80150b | designer-ux | squash | não |
| 10 | `nuvem/T-0221-testes-criterios` | c0fd72a3 | testes | squash | não |
| 11 | `nuvem/T-0221-corretor-redundancias-parecer` | 8ff3b0fa | corretor-redundancias | squash | não |
| 12 | `nuvem/T-0221-design-de-marca-parecer` | 7ab09538 | design-de-marca | squash | não |

Migrações: 0119 (pedido de exclusão), 0120 (catálogo de permissões v3) e 0121 (expurgo do avatar), contínuas com a 0118 do main. Os PRs 3 e 4 entram juntos (sem a 0120, a v3 do SDK põe tenants em `concessao` no motor `base`).

## Resultado
- testes: critérios 2, 4 e 8 ✅; 3 ✅ só na guarda (o targetSdk 36 real aparece no 1º AAB). `tests/` 3014 verdes; mobile, web, api, sdk, db e core verdes (Postgres local, Node 24).
- corretor: lote LIBERADO; RD-4049 (só comentário, engenheiro-apps) vai ao lote seguinte.
- engenheiro-software: sem 🔴; 🟡4 aberto = `/privacidade` da T-0220 ainda fora do main (os links do aviso e da página dão 404 até ela entrar).
- design-de-marca: liberado (MC-2108 a MC-2113).

## Depende do dono do produto
1. D-U-N-S da empresa e conta de desenvolvedor Google Play como organização (US$ 25).
2. Chaves de upload (RSA 4096) e os 8 secrets `ANDROID_UPLOAD_*` no GitHub; envio da chave atual dos APKs pelo PEPK (`docs/loja/play-store.md` §4 e §5).
3. OK para o tenant de revisão da loja (dados fictícios) e senha do revisor colada no Play Console.
4. Vídeo de 30 s da localização em segundo plano (roteiro em `docs/design/loja-play/ficha.md`).
5. Aprovação da simulação (`docs/design/loja-play/simulacao.md`): e-mail de suporte, site `macuxifdv.com.br`, frase do banner do Gestão (A ou B; a marca recomenda B), faixa de título e L2 (o escritório vê o trajeto?).
6. Confirmar o host `fdv.macuxifdv.com.br` para `/privacidade` e `/excluir-conta`.
7. Frases de autorização dos PRs 4 e 8.

## Pendências fora da T-0221
- Catálogos de redundância (RD) e de marca (MC) com números repetidos entre tarefas (RD-4017 a 4022 × T-0223; MC-2003 a 2005 e MC-2102 a 2107 no main): reservar a faixa no quadro, como ADR e T-nnnn.
- Caixa de recados com HTTP 403 nesta sessão: nenhum recado da T-0221 foi gravado; diários dos outros agentes sem a linha da T-0221 (o `dono` aponta o gerente, o guardião bloqueia).
