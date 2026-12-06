/**
 * Barrel interno da camada isolada de compatibilidade Plug-and-Play maxPedido (ADR 0092, Regra 1).
 * Importado EXCLUSIVAMENTE por `modules/integracao/api/index.ts`.
 */
export {
  CAMINHO_BASE_COMPAT_MAXPEDIDO,
  IDENTIFICADOR_CONECTOR_COMPAT_MAXPEDIDO,
  MAX_REGISTROS_LOTE_COMPAT,
  criarServicoCompatMaxPedido,
  type BancoServicoCompat,
  type ContextoAutenticadoCompat,
  type LogCompat,
  type OpcoesServicoCompat,
  type RespostaHttpCompat,
  type ServicoCompatMaxPedido,
} from './servico-compat';
export { criarRotasBkoCompat, type OpcoesRotasBkoCompat } from './bko-compat';
export {
  CATALOGO_ENDPOINTS_COMPAT,
  resolverEndpointCatalogo,
  type DefinicaoEndpointCompat,
  type DirecaoCompat,
  type ModoTratamentoCompat,
} from './contratos/endpoints-catalogo';
export {
  apenasDigitos,
  centavosParaDecimalReais,
  dataOracleParaCivil,
  decimalOracleParaCentavos,
  decimalOracleParaQuantidade,
  extrairListaRegistrosMaiusculos,
  normalizarChavesMaiusculas,
  normalizarEan,
  normalizarSiglaUnidade,
  sanitizarTextoSemPii,
  timestampOracleParaUtc,
  utcParaLocalSemOffset,
} from './http/normalizador';
export {
  gerarHashSenhaCompat,
  gerarLoginCompat,
  gerarSenhaForteCompat,
  lerPepperCompat,
  LimitadorLoginCompat,
  PARAMETROS_ARGON2_COMPAT,
  verificarSenhaCompat,
  type ParametrosHashCompat,
} from './auth/credencial';
export {
  emitirJwtCompat,
  resolverChavesJwtCompat,
  TTL_JWT_COMPAT_SEGUNDOS,
  verificarJwtCompat,
  type ClaimsJwtCompat,
  type ResultadoVerificacaoJwtCompat,
} from './auth/jwt-compat';
export { mapearPosicaoPedidoErp, traduzirEntradaMaxPedido } from './tradutores/entrada-tradutores';
export { serializarClienteParaObjetoJson, serializarPedidoParaObjetoJson } from './saida/pedidos-clientes';
