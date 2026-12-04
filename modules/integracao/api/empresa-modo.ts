/**
 * Consulta de `integracao.empresa_modo` e trava anti-duplicidade 409 do Hub externo (ADR 0089, RN-INT-24).
 * Ausência de linha em `integracao.empresa_modo` equivale a `hub_proprio` (100% retrocompatível).
 */
import { ErroConector, type ClienteBanco, type ModoIntegracaoEmpresa } from '@macuxi/platform-sdk';
import { avaliarBloqueioEscritaHub, resolverModoIntegracao } from '../domain';

/** Lê o modo vigente da empresa em `integracao.empresa_modo` (ausência de linha = `hub_proprio`). */
export async function lerModoEmpresa(db: ClienteBanco, tenantId: string): Promise<ModoIntegracaoEmpresa> {
  const { rows } = await db.query<{ modo?: unknown }>(
    'select modo from integracao.empresa_modo where tenant_id = $1 and deleted_at is null limit 1',
    [tenantId],
  );
  return resolverModoIntegracao(typeof rows[0]?.modo === 'string' ? rows[0].modo : null);
}

/**
 * Trava anti-duplicidade do Hub externo (`RN-INT-24`):
 * - Leituras e os 3 recursos exclusivos do FDV (`transportadoras`, `tabelas-escalonadas`, `rotas`) seguem liberados;
 * - Em `em_virada_validacao` ou `consumidor_erp_rest`, recusa escritas nos 14 recursos alinhados ao Macuxi ERP
 *   com HTTP `409 Conflict` (`EM_VIRADA_VALIDACAO` ou `MODO_CONSUMIDOR_ERP_ATIVO`).
 */
export async function exigirHubPermitidoPorModo(
  db: ClienteBanco,
  tenantId: string,
  recursoOuEntidade: string,
  operacao: 'leitura' | 'escrita' = 'escrita',
): Promise<void> {
  if (operacao === 'leitura') return;
  const modo = await lerModoEmpresa(db, tenantId);
  const decisao = avaliarBloqueioEscritaHub({ modo, recursoOuEntidade, operacao });
  if (!decisao.permitido) {
    throw new ErroConector(decisao.status, {
      codigo: decisao.codigo,
      mensagem: decisao.mensagem,
      detalhes: decisao.detalhes,
      erros: [...decisao.erros],
    });
  }
}
