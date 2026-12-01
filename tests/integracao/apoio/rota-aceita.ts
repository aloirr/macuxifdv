/**
 * Rota `superAdmin: 'aceita'`, superfície `bko`, usada pelos testes do portal (T-0091, T-0093, T-0176) para provar tenant,
 * sessão, empresa escolhida, filial e licença. Desde a T-0219 (ADR 0086) o Core ficou sem rota `'aceita'` (o
 * `POST /v1/core/apps/download` saiu), e a constante passa à Integração: `POST /v1/integracao/conector/download` (T-0098,
 * ADR 0037), que exige `conector.gerenciar` e audita cada pedido em `conector.download_link` (a prova do "usuário real").
 *
 * Para responder 200 sem S3, a API sobe com `PACOTES_DE_TESTE` (link fictício do Conector, sem bucket), e a licença da Integração,
 * que a fixture dois-tenants não tem, é ligada em A e B (tenant e perfil `admin`) por `licenciarRotaAceita`. Toda recusa do portal (401, 403, 409, 400)
 * vem antes da rota.
 */
import type { ServicoPacotes } from '@macuxi/platform-sdk';
import type pg from 'pg';
import { A, B } from './api';

export const ROTA_ACEITA = '/v1/integracao/conector/download';
export const CORPO_ROTA_ACEITA = Object.freeze({});
/** Ação de auditoria gravada a cada 200 da rota (com o autor = usuário real da sessão). */
export const AUDITORIA_ROTA_ACEITA = 'conector.download_link';

/** Porta dos pacotes em memória: sempre o mesmo link fictício (nenhum dado do tenant). */
export const PACOTES_DE_TESTE: ServicoPacotes = {
  disponivel: () => true,
  linkDoUltimo: async (produto) => ({
    versao: '1.0.22',
    arquivo: `${produto}-teste-v1.0.22.zip`,
    url: `https://pacotes.teste.macuxi.invalid/${produto}/${produto}-teste-v1.0.22.zip?assinatura=ficticia`,
    expira_em: new Date(Date.now() + 300_000).toISOString(),
  }),
};

/** Liga a licença da Integração nos tenants A e B da fixture (tenant e perfil `admin`; pool admin), para a rota `'aceita'` passar da licença. */
export async function licenciarRotaAceita(admin: pg.Pool): Promise<void> {
  for (const t of [A, B]) {
    await admin.query(
      "insert into plataforma.tenant_modulo (tenant_id, modulo, ativo, plano) values ($1, 'integracao', true, 'piloto') on conflict (tenant_id, modulo) where deleted_at is null do update set ativo = true",
      [t.tenantId],
    );
    await licencaDoPerfilNaRotaAceita(admin, t, true);
  }
}

/** Liga ou desliga só a licença do PERFIL `admin` na Integração (o tenant segue licenciado): prova a licença do perfil do usuário real. */
export async function licencaDoPerfilNaRotaAceita(admin: pg.Pool, t: { tenantId: string }, ativo: boolean): Promise<void> {
  if (ativo)
    await admin.query(
      "insert into plataforma.perfil_modulo (tenant_id, perfil, modulo) select $1, 'admin', 'integracao' where not exists (select 1 from plataforma.perfil_modulo where tenant_id = $1 and perfil = 'admin' and modulo = 'integracao' and deleted_at is null)",
      [t.tenantId],
    );
  else await admin.query("update plataforma.perfil_modulo set deleted_at = now() where tenant_id = $1 and perfil = 'admin' and modulo = 'integracao' and deleted_at is null", [t.tenantId]);
}
