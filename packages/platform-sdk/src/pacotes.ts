/**
 * Porta dos pacotes publicados para download (T-0098; ADR 0037): o instalador do Conector on-premise e, desde a T-0190
 * (ADR 0065, RN-CORE-67), os APKs do Macuxi Campo e do Macuxi Gestão ficam num bucket PRIVADO e a API entrega um link GET
 * assinado de validade curta (URL pré-assinada SigV4), sem nunca servir os bytes. Desde a T-0219 (ADR 0086) o APK chega ao
 * usuário pelo link fixo do app (`linkFixoDoApp`), que a API redireciona (302) para um link assinado novo a cada clique.
 *
 * - `ServicoPacotes` — o que a rota do módulo recebe em `ctx.pacotes`. `linkDoUltimo(produto)` lê o manifesto
 *   `<prefixo><produto>/ultimo.json` (`PacotePublicadoSchema`) e assina o GET de `<prefixo><produto>/<arquivo>`.
 *   Sem pacote publicado → `null` (o módulo responde o próprio 404, ex.: `CONECTOR_SEM_PACOTE`). Armazenamento sem S3,
 *   manifesto inválido ou bucket fora → `ErroHttpModulo` 503 `ARMAZENAMENTO_INDISPONIVEL` (falha fechada).
 * - Quem pode pedir o link é a ROTA (perfil/permissão, licença do módulo, auditoria): a porta não decide acesso.
 *
 * O link é um segredo de curta duração: nunca vai para log, auditoria nem para o aparelho guardado (cada clique gera outro).
 * Puro TypeScript (sem `node:*`): o SDK também roda no app e no navegador.
 */
import { z } from 'zod';
import { ErroHttpModulo } from './api';
import { VARIANTES_APP } from './app-versao';

/**
 * Produtos com pacote publicado. Lista fechada: a chave do objeto nunca vem do cliente. Os APKs entram pela variante do app
 * (`campo`, `gestao`; T-0190, ADR 0065): `linkDoUltimo(variante)` serve a rota do Core.
 */
export const PRODUTOS_PACOTE = ['conector', ...VARIANTES_APP] as const;
export type ProdutoPacote = (typeof PRODUTOS_PACOTE)[number];

/**
 * Validade do link assinado em segundos, para todos os produtos (ADR 0086, que emenda a ADR 0074): padrão 5 min, de 1 a 15 min
 * (`MACUXI_PACOTES_VALIDADE_S`). O link fixo do app assina um novo a cada clique, então o link curto não expira na mão de ninguém.
 */
export const VALIDADE_LINK_PACOTE_S = Object.freeze({ padrao: 300, min: 60, max: 900 });

/**
 * @deprecated ADR 0086: o APK passa a usar a validade de `VALIDADE_LINK_PACOTE_S`, como o Conector. Sai quando o `apps/api`
 * (passo 2b da T-0219) e o `tests/` (passo 5) deixarem de importar; até lá a API real segue assinando o APK com 24 h.
 */
export const VALIDADE_LINK_APP_S = 86_400;

/** @deprecated ADR 0086: sai com `VALIDADE_LINK_APP_S` (passo 2b da T-0219); use a validade configurada para todos. */
export function validadeDoLinkS(produto: ProdutoPacote, validadeConectorS: number): number {
  return produto === 'conector' ? validadeConectorS : VALIDADE_LINK_APP_S;
}

/** 503 do armazenamento (o mesmo código das fotos em `/v1/arquivos`). */
export const CODIGO_ARMAZENAMENTO_INDISPONIVEL = 'ARMAZENAMENTO_INDISPONIVEL';

/** Nome do objeto do pacote: letras sem acento, dígitos, ponto, `_` e `-` (até 100); nada a escapar em cabeçalho ou URL. */
export const NOME_PACOTE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
/** Versão semântica `X.Y.Z` com sufixo opcional (`-rc.1`). */
export const VERSAO_PACOTE_RE = /^\d{1,4}\.\d{1,4}\.\d{1,4}(-[0-9A-Za-z.-]{1,32})?$/;

/** Manifesto `<produto>/ultimo.json`, gravado por quem publica (CLI `pnpm --filter api publicar-pacote`). */
export const PacotePublicadoSchema = z.object({
  versao: z.string().regex(VERSAO_PACOTE_RE, 'versão fora do formato X.Y.Z'),
  arquivo: z
    .string()
    .regex(NOME_PACOTE_RE, 'nome de arquivo inválido')
    .refine((n) => n !== 'ultimo.json', 'o pacote não pode se chamar ultimo.json'),
  tamanho_bytes: z.number().int().positive().optional(),
  sha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/, 'sha256 em hexadecimal minúsculo')
    .optional(),
  /** ISO UTC de quando foi publicado (informativo). */
  publicado_em: z.string().datetime().optional(),
});
export type PacotePublicado = z.output<typeof PacotePublicadoSchema>;

