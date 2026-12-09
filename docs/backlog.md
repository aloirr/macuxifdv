# Backlog

> Dono: gerente-projetos. Itens fora do escopo da sprint atual.

## Regra (R-20261107-164646)
Só fica neste arquivo o que o dono do produto autorizou por escrito, com a palavra backlog.

## Itens autorizados que ainda valem
- **Revisão de segurança do login** (07/11, R-20261107-164646): TOTP do time Macuxi e link de definição de senha no lugar de senha por e-mail; o Alexandre revisa quando tudo estiver rodando.
- **Adaptadores do Conector para Firebird e MySQL** (07/11, R-20261107-173950 d): autorizado a ficar fora da fila, sob demanda do 1º cliente que usar.
- **Passos manuais externos de infraestrutura** (28/11, R-20261128-001542, com a palavra backlog): corte DNS definitivo de `bko.` e `config.` (redirecionamento para `fdv.macuxifdv.com.br`), token da Cloudflare, aviso do corte, `MACUXI_CHAVE_SEGREDOS_V1` e IP fixo de saída.
- **Relatórios de vendas do gestor no BKO** (30/11/2026 ~19h40, repassado pela sessão-pai; literal: "R2 backlog"): 9 relatórios no BKO do gestor, com filtros de período, filial e vendedor, exportação em Excel e PDF e escopo da hierarquia — vendas por período; por vendedor (com supervisor e gerente); por cliente (curva ABC e quem parou de comprar); por produto (ABC); por filial/UF; pedidos por situação; faturamento (as notas que o ERP devolve); descontos e acréscimos; positivação. Fica fora da sprint; só volta quando o dono do produto pedir.
- **RF-CAT-08: pacote completo de fotos do produto só no Wi-Fi** (Alexandre, 30/11/2026, 21h46 de Manaus, literal: "G1 99 sim / sobem sim / RF-CAT-08 backlog"; T-0205): o app precisa saber o tipo de rede (dependência nova e ADR). Até lá, a galeria baixa a miniatura ao abrir a ficha e a foto inteira só quando a pessoa a abre.
- **Play Store — 5 PRs finais da [T-0221](../.coord/tarefas/T-0221.md)** (Diretriz Executiva 06/12/2026): página `/excluir-conta` (exclusão de conta pelo usuário no web/app), geração de `.aab` assinado no `.github/workflows/android-build.yml` e submissão ao Play Console — entram na fila somente quando o CNPJ/D-U-N-S, a conta Google Play organização e os secrets da chave de upload estiverem abertos pelo Alexandre.

> **Fora da fila (não autorizado como backlog):** eventual emulador literal `/compat/mercos/api` permanece fora da fila (a evolução comercial do benchmark Mercos foi entregue de forma 100% aditiva no contrato canônico `/integracao/v1` em 06/12/2026).

## Retirado
- **Item "Ajuda" (central de documentação futura) no menu do usuário** (`T-0251`, `v1.0.80`, 09/12/2026): entregue em produção como botão `(?)` ao lado do perfil do usuário abrindo a **Biblioteca de Conhecimento** oficial (`https://biblioteca.macuxifdv.com.br`) e a página `/suporte` (envio interno para `suporte@macuxifdv.com.br`).
- **Páginas de Termos de uso e Política de privacidade** (`/termos` e `/privacidade`, [T-0220](../.coord/tarefas/T-0220.md)): já entregues em produção com links ativos no rodapé legal.
- **Sininho de notificações, rodapé legal e página oficial de download** ([T-0204](../.coord/tarefas/T-0204.md), [T-0217](../.coord/tarefas/T-0217.md), [T-0218](../.coord/tarefas/T-0218.md), [T-0219](../.coord/tarefas/T-0219.md)): já entregues em produção (sininho com balão no BKO, rodapé legal em todas as páginas, página oficial "Apps Macuxi" e links permanentes de download dos APKs).
- T-0183 (Padronização do BKO, 15/11): coberta pela T-0213 (aprovada em 30/11, F2 a F14). O texto original está no histórico.
- **Telegram nos recados** (06/12/2026, pedido do Alexandre: "Tire esse telegram recados e dot workspace agent dó backlog do fdv"): removido definitivamente do backlog.
- **Provisionamento do Dot/Workspace Agent** (06/12/2026, pedido do Alexandre: "Tire esse telegram recados e dot workspace agent dó backlog do fdv"): removido definitivamente do backlog.

Histórico das sprints antigas: [backlog-historico.md](backlog-historico.md).
