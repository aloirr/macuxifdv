/**
 * Testes unitários puros da cifra AES-256-GCM + HKDF-SHA256 + AAD da conexão Macuxi ERP (RN-INT-28)
 * e do cliente HTTP autenticado (`chamarApiErp`, sem rede real).
 */
import { describe, expect, it, vi } from 'vitest';
import { HKDF_ERP_REST_CHAVE_API, HKDF_ERP_REST_WEBHOOK_SEGREDO } from '@macuxi/platform-sdk';
import { ErroHttpSaida } from '@macuxi/platform-sdk/http-saida';
import {
  carregarChavesConexaoErp,
  cifrarSegredoConexaoErp,
  decifrarSegredoConexaoErp,
  gerarSegredoWebhookErp,
} from './cifra-conexao-erp';
import { chamarApiErp, type PortaHttpErp } from './cliente-http-erp';

const CHAVE_V1_HEX = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const CHAVE_V2_HEX = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
const TENANT_A = '11111111-1111-4111-8111-111111111111';
const TENANT_B = '22222222-2222-4222-8222-222222222222';
const CONEXAO_1 = '33333333-3333-4333-8333-333333333333';
const CONEXAO_2 = '44444444-4444-4444-8444-444444444444';

describe('RN-INT-28: cifra AES-256-GCM + HKDF-SHA256 + AAD em integracao.conexao_erp_rest', () => {
  it('RN-INT-28: cifra com HKDF e decifra apenas com a mesma finalidade, tenant_id, conexao_id e versão', () => {
    const chaves = carregarChavesConexaoErp({ MACUXI_CHAVE_SEGREDOS_V1: CHAVE_V1_HEX })!;
    expect(chaves).not.toBeNull();

    const segredo = 'mxe_chave_super_secreta_1234567890';
    const cifrado = cifrarSegredoConexaoErp(chaves, {
      tenantId: TENANT_A,
      conexaoId: CONEXAO_1,
      finalidade: HKDF_ERP_REST_CHAVE_API,
      segredo,
    });
    expect(cifrado.iv.length).toBe(12);
    expect(cifrado.tag.length).toBe(16);
    expect(cifrado.versao).toBe(1);

    // Mesmos parâmetros → abre
    expect(
      decifrarSegredoConexaoErp(chaves, {
        tenantId: TENANT_A,
        conexaoId: CONEXAO_1,
        finalidade: HKDF_ERP_REST_CHAVE_API,
        ...cifrado,
      }),
    ).toBe(segredo);

    // Finalidade HKDF trocada → falha (isolamento criptográfico entre chave_api e webhook_segredo)
    expect(
      decifrarSegredoConexaoErp(chaves, {
        tenantId: TENANT_A,
        conexaoId: CONEXAO_1,
        finalidade: HKDF_ERP_REST_WEBHOOK_SEGREDO,
        ...cifrado,
      }),
    ).toBeNull();

    // Outro tenant (AAD diferente) → falha
    expect(
      decifrarSegredoConexaoErp(chaves, {
        tenantId: TENANT_B,
        conexaoId: CONEXAO_1,
        finalidade: HKDF_ERP_REST_CHAVE_API,
        ...cifrado,
      }),
    ).toBeNull();

    // Outra conexão (AAD diferente) → falha
    expect(
      decifrarSegredoConexaoErp(chaves, {
        tenantId: TENANT_A,
        conexaoId: CONEXAO_2,
        finalidade: HKDF_ERP_REST_CHAVE_API,
        ...cifrado,
      }),
    ).toBeNull();

    // Tag adulterada → falha
    const tagAdulterada = Buffer.from(cifrado.tag);
    tagAdulterada[0] = tagAdulterada[0]! ^ 0xff;
    expect(
      decifrarSegredoConexaoErp(chaves, {
        tenantId: TENANT_A,
        conexaoId: CONEXAO_1,
        finalidade: HKDF_ERP_REST_CHAVE_API,
        ...cifrado,
        tag: tagAdulterada,
      }),
    ).toBeNull();
  });

  it('RN-INT-28: suporta rotação de chave-mestra (v2 cifra, v1 continua decifrando) e gera segredo whsec_', () => {
    const chavesV1 = carregarChavesConexaoErp({ MACUXI_CHAVE_SEGREDOS_V1: CHAVE_V1_HEX })!;
    const chavesV2 = carregarChavesConexaoErp({
      MACUXI_CHAVE_SEGREDOS_V1: CHAVE_V1_HEX,
      MACUXI_CHAVE_SEGREDOS_V2: CHAVE_V2_HEX,
    })!;

    const segredo = gerarSegredoWebhookErp();
    expect(segredo).toMatch(/^whsec_[0-9a-f]{48}$/);

    const cifV1 = cifrarSegredoConexaoErp(chavesV1, {
      tenantId: TENANT_A,
      conexaoId: CONEXAO_1,
      finalidade: HKDF_ERP_REST_WEBHOOK_SEGREDO,
      segredo,
    });
    expect(cifV1.versao).toBe(1);
    expect(
      decifrarSegredoConexaoErp(chavesV2, {
        tenantId: TENANT_A,
        conexaoId: CONEXAO_1,
        finalidade: HKDF_ERP_REST_WEBHOOK_SEGREDO,
        ...cifV1,
      }),
    ).toBe(segredo);

    const cifV2 = cifrarSegredoConexaoErp(chavesV2, {
      tenantId: TENANT_A,
      conexaoId: CONEXAO_1,
      finalidade: HKDF_ERP_REST_WEBHOOK_SEGREDO,
      segredo,
    });
    expect(cifV2.versao).toBe(2);
    expect(carregarChavesConexaoErp({})).toBeNull();
  });
});

