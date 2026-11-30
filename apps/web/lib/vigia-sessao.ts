/**
 * Vigia da sessão do BKO e do portal `config.` (T-0211; ADR 0079 D5; RN-CORE-82; spec docs/design/v1044-sessao-inatividade.md).
 * Quem decide o fim é o servidor; o navegador só avisa antes e confere no fim:
 * - lê as expirações (inatividade e teto) que a API manda nos cabeçalhos `x-macuxi-expira-*` e no corpo do login, do refresh e
 *   do "Continuar" (`porta.expiracoes`);
 * - 2 min antes da menor das duas (`avisoDeExpiracao` do SDK), mostra "Sua sessão vai expirar". Ao abrir o aviso, confere uma
 *   vez no servidor sem contar como uso (`porta.conferir`): o uso em outra aba traz expirações novas e o aviso some;
 * - "Continuar" (só na inatividade) chama a rota de continuar, que conta como uso; "Entendi" (teto) fecha o aviso até o fim.
 *   Enquanto o "Continuar" está em curso, o vigia não confere; e o "Continuar" espera a conferência em curso terminar. Assim
 *   uma resposta de conferência que chega depois do "Continuar", com o prazo antigo, não encerra a aba (revisão T-0211 🟡2);
 * - no zero, confere no servidor sem contar como uso: fim confirmado (ou sem rede, ou o mesmo prazo) = encerra a sessão
 *   desta aba com o motivo, e o shell volta ao Entrar com a mensagem do SDK.
 * Puro (sem React, sem `window`): o relógio e a porta entram por parâmetro, para o teste com relógio falso.
 */
import { avisoDeExpiracao, CODIGO_SESSAO_INATIVA, CODIGO_SESSAO_TETO, mensagemDoFimDeSessao, type AvisoDeExpiracao, type ExpiracoesLocais } from '@macuxi/platform-sdk';
import type { FimDaSessao } from '@macuxi/platform-sdk/web';

/** Resposta do servidor ao conferir ou continuar: viva, fim (com o motivo, ou `null` = sessão inválida) ou sem conexão. */
export type ResultadoDaSessao = { tipo: 'viva' } | { tipo: 'fim'; fim: FimDaSessao | null } | { tipo: 'sem_conexao' };

/** O que o vigia precisa de cada shell (BKO: SDK web; portal: `lib/portal-api.ts`). */
export interface PortaDaSessao {
  /** Últimas expirações no relógio local; `null` = a API ainda não mandou (API anterior, demonstração, sem sessão). */
  expiracoes(): ExpiracoesLocais | null;
  /** Avisa quando as expirações mudam. */
  assinar(ouvinte: () => void): () => void;
  /** Confere no servidor sem contar como uso (refresh do BKO, `renovar` do portal). */
  conferir(): Promise<ResultadoDaSessao>;
  /** "Continuar": conta como uso e traz as expirações novas. */
  continuar(): Promise<ResultadoDaSessao>;
  /** Encerra a sessão desta aba guardando o motivo para o Entrar (`null` = sem mensagem). */
  encerrar(fim: FimDaSessao | null): void;
}

export interface EstadoDoVigia {
  /** O aviso a mostrar, ou `null`. */
  aviso: AvisoDeExpiracao | null;
  /** O "Continuar" espera a resposta. */
  continuando: boolean;
}

/** O motivo do fim pelo relógio (sem a resposta do servidor), com o texto do SDK. */
export function fimPeloMotivo(motivo: AvisoDeExpiracao['motivo']): FimDaSessao {
  const codigo = motivo === 'teto' ? CODIGO_SESSAO_TETO : CODIGO_SESSAO_INATIVA;
  return { codigo, mensagem: mensagemDoFimDeSessao(codigo) };
}

const segundos = (ms: number) => Math.ceil(ms / 1000);

function mesmoEstado(a: EstadoDoVigia, b: EstadoDoVigia): boolean {
  if (a.continuando !== b.continuando) return false;
  if (!a.aviso || !b.aviso) return a.aviso === b.aviso;
  return a.aviso.motivo === b.aviso.motivo && a.aviso.continuar === b.aviso.continuar && segundos(a.aviso.restanteMs) === segundos(b.aviso.restanteMs);
}

export interface VigiaDeSessao {
  /** Liga o vigia às expirações da porta e avalia agora; devolve quem desliga. */
  ligar(): () => void;
  /** Avalia no instante atual (o shell chama a cada segundo). */
  avaliar(): void;
  /** "Continuar" do aviso. */
  continuar(): Promise<void>;
  /** "Entendi" do aviso no teto: não volta a abrir nesta sessão. */
  fechar(): void;
  estado(): EstadoDoVigia;
  assinar(ouvinte: () => void): () => void;
}

