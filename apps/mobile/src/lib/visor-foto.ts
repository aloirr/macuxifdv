/**
 * Visor de foto comum do shell (RD-0088, v1.0.4): um só visor em tela cheia para os módulos (foto do PDV do Core, foto do
 * produto do Vendedor, e o que vier), com zoom (pinça e toque duplo), fechar e o estado sem sinal "Sem internet".
 * Puro, para teste: o pedido do módulo, os parâmetros da rota e a matemática do zoom.
 *
 * O módulo chama `ambiente.abrirFoto(pedido)` (porta que o shell põe no ambiente; tipo `PedidoAbrirFoto` do platform-sdk) com UMA
 * das fontes:
 * - `arquivo_id`: arquivo da plataforma (`fotos/<id>.jpg` deste aparelho, também sem sinal; senão `GET /v1/arquivos/<id>`
 *   em memória, com sinal) — a regra da foto do PDV (`lib/foto-pdv.ts`, T-0147);
 * - `uri`: endereço que o módulo já resolveu (ex.: `catalogo.foto_produto@1` devolve o `file://` do cache do shell).
 *   Local (`file://`, `content://`) abre sem sinal; `http(s)://` precisa de sinal.
 * Título e subtítulo chegam já formatados pelo módulo (datas no fuso do tenant). Sem `galeria`, o visor mostra uma foto só,
 * sem contador nem setas (T-0200, simulação 03). Com `trocar` (foto do cliente, RN-CORE-81), o ⋮ "Trocar foto" envia uma
 * nova do mesmo tipo pelo Core.
 * T-0205 (simulação aprovada em 30/11/2026, docs/design/galeria-produto-v1045.md): com `galeria` válida (`galeriaDoPedido`
 * do SDK e todo endereço aceito), deslizar troca a foto e o topo traz só o ✕ e "n de N" (sem título, subtítulo nem setas).
 * Galeria inválida: abre só o `uri`, como sem galeria. Na galeria pode vir também `/v1/arquivos/<uuid>` (foto inteira,
 * relativa e autenticada, como o pull do Catálogo manda a foto posta pelo BKO): o visor baixa com a sessão só quando a
 * pessoa chega nela (`criarResolvedorDoVisor`), nunca as outras em lote; sem sinal, "Sem internet".
 */
import { galeriaDoPedido, type PedidoAbrirFoto } from '@macuxi/platform-sdk';

import { nomeArquivoFoto } from './foto';
import { pedidoDaRota, TEXTO_SEM_SINAL_FOTO } from './foto-pdv';

export type { PedidoAbrirFoto };

/** O item do cliente que o ⋮ "Trocar foto" atualiza (T-0200). */
export type TrocaDeFoto = NonNullable<PedidoAbrirFoto['trocar']>;

export const ROTA_VISOR_FOTO = '/foto';
/** Rótulo acessível da imagem: o título e o subtítulo já são lidos no topo, a imagem não os repete. */
export const ROTULO_IMAGEM_FOTO = 'Foto';
/** Teto do endereço vindo do módulo (um `data:` gigante ou lixo não vira parâmetro de rota). */
export const MAX_TAMANHO_URI = 2048;
/** ⋮ do visor e a única opção (simulação 03). */
export const ROTULO_MAIS_OPCOES = 'Mais opções';
export const ROTULO_TROCAR_FOTO = 'Trocar foto';
/** Teto do nome do cliente que vai na rota (o título da folha e o rótulo da fila usam o nome). */
export const MAX_TAMANHO_NOME = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const URI_LOCAL = /^(file|content):\/\//i;
const URI_REDE = /^https?:\/\//i;
/** T-0205: a foto inteira da plataforma, relativa e autenticada (só este padrão; o mesmo de `miniatura-endereco.ts`). */
const URI_ARQUIVO = /^\/v1\/arquivos\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** T-0205: o id do arquivo de `/v1/arquivos/<uuid>` (minúsculo); outro endereço = `null`. */
export function arquivoDaUri(uri: string): string | null {
  const m = URI_ARQUIVO.exec(uri);
  return m ? m[1]!.toLowerCase() : null;
}

