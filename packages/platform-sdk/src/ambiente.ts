/**
 * Ambiente do aparelho/navegador que o SHELL entrega aos módulos (T-0001 A3; desenho T-0001 §16):
 * cliente HTTP com a sessão, estado de sinal, gerador de UUID, posição do GPS e o usuário logado.
 *
 * Chega aos módulos por dois caminhos, sem import de `apps/*` (fronteira):
 * - etapas de sync: `executar(ctx)` → `ctx.http`, `ctx.online()`, `ctx.novoId()`, `ctx.posicaoAgora()`, `ctx.usuario()`;
 * - telas: `useAmbiente()` / `useHttp()` de `@macuxi/platform-sdk/react` (e `motor.ambiente`/`motor.http`).
 *
 * Regras:
 * - Modo sem sinal (`online() === false`) → nada sai do aparelho: `http` lança `ErroSemConexao` sem tocar a rede.
 * - Falha de rede/timeout → `ErroSemConexao`; resposta de erro da API → `ErroHttp` (`status`, `codigo`, `detalhes`).
 * - `novoId()` = UUID v4 gerado no aparelho (idempotência, RN-VEN-33).
 * - `posicaoAgora()` = GPS lido UMA vez, no momento da ação (RN-CORE-13; RD-0046): `null` sem permissão, sem sinal de
 *   GPS ou no navegador. Nunca rastro, nunca a coordenada do cliente como reserva (esconderia o fora do raio, RN-CORE-10).
 * - Escritas de negócio vão pela fila do motor (`enfileirar`); `requisitar` com POST/PUT é só para o que exige
 *   resposta na hora (ex.: editar/cancelar pedido já enviado) e o módulo trata `ErroSemConexao`.
 */
import type { z } from 'zod';
import type { DefinicaoConsulta } from './consultas-tipos';
import type { ModuloId, Perfil } from './nomes';

export type MetodoHttp = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type ConsultaHttp = Record<string, string | number | boolean | undefined | null>;

export interface OpcoesHttp {
  query?: ConsultaHttp;
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export interface ClienteHttp {
  /** GET com query; devolve o corpo JSON. */
  get<T>(caminho: string, query?: ConsultaHttp): Promise<T>;
  /** Qualquer método; devolve o corpo JSON. */
  requisitar<T>(metodo: MetodoHttp, caminho: string, opcoes?: OpcoesHttp): Promise<T>;
}

/** Sem rede, timeout, modo sem sinal ou shell sem servidor configurado. Justifica guardar e tentar depois. */
export class ErroSemConexao extends Error {
  constructor(mensagem = 'Sem conexão com o servidor.') {
    super(mensagem);
    this.name = 'ErroSemConexao';
  }
}

/** Resposta de erro da API (`{ codigo, mensagem, detalhes }` na v1; `{ code, message, details }` na Fase M). */
export class ErroHttp extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    mensagem: string,
    readonly detalhes?: Record<string, unknown>,
  ) {
    super(mensagem);
    this.name = 'ErroHttp';
  }
}

export function ehSemConexao(e: unknown): e is ErroSemConexao {
  return e instanceof ErroSemConexao || (e instanceof Error && e.name === 'ErroSemConexao');
}

/** 4xx da API (ex.: sem rota hoje, sem metas): a carga pode seguir com "vazio". */
export function ehErroDeCliente(e: unknown): boolean {
  const s = (e as { status?: unknown } | null)?.status;
  return typeof s === 'number' && s >= 400 && s < 500;
}

/** Posição lida no aparelho por `posicaoAgora()` (RD-0046). */
export interface PosicaoDoAparelho {
  lat: number;
  lng: number;
  /** Raio de incerteza em metros; `null` quando o aparelho não informa. */
  precisao_m: number | null;
  /** Instante UTC (ISO 8601) da leitura; anterior à ação quando o shell usa a última posição conhecida. */
  lida_em: string;
}

/** Sem GPS (testes, navegador, shell que não forneceu): sempre `null`. */
export const semPosicao = async (): Promise<PosicaoDoAparelho | null> => null;

