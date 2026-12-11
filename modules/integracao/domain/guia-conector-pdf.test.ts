import { describe, expect, it } from 'vitest';
import { gerarPdfGuiaConector, NOME_ARQUIVO_GUIA_CONECTOR } from './guia-conector-pdf';

describe('gerarPdfGuiaConector', () => {
  it('gera PDF 1.4 válido com o passo a passo de instalação mesmo sem link temporário', () => {
    const bytes = gerarPdfGuiaConector();
    const texto = Buffer.from(bytes).toString('latin1');
    expect(NOME_ARQUIVO_GUIA_CONECTOR).toBe('macuxi-guia-conector-v1.pdf');
    expect(texto.startsWith('%PDF-1.4\n')).toBe(true);
    expect(texto.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(texto).toContain('Macuxi FDV');
    expect(texto).toContain('Guia do Conector');
    expect(texto).toContain('Instale o Conector no servidor do ERP');
    expect(texto).toContain('Cole o identificador e a chave na configura');
    expect(texto).toContain('Inicie o servi');
    expect(texto).toContain('chave natural limpa do ERP');
    expect(texto).not.toContain('/Subtype /Link');
  });

  it('embute link real clicável (/Subtype /Link /URI), arquivo, versão, tamanho, validade e SHA-256 quando informado', () => {
    const url = 'https://downloads.macuxifdv.com.br/pacotes/macuxi-conector-1.4.2-win64.exe?sig=abc123';
    const sha256 = 'a'.repeat(64);
    const bytes = gerarPdfGuiaConector({
      link: {
        url,
        expira_em: '2026-12-05T15:30:00.000Z',
        versao: '1.4.2',
        arquivo: 'macuxi-conector-1.4.2-win64.exe',
        tamanho_bytes: 18 * 1024 * 1024,
        sha256,
      },
      fuso: 'America/Manaus',
    });
    const texto = Buffer.from(bytes).toString('latin1');
    expect(texto.startsWith('%PDF-1.4\n')).toBe(true);
    expect(texto.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(texto).toContain('/Subtype /Link');
    expect(texto).toContain(`/URI (${url})`);
    expect(texto).toContain('macuxi-conector-1.4.2-win64.exe');
    expect(texto).toContain('1.4.2');
    expect(texto).toContain('18,0 MB');
    expect(texto).toContain('05/12/2026');
    expect(texto).toContain('11:30');
    expect(texto).toContain('America/Manaus');
    expect(texto).toContain(`SHA-256: ${sha256}`);
  });
});