/**
 * Endereço que o visor aceita: local (`file://`, `content://`), de rede (`http(s)://`) ou a foto inteira da plataforma
 * (`/v1/arquivos/<uuid>`, T-0205), sem espaços, até o teto.
 */
export function uriAceita(uri: string): boolean {
  return (
    uri.length > 0 &&
    uri.length <= MAX_TAMANHO_URI &&
    !/\s/.test(uri) &&
    (URI_LOCAL.test(uri) || URI_REDE.test(uri) || URI_ARQUIVO.test(uri))
  );
}

function extras(p: { titulo?: string | undefined; subtitulo?: string | undefined }): {
  titulo?: string;
  subtitulo?: string;
} {
  return { ...(p.titulo ? { titulo: p.titulo } : {}), ...(p.subtitulo ? { subtitulo: p.subtitulo } : {}) };
}

/** A troca só vale com os dois ids em UUID e o nome do cliente; senão o visor abre sem o ⋮. */
export function trocaValida(
  t: { cliente_id?: string | undefined; foto_tipo_id?: string | undefined; nome_cliente?: string | undefined } | undefined,
): TrocaDeFoto | null {
  if (!t?.cliente_id || !t.foto_tipo_id || !UUID.test(t.cliente_id) || !UUID.test(t.foto_tipo_id)) return null;
  const nome = (t.nome_cliente ?? '').trim();
  if (!nome || nome.length > MAX_TAMANHO_NOME) return null;
  return { cliente_id: t.cliente_id.toLowerCase(), foto_tipo_id: t.foto_tipo_id.toLowerCase(), nome_cliente: nome };
}

function paramsDaTroca(t: PedidoAbrirFoto['trocar']): Record<string, string> {
  const v = trocaValida(t);
  return v ? { trocar_cliente: v.cliente_id, trocar_tipo: v.foto_tipo_id, trocar_nome: v.nome_cliente } : {};
}

export type GaleriaDoVisor = NonNullable<PedidoAbrirFoto['galeria']>;

/** T-0205: a galeria que o visor usa — a regra do SDK (`galeriaDoPedido`) e todo endereço aceito pelo visor; senão `null`. */
export function galeriaValida(p: PedidoAbrirFoto): GaleriaDoVisor | null {
  if (p.arquivo_id !== undefined) return null;
  const g = galeriaDoPedido(p);
  return g && g.uris.every(uriAceita) ? { uris: [...g.uris], indice: g.indice } : null;
}

/** Rota do visor para o pedido do módulo; lança se a fonte for inválida (arquivo que não é UUID, endereço recusado). */
export function rotaDoVisor(p: PedidoAbrirFoto): {
  pathname: typeof ROTA_VISOR_FOTO;
  params: Record<string, string>;
} {
  if (p.arquivo_id !== undefined) {
    nomeArquivoFoto(p.arquivo_id); // lança se não for UUID
    return { pathname: ROTA_VISOR_FOTO, params: { arquivo: p.arquivo_id.toLowerCase(), ...extras(p), ...paramsDaTroca(p.trocar) } };
  }
  if (p.uri === undefined || !uriAceita(p.uri)) throw new Error('Endereço de foto recusado pelo visor');
  const g = galeriaValida(p);
  if (g) {
    // T-0205: com galeria, o topo é só ✕ e "n de N": título e subtítulo não vão
    return { pathname: ROTA_VISOR_FOTO, params: { uri: p.uri, galeria: JSON.stringify(g.uris), indice: String(g.indice), ...paramsDaTroca(p.trocar) } };
  }
  return { pathname: ROTA_VISOR_FOTO, params: { uri: p.uri, ...extras(p), ...paramsDaTroca(p.trocar) } };
}