export interface UsuarioAmbiente {
  id: string;
  nome: string;
  perfil: Perfil | null;
  /**
   * Fuso IANA do tenant (`plataforma.tenant.fuso`, vem no login): virada do dia e exibição de horários (RN-CORE-11).
   * Ausente na demonstração (mock-api) — o módulo usa o padrão dele.
   */
  fuso?: string;
}

/** Consulta entre módulos no aparelho (ADR 0012): mesmo contrato e mesmo resultado que `tx.consultar` na API. */
export type FuncaoConsultar = <E extends z.ZodTypeAny, S extends z.ZodTypeAny>(def: DefinicaoConsulta<E, S>, entrada: z.input<E>) => Promise<z.output<S>>;

/**
 * Pedido ao visor de foto comum do shell (RD-0088; `ambiente.abrirFoto`). Exatamente uma fonte: `arquivo_id` (arquivo da
 * plataforma, ADR 0010) ou `uri` (endereço já resolvido pelo módulo: `file://`, `content://` ou `http(s)://`). Título e
 * subtítulo chegam formatados pelo módulo (datas no fuso do tenant).
 */
export type PedidoAbrirFoto = (
  | { arquivo_id: string; uri?: undefined }
  | { uri: string; arquivo_id?: undefined }
) & {
  /** Ex.: nome do cliente ou descrição do produto. */
  titulo?: string;
  /** Ex.: "Fachada · 08/11/2026 14:32". */
  subtitulo?: string;
  /**
   * T-0200 (RN-CORE-81): o visor mostra o ⋮ "Trocar foto" do item do cliente; trocar = enviar uma foto nova do mesmo tipo
   * (a anterior segue no BKO). Ausente = visor sem ⋮.
   */
  trocar?: { cliente_id: string; foto_tipo_id: string; nome_cliente: string };
  /**
   * T-0205 (RN-CAT-23): o visor passa de uma foto a outra deslizando, com "n de N" no topo, sem título, subtítulo nem setas.
   * Aditivo: shell sem galeria abre só `uri`. Válida (`galeriaDoPedido`) só com `uri`, 1..`MAX_FOTOS_GALERIA_VISOR` uris
   * não vazias, `indice` inteiro dentro da lista e `uri === uris[indice]`; inválida = o visor ignora e abre só `uri`.
   */
  galeria?: { uris: string[]; indice: number };
};

/** Teto de fotos da galeria no visor (T-0205, simulação aprovada em 30/11/2026). */
export const MAX_FOTOS_GALERIA_VISOR = 99;

/** Galeria do pedido quando válida (regra no JSDoc de `PedidoAbrirFoto.galeria`); senão `null` e o visor abre uma foto só. */
export function galeriaDoPedido(p: PedidoAbrirFoto): { uris: string[]; indice: number } | null {
  const g = p.galeria;
  if (!g || p.uri === undefined) return null;
  const { uris, indice } = g;
  if (!Array.isArray(uris) || uris.length < 1 || uris.length > MAX_FOTOS_GALERIA_VISOR) return null;
  if (!uris.every((u) => typeof u === 'string' && u.length > 0)) return null;
  if (!Number.isInteger(indice) || indice < 0 || indice >= uris.length) return null;
  return uris[indice] === p.uri ? { uris, indice } : null;
}

/** O que o SHELL monta (HTTP, sinal, UUID, GPS, usuário). `consultar` e `parametros` quem completa é o motor (`completarAmbiente`, em `consultas.ts`). */
export interface AmbienteAparelho {
  http: ClienteHttp;
  /** `false` = modo sem sinal ligado (nada sai do aparelho) ou sem sessão. */
  online(): boolean;
  /** UUID v4 gerado no aparelho. */
  novoId(): string;
  /** GPS do aparelho; opcional para o shell: sem ele o motor completa com `semPosicao` (sempre `null`). */
  posicaoAgora?: () => Promise<PosicaoDoAparelho | null>;
  /** Usuário logado (ou null antes do login). */
  usuario(): UsuarioAmbiente | null;
  consultar?: FuncaoConsultar;
  parametros?: (modulo: ModuloId) => Readonly<Record<string, unknown>>;
  /**
   * T-0182: logo da empresa do usuário logado como data URI (`data:image/png;base64,…`) para o PDF; `null` = sem logo.
   * O shell mobile lê a cópia guardada no aparelho (offline); o web busca `rotaLogoDoAparelho(sha256)` com a sessão.
   * Ausente = shell sem suporte (o módulo trata como `null`).
   */
  logoDaEmpresa?: () => Promise<string | null>;
  /**
   * ADR 0076 D6 (adendo): a API já aceita quantidade e fator com casas decimais. O shell mobile devolve o último
   * `fracao_liberada` guardado de `GET /v1/app/versao?contrato=3` (`AppVersaoPublicadaV3`); sem resposta guardada, `false`.
   * Ausente = `false` (`completarAmbiente`).
   */
  fracaoLiberada?: () => boolean;
  /**
   * RD-0088 (T-0200): visor de foto comum do shell, em tela cheia com zoom. `false` = fonte recusada e nada abriu.
   * Ausente = shell sem visor (o BKO; o módulo não mostra a ação de abrir).
   */
  abrirFoto?: (p: PedidoAbrirFoto) => boolean;
}

