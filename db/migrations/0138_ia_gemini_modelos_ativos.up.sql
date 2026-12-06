-- 0138 — Atualiza modelos padrão/complexo ativos do provedor Google Gemini (2026) em `plataforma.ia_provedor_config`.
-- Idempotente: migra apenas linhas do Gemini ainda apontando para modelos aposentados/bloqueados
-- (`gemini-2.5-flash-lite`, `gemini-2.5-flash`, `gemini-3.1-pro`) sem teste aprovado (`ultimo_teste_ok IS DISTINCT FROM true`),
-- preservando eventuais chaves legadas antigas que já passaram no teste de conexão.

update plataforma.ia_provedor_config
   set modelo_padrao = 'gemini-3.5-flash-lite',
       modelo_complexo = 'gemini-3.8-flash',
       updated_at = now()
 where provedor = 'gemini'
   and deleted_at is null
   and modelo_padrao in ('gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-3.1-pro')
   and ultimo_teste_ok is distinct from true;
