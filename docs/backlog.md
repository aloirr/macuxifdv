# Backlog

> Dono: gerente-projetos. Itens fora do escopo da sprint atual.

## Regra (R-20261107-164646)
Só fica neste arquivo o que o dono do produto autorizou por escrito, com a palavra backlog.

## Itens autorizados que ainda valem
- **Revisão de segurança do login** (07/11, R-20261107-164646): TOTP do time Macuxi e link de definição de senha no lugar de senha por e-mail; o Alexandre revisa quando tudo estiver rodando.
- **Telegram nos recados** (09/11, R-20261109-125750, "Backlog (autorizo)"): aviso de recado, resumo de hora em hora e resposta pelo Telegram (intervalo do passo 4a e `telegram-recado.yml`), sem data. O Telegram recusa com HTTP 403 (bot sem permissão no chat: falta `/start` ou o `TELEGRAM_CHAT_ID` está errado); a correção do aviso (mensagem de erro clara, 429 com nova tentativa, carga em lote numa mensagem) está pronta em `docs/desenho/T-0139-repo-recados/` e não foi publicada. Não mexer nos workflows de Telegram até ele tirar do backlog.
- **Adaptadores do Conector para Firebird e MySQL** (07/11, R-20261107-173950 d): autorizado a ficar fora da fila, sob demanda do 1º cliente que usar.
- **Provisionamento do Dot/Workspace Agent** (30/11, 14h20 Manaus, R-20261128-232443-gerente-projetos): texto literal "D1 backlog". Fica fora da sprint; só volta quando o Alexandre pedir.

## Retirado
- T-0183 (Padronização do BKO, 15/11): coberta pela T-0213 (aprovada em 30/11, F2 a F14). O texto original está no histórico.

Histórico das sprints antigas: [backlog-historico.md](backlog-historico.md).
