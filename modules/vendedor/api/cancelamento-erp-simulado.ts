/**
 * Apoio dos testes de banco (T-0224): resposta simulada de `integracao.cancelamento_erp@1` (RN-VEN-31, T-0138).
 * O pull de pedidos (sync.ts) consulta uma vez por página que tenha pedido enviado/integrado; o banco do teste é compartilhado entre
 * arquivos em paralelo, então qualquer arquivo pode ver pedido enviado de outro e precisa simular a consulta (Integração sem licença = não aceita).
 */
export const NOME_CANCELAMENTO_ERP = 'integracao.cancelamento_erp@1';
export const RESPOSTA_CANCELAMENTO_ERP_RECUSADO = { aceita: false } as const;
