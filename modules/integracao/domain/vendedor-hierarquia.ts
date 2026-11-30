/**
 * T-0214 (ADR 0081, decisão N3): o vendedor pode chegar do ERP com o superior imediato (`supervisor_external_id`) e o gerente
 * (`gerente_external_id`), ambos opcionais e aditivos no v1 (payload antigo segue válido). Função pura: recebe o registro e os códigos
 * de vendedor já conhecidos (os do banco mais os do mesmo lote) e devolve o que o consumidor do Core deve aplicar.
 * Código inexistente ou o próprio vendedor como superior viram AVISO por linha, nunca recusa do vendedor (o vínculo fica como estava).
 * Ausente = não altera (`manter`); `null` ou em branco = limpa (`limpar`).
 * TODO T-0214: a persistência (superior e `acessa_sistema`) depende da migração 0116 (banco-dados); este mapeamento é o ponto único.
 */
import type { AvisoLinha } from '../contracts';

export type AcaoVinculo = 'manter' | 'limpar' | 'definir';
type AvisoSemIndice = Omit<AvisoLinha, 'indice'>;

export interface HierarquiaVendedorEntrada {
  external_id: string;
  supervisor_external_id?: string | null;
  gerente_external_id?: string | null;
}

export interface HierarquiaVendedorMapeada {
  supervisor: AcaoVinculo;
  supervisorExternalId: string | null;
  gerente: AcaoVinculo;
  gerenteExternalId: string | null;
  /** Decisão N3: quem chega pela integração nasce sem acesso ao sistema (não conta licença) até o administrador liberar. */
  acessaSistema: false;
  avisos: AvisoSemIndice[];
}

interface Resolvido {
  acao: AcaoVinculo;
  codigo: string | null;
  aviso: AvisoSemIndice | null;
}

function resolver(
  bruto: string | null | undefined,
  proprio: string,
  conhecidos: ReadonlySet<string>,
  inexistente: 'vendedor_superior_inexistente' | 'vendedor_gerente_inexistente',
  rotulo: string,
): Resolvido {
  if (bruto === undefined) return { acao: 'manter', codigo: null, aviso: null };
  const codigo = (bruto ?? '').trim();
  if (codigo === '') return { acao: 'limpar', codigo: null, aviso: null };
  if (codigo === proprio) {
    return {
      acao: 'manter',
      codigo: null,
      aviso: { external_id: proprio, codigo: 'vendedor_superior_proprio', mensagem: `O vendedor não pode ser o próprio ${rotulo}: vínculo ignorado. Corrija o código no ERP.` },
    };
  }
  if (!conhecidos.has(codigo)) {
    return {
      acao: 'manter',
      codigo: null,
      aviso: { external_id: proprio, codigo: inexistente, mensagem: `Código de ${rotulo} "${codigo}" não existe entre os vendedores: vínculo ignorado. Envie esse cadastro e reenvie o vendedor.` },
    };
  }
  return { acao: 'definir', codigo, aviso: null };
}

export function mapearHierarquiaVendedor(registro: HierarquiaVendedorEntrada, conhecidos: ReadonlySet<string>): HierarquiaVendedorMapeada {
  const s = resolver(registro.supervisor_external_id, registro.external_id, conhecidos, 'vendedor_superior_inexistente', 'supervisor');
  const g = resolver(registro.gerente_external_id, registro.external_id, conhecidos, 'vendedor_gerente_inexistente', 'gerente');
  return {
    supervisor: s.acao,
    supervisorExternalId: s.codigo,
    gerente: g.acao,
    gerenteExternalId: g.codigo,
    acessaSistema: false,
    avisos: [s.aviso, g.aviso].filter((a): a is AvisoSemIndice => a !== null),
  };
}
