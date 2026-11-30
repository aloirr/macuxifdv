-- 0120_core_conta_exclusao_pedido (down) — volta da 0120 (T-0221, RN-CORE-97). APAGA core.conta_exclusao_pedido com os dados
-- (os pedidos e as decisões se perdem; a anonimização já feita em core.usuario fica). Leva junto índices, gatilho, políticas e
-- grants. Idempotente. Volte antes o código do Core que lê ou grava a tabela.

drop table if exists core.conta_exclusao_pedido;
