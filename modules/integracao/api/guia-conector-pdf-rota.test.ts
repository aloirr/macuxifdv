import { describe, expect, it } from 'vitest';
import { rotaGuiaConectorPdf } from './guia-conector-pdf-rota';

describe('guia-conector.pdf público', () => {
  it('devolve um PDF 1.4 válido com o passo a passo de instalação do Conector', async () => {
    expect(rotaGuiaConectorPdf).toMatchObject({
      metodo: 'GET',
      caminho: 'guia-conector.pdf',
      tipoConteudo: 'application/pdf',
      nomeArquivo: 'macuxi-guia-conector-v1.pdf',
    });
    const corpo = (await rotaGuiaConectorPdf.executar({} as never)) as Buffer;
    const texto = corpo.toString('latin1');
    expect(texto.startsWith('%PDF-1.4\n')).toBe(true);
    expect(texto.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(texto).toContain('Guia do Conector');
  });
});
