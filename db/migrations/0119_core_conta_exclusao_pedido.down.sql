-- 0119_core_conta_exclusao_pedido (down) — volta da 0119 (T-0221, RN-CORE-97). Tira do macuxi_app o DELETE e a política
-- so_anonimizado de core.ponto_trajeto e core.deslocamento_dia (a localização já apagada não volta) e APAGA
-- core.conta_exclusao_pedido com os dados (os pedidos e as decisões se perdem; a anonimização já feita em core.usuario fica).
-- Leva junto índices, gatilho, políticas e grants. Idempotente. Volte antes o código do Core que lê ou grava a tabela ou apaga
-- a localização.

revoke delete on core.deslocamento_dia from macuxi_app;
drop policy if exists so_anonimizado on core.deslocamento_dia;
revoke delete on core.ponto_trajeto from macuxi_app;
drop policy if exists so_anonimizado on core.ponto_trajeto;
drop table if exists core.conta_exclusao_pedido;