/** T-0205: a galeria que veio na rota (lista em JSON e o índice); `null` = ausente ou inválida (o visor abre só o `uri`). */
function galeriaDaRota(uri: string, galeria: string | undefined, indice: string | undefined): GaleriaDoVisor | null {
  if (galeria === undefined || indice === undefined || !/^\d{1,2}$/.test(indice)) return null;
  let uris: unknown;
  try {
    uris = JSON.parse(galeria);
  } catch {
    return null;
  }
  if (!Array.isArray(uris) || !uris.every((u): u is string => typeof u === 'string')) return null;
  return galeriaValida({ uri, galeria: { uris, indice: Number(indice) } });
}

function um(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/** Lê os parâmetros da rota; `null` = sem fonte ou fonte inválida (a tela volta). */
export function pedidoDoVisor(params: Record<string, string | string[] | undefined>): PedidoAbrirFoto | null {
  const troca = trocaValida({ cliente_id: um(params.trocar_cliente), foto_tipo_id: um(params.trocar_tipo), nome_cliente: um(params.trocar_nome) });
  const comTroca = troca ? { trocar: troca } : {};
  if (um(params.arquivo) !== undefined) {
    const p = pedidoDaRota(params);
    return p ? { ...p, ...comTroca } : null;
  }
  const uri = um(params.uri);
  if (!uri || !uriAceita(uri)) return null;
  const galeria = galeriaDaRota(uri, um(params.galeria), um(params.indice));
  if (galeria) return { uri, galeria, ...comTroca };
  return { uri, ...extras({ titulo: um(params.titulo), subtitulo: um(params.subtitulo) }), ...comTroca };
}

/** T-0205: o contador do topo, "n de N" (n começa em 1). */
export function textoContador(indice: number, total: number): string {
  return `${indice + 1} de ${total}`;
}

/** T-0205: rótulos acessíveis de passar a foto (o gesto de deslizar não é alcançável pelo leitor de tela). */
export const ROTULO_FOTO_ANTERIOR = 'Foto anterior';
export const ROTULO_PROXIMA_FOTO = 'Próxima foto';
/** Deslize mínimo para trocar a foto: o maior entre este valor e a fração da largura da área. */
export const DESLIZE_MIN_PX = 48;
export const DESLIZE_FRACAO_LARGURA = 0.15;

/** T-0205: índice depois de ir `passo` fotos (−1 anterior, +1 próxima); nas pontas fica onde está (sem volta ao início). */
export function indiceVizinho(indice: number, total: number, passo: number): number {
  const novo = indice + passo;
  return novo >= 0 && novo < total ? novo : indice;
}

/**
 * T-0205: o deslize de um dedo na foto inteira troca a foto quando é mais horizontal que vertical e passa do mínimo
 * (`DESLIZE_MIN_PX` ou `DESLIZE_FRACAO_LARGURA` da área). Para a esquerda (dx < 0) vai à próxima; para a direita, à anterior.
 */
export function indiceDoDeslize(indice: number, total: number, d: Ponto, largura: number): number {
  const minimo = Math.max(DESLIZE_MIN_PX, DESLIZE_FRACAO_LARGURA * Math.max(largura, 0));
  if (Math.abs(d.x) < minimo || Math.abs(d.x) <= Math.abs(d.y)) return indice;
  return indiceVizinho(indice, total, d.x < 0 ? 1 : -1);
}

export type EstadoVisor =
  | { tipo: 'carregando' }
  | { tipo: 'ok'; uri: string }
  | { tipo: 'erro'; mensagem: string };

/** Resultado da carga do visor (foto e PDF): o estado sem o `carregando`. */
export type VisorCarregado = Exclude<EstadoVisor, { tipo: 'carregando' }>;

/** Endereço já resolvido: local abre sempre; de rede só com sinal. */
export function estadoDoEndereco(uri: string, online: boolean): EstadoVisor {
  if (URI_LOCAL.test(uri) || online) return { tipo: 'ok', uri };
  return { tipo: 'erro', mensagem: TEXTO_SEM_SINAL_FOTO };
}

/** Baixa um arquivo da plataforma com a sessão (no app: `carregarFotoPdv`). Nunca lança. */
export type CarregadorDeArquivo = (arquivoId: string) => Promise<VisorCarregado>;

/**
 * T-0205: o estado de cada endereço do visor, sob demanda. `/v1/arquivos/<uuid>` chama o carregador só quando a pessoa chega
 * nessa foto (sem sinal: "Sem internet", sem chamar); a que abriu fica guardada enquanto o visor está aberto e voltar a ela
 * não baixa de novo. Os outros endereços seguem `estadoDoEndereco`.
 */
export function criarResolvedorDoVisor(carregar: CarregadorDeArquivo): (uri: string, online: boolean) => EstadoVisor | Promise<VisorCarregado> {
  const prontos = new Map<string, VisorCarregado>();
  const emAndamento = new Map<string, Promise<VisorCarregado>>();
  return (uri, online) => {
    const id = arquivoDaUri(uri);
    if (!id) return estadoDoEndereco(uri, online);
    const pronto = prontos.get(id) ?? emAndamento.get(id);
    if (pronto) return pronto;
    if (!online) return { tipo: 'erro', mensagem: TEXTO_SEM_SINAL_FOTO };
    const tarefa = carregar(id).then((r) => {
      emAndamento.delete(id);
      if (r.tipo === 'ok') prontos.set(id, r);
      return r;
    });
    emAndamento.set(id, tarefa);
    return tarefa;
  };
}

// ---- zoom ----

export const ESCALA_MIN = 1;
export const ESCALA_MAX = 4;
/** Toque duplo na foto inteira aproxima para esta escala; na foto aproximada, volta à inteira. */
export const ESCALA_TOQUE_DUPLO = 2.5;
/** Dois toques até este intervalo e esta distância contam como toque duplo. */
export const TOQUE_DUPLO_MS = 300;
export const TOQUE_DUPLO_PX = 24;
/** Abaixo disto o dedo "não andou" (toque, não arraste). */
export const ARRASTE_MIN_PX = 8;

export interface Ponto {
  x: number;
  y: number;
}

export interface Area {
  largura: number;
  altura: number;
}

export function limitarEscala(s: number): number {
  if (!Number.isFinite(s)) return ESCALA_MIN;
  return Math.min(ESCALA_MAX, Math.max(ESCALA_MIN, s));
}

export function distancia(a: Ponto, b: Ponto): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Escala durante a pinça: a de antes vezes a razão entre a distância atual e a inicial dos dedos, nos limites. */
export function escalaDaPinca(
  escalaInicial: number,
  distanciaInicial: number,
  distanciaAtual: number,
): number {
  return limitarEscala((escalaInicial * distanciaAtual) / Math.max(distanciaInicial, 1));
}

/**
 * Deslocamento permitido para a escala (a escala é no centro da área): a borda da foto não passa da borda da área. Na
 * foto inteira não há deslocamento.
 */
export function limitarDeslocamento(d: Ponto, escala: number, area: Area): Ponto {
  if (escala <= ESCALA_MIN) return { x: 0, y: 0 };
  const mx = ((escala - 1) * Math.max(area.largura, 0)) / 2;
  const my = ((escala - 1) * Math.max(area.altura, 0)) / 2;
  const x = Math.min(mx, Math.max(-mx, d.x));
  const y = Math.min(my, Math.max(-my, d.y));
  return { x: x === 0 ? 0 : x, y: y === 0 ? 0 : y };
}

/** Escala depois do toque duplo: aproxima a foto inteira; volta a aproximada à inteira. */
export function escalaDoToqueDuplo(atual: number): number {
  return atual > ESCALA_MIN + 0.05 ? ESCALA_MIN : ESCALA_TOQUE_DUPLO;
}

export interface Toque extends Ponto {
  t: number;
}

/** O segundo toque, perto no tempo e no lugar do primeiro, é toque duplo. */
export function ehToqueDuplo(anterior: Toque | null, agora: Toque): boolean {
  if (!anterior) return false;
  const dt = agora.t - anterior.t;
  return dt >= 0 && dt <= TOQUE_DUPLO_MS && distancia(anterior, agora) <= TOQUE_DUPLO_PX;
}
