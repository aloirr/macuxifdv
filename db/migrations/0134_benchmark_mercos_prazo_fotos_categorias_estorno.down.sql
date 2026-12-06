-- 0134_benchmark_mercos_prazo_fotos_categorias_estorno (down) — reverte 100% da migração 0134 (idempotente).

-- 4. Item 4 — Estorno reversível de faturamento
drop table if exists integracao.pedido_faturamento_nota;

revoke update on vendedor.pedido_faturamento from macuxi_app;
drop index if exists vendedor.pedido_faturamento_nota_ativa_ix;
alter table vendedor.pedido_faturamento drop constraint if exists pedido_faturamento_cancelamento_coerente;
alter table vendedor.pedido_faturamento drop constraint if exists pedido_faturamento_cancelamento_motivo_tamanho;
alter table vendedor.pedido_faturamento drop column if exists cancelamento_motivo;
alter table vendedor.pedido_faturamento drop column if exists cancelamento_evento_id;
alter table vendedor.pedido_faturamento drop column if exists cancelada_em;

-- 3. Item 3 — Restrição/Liberação de categorias por cliente
drop table if exists catalogo.cliente_categoria_liberada;

alter table core.cliente drop column if exists restringir_categorias;

-- 2. Item 2 — Índice de hashes de fotos em catalogo.produto_midia
drop index if exists catalogo.produto_midia_fotos_hash_ix;

-- 1. Item 1 — valor_minimo_cents em vendedor.prazo_pagamento
alter table vendedor.prazo_pagamento drop constraint if exists prazo_pagamento_valor_minimo_nao_negativo;
alter table vendedor.prazo_pagamento drop column if exists valor_minimo_cents;