describe('RN-INT-28: chamarApiErp envia Bearer + X-Macuxi-Conector-Id e não vaza corpo em erros', () => {
  it('RN-INT-28: envia cabeçalhos canônicos e trata 403 ESCOPO_INSUFICIENTE e erro SSRF/rede', async () => {
    const porta = vi.fn<PortaHttpErp>().mockResolvedValueOnce({
      status: 403,
      cabecalhos: {},
      corpoTexto: JSON.stringify({ codigo: 'ESCOPO_INSUFICIENTE', mensagem: 'corpo sensível qualquer' }),
    });

    const r403 = await chamarApiErp(porta, {
      urlBase: 'https://erp.macuxifdv.com.br/',
      caminho: '/v1/filiais',
      query: { limite: 1 },
      metodo: 'GET',
      chaveApi: 'mxe_chave_1234567890',
      conectorId: 'macuxi-erp-01',
    });
    expect(porta).toHaveBeenCalledWith(
      expect.objectContaining({
        metodo: 'GET',
        url: 'https://erp.macuxifdv.com.br/v1/filiais?limite=1',
        cabecalhos: expect.objectContaining({
          authorization: 'Bearer mxe_chave_1234567890',
          'x-macuxi-conector-id': 'macuxi-erp-01',
        }),
      }),
    );
    expect(r403.ok).toBe(false);
    expect(r403.status).toBe(403);
    expect(r403.codigoErroErp).toBe('ESCOPO_INSUFICIENTE');

    const portaErro = vi.fn<PortaHttpErp>().mockRejectedValueOnce(new ErroHttpSaida('DESTINO_BLOQUEADO', '127.0.0.1'));
    const rSsrf = await chamarApiErp(portaErro, {
      urlBase: 'https://erp.macuxifdv.com.br',
      caminho: '/v1/filiais',
      metodo: 'GET',
      chaveApi: 'mxe_chave_1234567890',
      conectorId: 'macuxi-erp-01',
    });
    expect(rSsrf.ok).toBe(false);
    expect(rSsrf.status).toBeNull();
    expect(rSsrf.codigoErroRede).toBe('DESTINO_BLOQUEADO');
  });
});
