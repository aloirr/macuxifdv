/**
 * Cadastro mínimo do cliente (RN-CORE-16 e RN-CORE-17; T-0060). Funções puras: a integração (Hub), a edição no BKO e a
 * sincronização usam as mesmas. Entrada própria do domain (`DadosCadastro`), a lista de campos vem de contracts/cadastro (fonte única).
 */
import { cnpjValido, cpfValido, tipoDocumento } from '@macuxi/comum';
import { CAMPOS_CADASTRO_CLIENTE, CAMPOS_CADASTRO_FIXOS, CAMPOS_CADASTRO_PADRAO, PARAMETRO_CAMPOS_OBRIGATORIOS, type CampoCadastroCliente, type IndicadorIeDest } from '../contracts/cadastro';

// A lista de campos mora em contracts (fonte única); o domain reexporta.
export { CAMPOS_CADASTRO_CLIENTE, CAMPOS_CADASTRO_PADRAO };
export type { CampoCadastroCliente };

export const ROTULO_CAMPO_CADASTRO: Record<CampoCadastroCliente, string> = {
  razao_social: 'razão social',
  documento: 'CNPJ/CPF',
  inscricao_estadual: 'inscrição estadual',
  logradouro: 'logradouro',
  numero: 'número',
  bairro: 'bairro',
  cidade: 'município',
  uf: 'UF',
  cep: 'CEP',
  nome_fantasia: 'nome fantasia',
  telefone: 'telefone',
  email: 'e-mail',
  complemento: 'complemento',
  geolocalizacao: 'geolocalização',
};

/** Entrada mínima do domain: o que o chamador tiver do cliente; ausente = `undefined`/`null`. */
export interface DadosCadastro {
  razao_social?: string | null;
  /** CNPJ ou CPF, com ou sem máscara. */
  documento?: string | null;
  inscricao_estadual?: string | null;
  ind_ie_dest?: IndicadorIeDest | null;
  logradouro?: string | null;
  numero?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  uf?: string | null;
  cep?: string | null;
  nome_fantasia?: string | null;
  telefone?: string | null;
  email?: string | null;
  complemento?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

export interface ResultadoCadastro {
  completo: boolean;
  campos_faltantes: CampoCadastroCliente[];
}

const UFS = new Set(['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO']);

/**
 * RN-CORE-16: lista efetiva do tenant a partir do parâmetro `cliente.campos_obrigatorios`. Ausente, inválido ou vazio =
 * padrão; códigos desconhecidos são ignorados; razão social e CNPJ/CPF entram sempre (o tenant não pode tirá-los).
 * Resultado sem duplicados, na ordem canônica.
 */
export function camposExigidos(parametro: unknown): CampoCadastroCliente[] {
  const conhecidos = new Set<string>(CAMPOS_CADASTRO_CLIENTE);
  const lista = Array.isArray(parametro) ? parametro.filter((c): c is CampoCadastroCliente => typeof c === 'string' && conhecidos.has(c)) : [];
  return comFixos(lista.length > 0 ? lista : CAMPOS_CADASTRO_PADRAO);
}

/** RN-CORE-16: a lista com razão social e CPF/CNPJ sempre (o tenant não os tira), sem repetir, na ordem canônica. */
export function comFixos(campos: readonly CampoCadastroCliente[]): CampoCadastroCliente[] {
  const conjunto = new Set<CampoCadastroCliente>([...CAMPOS_CADASTRO_FIXOS, ...campos]);
  return CAMPOS_CADASTRO_CLIENTE.filter((c) => conjunto.has(c));
}

/**
 * RN-CORE-16 e RN-CORE-79: lista efetiva lida das linhas da entidade de sync `parametro` (o app, offline). Sem linha viva do módulo
 * `core` vale o padrão; mesma regra de `camposExigidos`.
 */
export function camposExigidosDasLinhas(
  linhas: readonly { modulo: string; chave: string; valor?: unknown; deleted_at?: string | null }[],
): CampoCadastroCliente[] {
  return camposExigidos(linhas.find((x) => x.modulo === 'core' && x.chave === PARAMETRO_CAMPOS_OBRIGATORIOS && !x.deleted_at)?.valor);
}

const preenchido = (v: string | null | undefined): v is string => typeof v === 'string' && v.trim() !== '';
const digitos = (v: string) => v.replace(/\D/g, '');

function campoPreenchido(campo: CampoCadastroCliente, d: DadosCadastro): boolean {
  switch (campo) {
    case 'documento':
      return preenchido(d.documento) && (cnpjValido(d.documento) || cpfValido(d.documento));
    case 'inscricao_estadual': {
      const ie = d.inscricao_estadual?.trim().toUpperCase() ?? '';
      // O ERP valida a IE por UF. Sem indicador preservamos a regra dos conectores antigos.
      switch (d.ind_ie_dest) {
        case '1': return /^\d{2,14}$/.test(ie.replace(/[.\-/\s]/g, ''));
        case '2': return ie === '' || ie === 'ISENTO';
        case '9': return ie === '';
        default: return preenchido(d.inscricao_estadual);
      }
    }
    case 'uf':
      return preenchido(d.uf) && UFS.has(d.uf.trim().toUpperCase());
    case 'cep':
      return preenchido(d.cep) && digitos(d.cep).length === 8;
    case 'geolocalizacao':
      return typeof d.latitude === 'number' && typeof d.longitude === 'number';
    default:
      return preenchido(d[campo]);
  }
}

/**
 * RN-CORE-16: confere o cadastro contra a lista exigida. Texto vazio ou só espaço = ausente; CNPJ/CPF com dígito
 * verificador inválido = ausente; a IE ("isento" vale) só é exigida quando o documento é um CNPJ válido. O CNPJ/CPF é
 * sempre exigido, mesmo que a lista recebida não o traga. `campos_faltantes` sai na ordem canônica.
 */
export function cadastroCompleto(cliente: DadosCadastro, exigidos: readonly CampoCadastroCliente[]): ResultadoCadastro {
  const lista = new Set<CampoCadastroCliente>([...exigidos, 'documento']);
  const ehPj = tipoDocumento(cliente.documento) === 'cnpj';
  const campos_faltantes = CAMPOS_CADASTRO_CLIENTE.filter((campo) => {
    if (!lista.has(campo)) return false;
    if (campo === 'inscricao_estadual' && !ehPj) return false;
    return !campoPreenchido(campo, cliente);
  });
  return { completo: campos_faltantes.length === 0, campos_faltantes };
}

const LINHA_AUTOMATICA = /^Cadastro incompleto: falta [^\r\n]*?\.( Pedido só como orçamento até o cadastro ser completado no ERP\.)?(\r?\n|$)/;

/**
 * RN-CORE-17: Observações exibida = linha automática no topo + texto do ERP intacto. Refeita a cada chamada (uma linha
 * automática antiga recebida na entrada é descartada, nunca acumulada) e ausente quando não há campos faltantes.
 * Montada na exibição; nunca gravada. Código de campo desconhecido aparece como veio.
 */
export function observacaoComCadastro(observacao: string | null | undefined, faltantes: readonly string[]): string | null {
  const original = (observacao ?? '').replace(LINHA_AUTOMATICA, '');
  const texto = original.trim() === '' ? null : original;
  if (faltantes.length === 0) return texto;
  const nomes = faltantes.map((c) => (c in ROTULO_CAMPO_CADASTRO ? ROTULO_CAMPO_CADASTRO[c as CampoCadastroCliente] : c));
  const linha = `Cadastro incompleto: falta ${nomes.join(', ')}.`;
  return texto === null ? linha : `${linha}\n${texto}`;
}
