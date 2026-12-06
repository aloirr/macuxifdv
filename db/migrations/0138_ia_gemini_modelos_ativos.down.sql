-- 0138 down — Reversão segura (idempotente): não sobrescreve configurações do Gemini já testadas/ativas.

update plataforma.ia_provedor_config
   set modelo_padrao = 'gemini-2.5-flash-lite',
       modelo_complexo = 'gemini-2.5-flash',
       updated_at = now()
 where provedor = 'gemini'
   and deleted_at is null
   and modelo_padrao = 'gemini-3.5-flash-lite'
   and modelo_complexo = 'gemini-3.8-flash'
   and ultimo_teste_ok is distinct from true;