export function criarVigiaDeSessao(porta: PortaDaSessao, agora: () => number = Date.now): VigiaDeSessao {
  let estado: EstadoDoVigia = { aviso: null, continuando: false };
  const ouvintes = new Set<() => void>();
  /** Teto cujo aviso a pessoa fechou ("Entendi"). */
  let tetoDispensado: number | null = null;
  /** Prazo para o qual o aviso já conferiu no servidor (uma vez por prazo). */
  let conferidoPara: number | null = null;
  /** A conferência em curso (uma por vez), para o "Continuar" esperar. */
  let conferencia: Promise<void> | null = null;
  /** O "Continuar" em curso (inclui a espera da conferência): o vigia não confere enquanto isso. */
  let continuando = false;
  let encerrado = false;

  const publicar = (novo: EstadoDoVigia) => {
    if (mesmoEstado(estado, novo)) return;
    estado = novo;
    for (const o of ouvintes) o();
  };

  const encerrar = (fim: FimDaSessao | null) => {
    if (encerrado) return;
    encerrado = true;
    publicar({ aviso: null, continuando: false });
    porta.encerrar(fim);
  };

  const conferirNoServidor = async (noFim: AvisoDeExpiracao | null) => {
    const r = await porta.conferir();
    if (r.tipo === 'fim') return encerrar(r.fim);
    if (noFim) {
      // o servidor não deu prazo novo (sem rede ou o mesmo): vale o relógio
      const exp = porta.expiracoes();
      if (!exp || avisoDeExpiracao(exp, agora()).restanteMs <= 0) encerrar(fimPeloMotivo(noFim.motivo));
    }
  };

  const conferir = (noFim: AvisoDeExpiracao | null) => {
    const p: Promise<void> = conferirNoServidor(noFim).finally(() => {
      if (conferencia === p) conferencia = null;
      avaliar();
    });
    conferencia = p;
  };

  function avaliar() {
    if (encerrado) return;
    const exp = porta.expiracoes();
    if (!exp) return publicar({ aviso: null, continuando: estado.continuando });
    const a = avisoDeExpiracao(exp, agora());
    if (!a.mostrar) return publicar({ aviso: null, continuando: estado.continuando });
    const livre = !conferencia && !continuando;
    if (livre && a.restanteMs <= 0) conferir(a);
    else if (livre && conferidoPara !== a.expiraEm) {
      conferidoPara = a.expiraEm;
      conferir(null);
    }
    const dispensado = a.motivo === 'teto' && tetoDispensado === exp.tetoEm;
    publicar({ aviso: dispensado ? null : a, continuando: estado.continuando });
  }

  return {
    ligar: () => {
      const desligar = porta.assinar(avaliar);
      avaliar();
      return desligar;
    },
    avaliar,
    continuar: async () => {
      if (continuando || encerrado) return;
      continuando = true;
      publicar({ ...estado, continuando: true });
      try {
        // a conferência em curso pode trocar o token (refresh): o "Continuar" espera e vai com o novo
        if (conferencia) await conferencia;
        if (encerrado) return;
        const r = await porta.continuar();
        if (r.tipo === 'fim') encerrar(r.fim);
        // sem conexão: o aviso fica aberto e a contagem segue (spec §2)
      } finally {
        continuando = false;
        publicar({ ...estado, continuando: false });
        avaliar();
      }
    },
    fechar: () => {
      const exp = porta.expiracoes();
      if (exp) tetoDispensado = exp.tetoEm;
      avaliar();
    },
    estado: () => estado,
    assinar: (ouvinte) => {
      ouvintes.add(ouvinte);
      return () => {
        ouvintes.delete(ouvinte);
      };
    },
  };
}

/**
 * ADR 0079 D2: consulta automática não conta como uso. Para as consultas com `refetchInterval`: a primeira carga segue a regra
 * padrão do rastreador (conta se veio depois de um clique ou tecla); a repetição (com dados no cache) vai com `uso: false`.
 */
export function usoDaConsulta(ctx: { client: { getQueryState(chave: readonly unknown[]): { dataUpdatedAt: number } | undefined }; queryKey: readonly unknown[] }): false | undefined {
  return (ctx.client.getQueryState(ctx.queryKey)?.dataUpdatedAt ?? 0) > 0 ? false : undefined;
}
