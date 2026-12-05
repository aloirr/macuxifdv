/**
 * `GET /integracao/v1/guia-conector.pdf`: Guia do Conector em PDF (público, sem token, espelhando `guia.pdf`).
 * O portal autenticado também pode servir a versão personalizada com o link temporário real de download do Conector.
 */
import type { RotaPublica } from '@macuxi/platform-sdk';
import { gerarPdfGuiaConector, NOME_ARQUIVO_GUIA_CONECTOR } from '../domain/guia-conector-pdf';

const PDF = Buffer.from(gerarPdfGuiaConector());

export const rotaGuiaConectorPdf: RotaPublica = {
  metodo: 'GET',
  caminho: 'guia-conector.pdf',
  limite: { max: 60, janelaMs: 60_000 },
  cache: { maxAgeSegundos: 3600 },
  tipoConteudo: 'application/pdf',
  nomeArquivo: NOME_ARQUIVO_GUIA_CONECTOR,
  executar: async () => PDF,
};
