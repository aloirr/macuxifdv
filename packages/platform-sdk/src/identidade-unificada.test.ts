/**
 * Testes unitários puros de subdomínio único, e-mail corporativo por subdomínio,
 * regra anti-duplicidade ERP ↔ FDV e assinatura/verificação HMAC (T-0250 — Paridade 1:1 com ERP).
 */
import { describe, expect, it } from 'vitest';
import {
  CABECALHOS_IDENTIDADE_HMAC,
  comporEmailCorporativoEmpresa,
  dominioDoEmail,
  emailPertenceAoSubdominio,
  mensagemContaExistenteOutroSistema,
  normalizarSlugSubdominio,
  SlugSubdominioEmpresa,
  SUBDOMINIOS_RESERVADOS,
} from './identidade-unificada';
import {
  assinarRequisicaoIdentidadeHmac,
  verificarRequisicaoIdentidadeHmac,
} from './identidade-hmac';

describe('identidade-unificada FDV (T-0250)', () => {
  it('normaliza nome fantasia em slug_subdominio válido e rejeita reservados', () => {
    expect(normalizarSlugSubdominio('Thathyany Auto Peças Ltda!')).toBe('thathyany-auto-pecas-ltda');
    expect(normalizarSlugSubdominio('  São João Distribuidora  ')).toBe('sao-joao-distribuidora');
    expect(SlugSubdominioEmpresa.safeParse('thathyany').success).toBe(true);
    for (const reservado of SUBDOMINIOS_RESERVADOS) {
      expect(SlugSubdominioEmpresa.safeParse(reservado).success, reservado).toBe(false);
    }
  });

  it('compõe e valida e-mail corporativo exclusivamente sob <slug>.macuxifdv.com.br', () => {
    const email = comporEmailCorporativoEmpresa('Alexandre.Guerreiro', 'thathyany');
    expect(email).toBe('alexandre.guerreiro@thathyany.macuxifdv.com.br');
    expect(emailPertenceAoSubdominio(email, 'thathyany')).toBe(true);
    expect(emailPertenceAoSubdominio(email, 'outra')).toBe(false);
    expect(dominioDoEmail(email)).toBe('thathyany.macuxifdv.com.br');
  });

  it('gera mensagem objetiva de conta existente no outro sistema', () => {
    expect(mensagemContaExistenteOutroSistema('erp', 'Alexandre Guerreiro')).toBe(
      'Conta já cadastrada no Macuxi ERP (Alexandre Guerreiro). Selecione perfil e módulos para liberar o acesso.',
    );
  });

  it('assina e valida requisições HMAC-SHA256 com proteção anti-replay e anti-adulteração', () => {
    const segredo = 'segredo-hmac-identidade-super-seguro-32bytes';
    const agora = 1_765_000_000;
    const { corpoUtf8, cabecalhos } = assinarRequisicaoIdentidadeHmac({
      segredo,
      corpo: { email: 'alexandre@thathyany.macuxifdv.com.br' },
      timestampS: agora,
    });

    expect(
      verificarRequisicaoIdentidadeHmac({
        segredo,
        timestampCabecalho: cabecalhos[CABECALHOS_IDENTIDADE_HMAC.timestamp],
        assinaturaCabecalho: cabecalhos[CABECALHOS_IDENTIDADE_HMAC.assinatura],
        corpoUtf8,
        agoraS: agora + 10,
      }),
    ).toBe(true);

    expect(
      verificarRequisicaoIdentidadeHmac({
        segredo,
        timestampCabecalho: cabecalhos[CABECALHOS_IDENTIDADE_HMAC.timestamp],
        assinaturaCabecalho: cabecalhos[CABECALHOS_IDENTIDADE_HMAC.assinatura],
        corpoUtf8: '{"email":"adulterado@thathyany.macuxifdv.com.br"}',
        agoraS: agora + 10,
      }),
    ).toBe(false);

    expect(
      verificarRequisicaoIdentidadeHmac({
        segredo,
        timestampCabecalho: cabecalhos[CABECALHOS_IDENTIDADE_HMAC.timestamp],
        assinaturaCabecalho: cabecalhos[CABECALHOS_IDENTIDADE_HMAC.assinatura],
        corpoUtf8,
        agoraS: agora + 400,
      }),
    ).toBe(false);
  });
});