/**
 * Link de download que as rotas devolvem ao portal (Conector, Apps): o manifesto sem `publicado_em`, mais `url` e `expira_em`.
 * Os contratos dos módulos usam este schema (o Core acrescenta `variante` com `.extend`) em vez de repetir os campos.
 */
export const LinkPacoteSchema = PacotePublicadoSchema.omit({ publicado_em: true })
  .extend({
    /** URL GET assinada do objeto (https em produção). Segredo de curta duração: nunca em log. */
    url: z.string().url(),
    /** ISO UTC: depois disso o bucket recusa o link. */
    expira_em: z.string().datetime(),
  })
  .strip();

/**
 * A URL de um link de pacote pode virar `href` ou QR code? Só `https` (presign do bucket); `http://localhost` e
 * `http://127.0.0.1` valem só fora da produção (desenvolvimento com MinIO local). Texto que não é URL → `false`.
 * Fonte única do portal (Conector) e da página "Apps Macuxi" do Core (T-0218, desenho §3.4). Puro, sem `process.env`:
 * quem chama diz se é produção.
 */
export function urlDePacoteValida(url: string, producao: boolean): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol === 'https:') return true;
  return !producao && u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
}

/** O que `linkDoUltimo` devolve: os campos do `LinkPacoteSchema` e o `publicado_em` do manifesto, quando houver. */
export type LinkPacote = z.output<typeof LinkPacoteSchema> & Pick<PacotePublicado, 'publicado_em'>;

export interface ServicoPacotes {
  /** `false` quando a API não tem armazenamento S3 (disco local em dev/CI). */
  disponivel(): boolean;
  /**
   * Último pacote publicado do produto com o link assinado. `null` = nenhum publicado. Lança `ErroHttpModulo` 503
   * `ARMAZENAMENTO_INDISPONIVEL` quando não há S3, o bucket falha ou o manifesto está fora do formato.
   */
  linkDoUltimo(produto: ProdutoPacote): Promise<LinkPacote | null>;
  /**
   * T-0195 (ADR 0070 §D1): só o manifesto do último publicado, SEM assinar link (a API lê a versão e o `publicado_em` dos APKs
   * para o 426 e para `GET /v1/app/versao`). `null` = nenhum publicado; falha como em `linkDoUltimo`. Opcional: porta sem ele
   * = a API usa a versão do ambiente.
   */
  manifestoDoUltimo?(produto: ProdutoPacote): Promise<PacotePublicado | null>;
}

/** Chave relativa ao prefixo dos pacotes. */
export function chaveDoPacote(produto: ProdutoPacote, arquivo: string): string {
  if (!(PRODUTOS_PACOTE as readonly string[]).includes(produto)) throw new Error('produto de pacote inválido');
  if (!NOME_PACOTE_RE.test(arquivo)) throw new Error('nome de arquivo de pacote inválido');
  return `${produto}/${arquivo}`;
}

/** Chave do manifesto do último pacote, relativa ao prefixo. */
export function chaveUltimoPacote(produto: ProdutoPacote): string {
  return chaveDoPacote(produto, 'ultimo.json');
}

export function erroArmazenamentoIndisponivel(): ErroHttpModulo {
  return new ErroHttpModulo(503, CODIGO_ARMAZENAMENTO_INDISPONIVEL, 'O download não está disponível neste servidor agora. Tente de novo em instantes ou avise o suporte.');
}

/** Sem S3 configurado (padrão da API e dos contextos de teste): `linkDoUltimo` responde 503. */
export const SERVICO_PACOTES_DESLIGADO: ServicoPacotes = Object.freeze({
  disponivel: () => false,
  linkDoUltimo: () => Promise.reject(erroArmazenamentoIndisponivel()),
  manifestoDoUltimo: () => Promise.reject(erroArmazenamentoIndisponivel()),
});

/**
 * Para testes de módulo: pacotes fixos, link falso `https://pacotes.teste/<produto>/<arquivo>?expira=<iso>`.
 * `agora` e `validadeS` como na API; a mesma validade vale para todos os produtos (ADR 0086).
 */
export function criarServicoPacotesMemoria(
  pacotes: Partial<Record<ProdutoPacote, z.input<typeof PacotePublicadoSchema>>>,
  op: { agora?: () => Date; validadeS?: number } = {},
): ServicoPacotes {
  const agora = op.agora ?? (() => new Date());
  const validadeS = op.validadeS ?? VALIDADE_LINK_PACOTE_S.padrao;
  const manifestoDoUltimo = (produto: ProdutoPacote): Promise<PacotePublicado | null> => {
    const bruto = pacotes[produto];
    return Promise.resolve(bruto ? PacotePublicadoSchema.parse(bruto) : null);
  };
  return {
    disponivel: () => true,
    manifestoDoUltimo,
    async linkDoUltimo(produto) {
      const p = await manifestoDoUltimo(produto);
      if (!p) return null;
      const expira = new Date(agora().getTime() + validadeS * 1000).toISOString();
      return { ...p, url: `https://pacotes.teste/${chaveDoPacote(produto, p.arquivo)}?expira=${encodeURIComponent(expira)}`, expira_em: expira };
    },
  };
}
