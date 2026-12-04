/**
 * Contratos do módulo Integracao: Hub `/integracao/v1` (lotes, entidades canônicas, pedido ao ERP).
 * Fonte da verdade para a API, o Conector (apps/conector) e a geração do OpenAPI publicado.
 */
export * from './base';
export * from './entidades';
export * from './lote';
export * from './pedido';
export * from './cliente-erp';
export * from './conector';
export * from './hub';
export * from './bko';
export * from './monitor-detalhes';
export * from './eventos';
export * from './consulta-cancelamento';
export * from './conector-download';
export * from './api-rest';
