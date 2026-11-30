# Backlog

> Dono: gerente-projetos. Itens fora do escopo da sprint atual.

## Regra (R-20261107-164646)
Só fica neste arquivo o que o dono do produto autorizou por escrito, com a palavra backlog.

## Itens autorizados que ainda valem
- **Sininho de notificações, rodapé legal e página oficial de download** (Alexandre, 30/11/2026 ~15h35, literal: "Coloque no backlog um sistema de sininho no erp e no fdv igual no app fdv. lá será enviado as notificações e avisos do sistemas, lançamento dos novos apps e lançamento das novas versoes do erp, e etc. coloque também o rodapé com os avisos legais no erp e no fdv, hoje não tem. no site do fdv, quero em algum lugar ia na tela principal, um botão para ir para tela dos apps e baixar. essa nova tela terá o changelog da versão, histórico, uma area de destaque e o link para baixar as ultimas versões do macuxi campo e macuxi fdv. essa será a pagina oficial de download. voce irá tirar de onde é baixado hoje. simule tudo e mande aqui"). Resumo: (1) sininho no cabeçalho do ERP e do BKO do FDV, igual ao do app, com notificações do sistema, avisos, lançamentos de apps e versões novas do ERP e do FDV (abas Todas/Não lidas/Versões/Avisos, marcar como lidas); (2) rodapé legal em toda página do ERP e do BKO/portal do FDV ("© ano Macuxi · Termos de uso · Política de privacidade · versão"; o FDV já tem o componente RodapeLegal da T-0204/v1.0.44, o ERP precisa ganhar); (3) FDV: atalho na tela inicial do BKO para a página oficial "Apps Macuxi" (destaque da versão, changelog, histórico e download do Macuxi Campo e do Macuxi Gestão), que substitui o "Gerar link do app" atual; o download continua pela RN-CORE-67 (link temporário de 15 min, só administrador da empresa, módulo licenciado, sem rota pública). Simulação enviada em 30/11 (FDV e ERP com o sino, rodapé, página de download em 1366 e 390 px), aguardando aprovação.
- **Revisão de segurança do login** (07/11, R-20261107-164646): TOTP do time Macuxi e link de definição de senha no lugar de senha por e-mail; o Alexandre revisa quando tudo estiver rodando.
- **Telegram nos recados** (09/11, R-20261109-125750, "Backlog (autorizo)"): aviso de recado, resumo de hora em hora e resposta pelo Telegram (intervalo do passo 4a e `telegram-recado.yml`), sem data. O Telegram recusa com HTTP 403 (bot sem permissão no chat: falta `/start` ou o `TELEGRAM_CHAT_ID` está errado); a correção do aviso (mensagem de erro clara, 429 com nova tentativa, carga em lote numa mensagem) está pronta em `docs/desenho/T-0139-repo-recados/` e não foi publicada. Não mexer nos workflows de Telegram até ele tirar do backlog.
- **Adaptadores do Conector para Firebird e MySQL** (07/11, R-20261107-173950 d): autorizado a ficar fora da fila, sob demanda do 1º cliente que usar.
- **Provisionamento do Dot/Workspace Agent** (30/11, 14h20 Manaus, R-20261128-232443-gerente-projetos): texto literal "D1 backlog". Fica fora da sprint; só volta quando o Alexandre pedir.

## Retirado
- T-0183 (Padronização do BKO, 15/11): coberta pela T-0213 (aprovada em 30/11, F2 a F14). O texto original está no histórico.
- Sininho do item "Sininho de notificações, rodapé legal e página oficial de download" (30/11): o sino do FDV virou a T-0217 ("SIM-SINO aprovado", 30/11 ~15h55); o do ERP é a T-0153 do ERP.

Histórico das sprints antigas: [backlog-historico.md](backlog-historico.md).