/**
 * O que os MÓDULOS recebem (`useAmbiente()`, `ctx` das etapas, `motor.ambiente`): o ambiente do shell mais
 * - `posicaoAgora()`: sempre presente; `null` quando o shell não deu GPS;
 * - `consultar(def, entrada)`: consulta a outro módulo sobre as linhas locais do dono (offline; ADR 0012). Dono sem
 *   implementação no aparelho, inativo ou fora do app → `ConsultaIndisponivel`;
 * - `parametros(modulo)`: parâmetros do tenant guardados do último `GET /v1/me/modulos` (valem offline; somem com o
 *   módulo, RN-CORE-02). Sem nada guardado = `{}`.
 */
export interface AmbienteModulo extends AmbienteAparelho {
  consultar: FuncaoConsultar;
  parametros(modulo: ModuloId): Readonly<Record<string, unknown>>;
  posicaoAgora(): Promise<PosicaoDoAparelho | null>;
  /** Sempre presente: o do shell ou `() => false` (ADR 0076 D6). O módulo abre a digitação fracionária só com `true`. */
  fracaoLiberada(): boolean;
}

export type FuncaoRequisitar = <T>(metodo: MetodoHttp, caminho: string, opcoes: OpcoesHttp) => Promise<T>;

export const MENSAGEM_SEM_SINAL = 'Modo sem sinal ligado: nada sai do aparelho até a conexão voltar.';

/** Monta o `ClienteHttp` sobre a função de transporte do shell, respeitando o modo sem sinal. */
export function criarClienteHttp(requisitar: FuncaoRequisitar, opcoes: { online?: () => boolean } = {}): ClienteHttp {
  const online = opcoes.online ?? (() => true);
  const cliente: ClienteHttp = {
    async requisitar<T>(metodo: MetodoHttp, caminho: string, op: OpcoesHttp = {}): Promise<T> {
      if (!caminho.startsWith('/')) throw new Error(`Caminho HTTP precisa começar com "/": ${caminho}`);
      if (!online()) throw new ErroSemConexao(MENSAGEM_SEM_SINAL);
      return requisitar<T>(metodo, caminho, op);
    },
    get<T>(caminho: string, query?: ConsultaHttp): Promise<T> {
      return cliente.requisitar<T>('GET', caminho, query ? { query } : {});
    },
  };
  return cliente;
}

/** UUID v4 pelo `crypto` da plataforma (Node 20+, navegador seguro, Hermes com polyfill do shell). */
export function uuidPadrao(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  throw new Error('Este ambiente não gera UUID: o shell precisa fornecer novoId().');
}

/**
 * Ambiente "ainda sem servidor" (antes do login, testes, shell que não forneceu): offline, `http` sempre
 * lança `ErroSemConexao` com a mensagem dada. Telas e etapas tratam como "sem sinal".
 */
export function ambienteIndisponivel(mensagem = 'O aplicativo ainda não está conectado ao servidor. Entre de novo e tente outra vez.'): AmbienteAparelho {
  return {
    http: criarClienteHttp(async () => {
      throw new ErroSemConexao(mensagem);
    }),
    online: () => false,
    novoId: uuidPadrao,
    posicaoAgora: semPosicao,
    usuario: () => null,
  };
}
