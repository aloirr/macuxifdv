/**
 * Módulos instalados na API (os 8 do produto). Cada módulo exporta de `modules/<m>/api/index.ts`
 *   export const moduloApi = definirModuloApi({ manifesto, rotas, sync });   (o `default` também vale)
 * Enquanto o módulo não exporta `moduloApi`, a API conhece só o manifesto (sem rotas): a licença,
 * o registro de sync e as ações já valem. Para instalar um módulo novo: uma linha aqui e o pacote no package.json.
 * Desenho T-0004 §3.
 */
import * as apiCatalogo from '@macuxi/catalogo/api';
import { manifest as catalogo } from '@macuxi/catalogo/manifest';
import * as apiCore from '@macuxi/core/api';
import { manifest as core } from '@macuxi/core/manifest';
import * as apiGestor from '@macuxi/gestor/api';
import { manifest as gestor } from '@macuxi/gestor/manifest';
import { criarModuloApiIntegracao, type OpcoesConexaoErp, type PortaHttpErp } from '@macuxi/integracao/api';
import { manifest as integracao } from '@macuxi/integracao/manifest';
import * as apiPesquisa from '@macuxi/pesquisa/api';
import { manifest as pesquisa } from '@macuxi/pesquisa/manifest';
import { definirModuloApi, type Manifesto, type ModuloApi } from '@macuxi/platform-sdk';
import * as apiPromotor from '@macuxi/promotor/api';
import { manifest as promotor } from '@macuxi/promotor/manifest';
import * as apiTreinamento from '@macuxi/treinamento/api';
import { manifest as treinamento } from '@macuxi/treinamento/manifest';
import * as apiVendedor from '@macuxi/vendedor/api';
import { manifest as vendedor } from '@macuxi/vendedor/manifest';
import { criarReautenticarAdmin, type DepsReautenticarAdmin } from './reautenticar-admin';
import { verificarSenhaAutorizador } from './senha-autorizador';

/** `moduloApi` (ou o `default`) exportado pelo módulo ou, sem ele, só o manifesto. */
export function registroApi(manifesto: Manifesto, exportado: unknown): ModuloApi {
  const e = exportado as { moduloApi?: ModuloApi; default?: ModuloApi } | undefined;
  const m = e?.moduloApi ?? e?.default;
  if (m && m.manifesto.id !== manifesto.id) throw new Error(`moduloApi de ${manifesto.id} aponta para ${m.manifesto.id}`);
  return m ?? definirModuloApi({ manifesto });
}

export interface OpcoesModulosApi extends Omit<DepsReautenticarAdmin, 'segredoPlataforma'> {
  /** Fonte de `MACUXI_CHAVE_SEGREDOS_V<n>` para cifrar/decifrar credenciais do Macuxi ERP (padrão: `() => process.env`). */
  envSegredos?: OpcoesConexaoErp['envSegredos'];
  /** Porta HTTP injetável para testes da conexão com o Macuxi ERP (padrão: anti-SSRF em `@macuxi/integracao/api`). */
  portaHttpErp?: PortaHttpErp;
  /** Invalidação imediata de cache de credencial do Modo 3 ao ativar/rotacionar/desativar via BKO (ADR 0092). */
  aoInvalidarCompatTenant?: (tenantId: string) => void;
}

/**
 * Integração com as portas do `apps/api` (T-0173, T-0212 e T-0227): a senha do autorizador do reprocessamento (RN-INT-16),
 * a reautenticação de quem copia a chave de API (RN-INT-23, ADR 0080) — que no super-admin usa o banco do portal — e o cofre
 * `MACUXI_CHAVE_SEGREDOS_V*` das rotas `/v1/integracao/conexao-erp*` (RN-INT-28, ADR 0089). O segredo da cópia
 * (`MACUXI_HUB_CHAVE_CIFRA`) e as chaves do cofre são lidos a cada chamada; ausentes, a API sobe normalmente e só as rotas
 * dependentes respondem 503.
 */
function moduloIntegracao(
  dep: DepsReautenticarAdmin & Pick<OpcoesModulosApi, 'envSegredos' | 'portaHttpErp' | 'aoInvalidarCompatTenant'>,
): ModuloApi {
  return registroApi(integracao, {
    moduloApi: criarModuloApiIntegracao({
      pepper: () => process.env.MACUXI_HUB_CHAVE_PEPPER,
      cifra: () => process.env.MACUXI_HUB_CHAVE_CIFRA,
      envSegredos: dep.envSegredos ?? (() => process.env),
      ...(dep.portaHttpErp ? { portaHttpErp: dep.portaHttpErp } : {}),
      ...(dep.aoInvalidarCompatTenant ? { aoInvalidarCompatTenant: dep.aoInvalidarCompatTenant } : {}),
      lerCodigoTenant: async (db, tenantId) => {
        const { rows } = await db.query<{ codigo: string }>(
          'select codigo from plataforma.tenant where id = $1 and deleted_at is null limit 1',
          [tenantId],
        );
        return rows[0]?.codigo ?? null;
      },
      reautenticar: criarReautenticarAdmin(dep),
      verificarSenha: verificarSenhaAutorizador,
    }),
  });
}

const segredoPlataforma = () => process.env.MACUXI_JWT_SEGREDO_PLATAFORMA;

/**
 * Os módulos com o banco do portal ligado à reautenticação do super-admin e as portas da integração (a `createApp` chama com o
 * seu). Só a integração muda; os outros são os mesmos objetos de `MODULOS_API`.
 */
export function criarModulosApi(dep: OpcoesModulosApi): readonly ModuloApi[] {
  const integracaoComPortal = moduloIntegracao({ segredoPlataforma, ...dep });
  return MODULOS_API.map((m) => (m.manifesto.id === integracao.id ? integracaoComPortal : m));
}

/** Sem o banco do portal (worker, CLIs): a cópia pelo super-admin responde 503; o admin do cliente confere pelo Core. */
export const MODULOS_API: readonly ModuloApi[] = [
  registroApi(core, apiCore),
  registroApi(catalogo, apiCatalogo),
  registroApi(vendedor, apiVendedor),
  registroApi(promotor, apiPromotor),
  registroApi(gestor, apiGestor),
  registroApi(pesquisa, apiPesquisa),
  registroApi(treinamento, apiTreinamento),
  moduloIntegracao({ portal: null, segredoPlataforma }),
];
