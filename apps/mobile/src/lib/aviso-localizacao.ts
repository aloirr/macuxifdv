/**
 * T-0221, critério 8 (RN-CORE-13, decisão "T2 sim" de 30/11/2026): aviso em destaque da localização em segundo plano, exigido
 * pela Play Store. Antes de o Android pedir a localização (a 1ª janela, "durante o uso", e o passo 2, "Permitir o tempo
 * todo"), o app mostra uma tela própria com a finalidade, quando coleta e o link para a Política de privacidade.
 * - "Continuar" abre a janela do Android; vale para os 2 passos da mesma abertura (o aviso não volta entre eles).
 * - "Agora não" (e o Voltar) só adia: nenhuma janela de localização nesta rodada; a RN-CORE-37 continua exigindo a permissão
 *   (a tela "Permissões" segue com a linha da localização e o botão dela passa de novo pelo aviso).
 * - Só onde a localização é exigida (Campo; no Gestão, o supervisor; o gerente não, `permissoesExigidas`) e só enquanto falta
 *   "Permitir o tempo todo". "Abrir configurações" (negada) não é pedido do app: sem aviso.
 * Textos da `docs/design/loja-play/ficha.md` §4.2 (designer-ux), literais. Puro (roda em Node); a tela em
 * `components/tela-aviso-localizacao.tsx`.
 */
import type { EstadosPermissoes, PedidoDePermissao } from './permissoes';
import type { Variante } from './variante-tipo';

/**
 * Política de privacidade pública (T-0220, `/privacidade`), no host de produção do BKO (ADR 0071, `fdv.macuxifdv.com.br`).
 * Constante única: o app não tinha base de URL de páginas públicas (o rodapé do Entrar ainda vai sem endereço).
 */
export const URL_POLITICA_PRIVACIDADE = 'https://fdv.macuxifdv.com.br/privacidade';

export interface TextosAvisoLocalizacao {
  titulo: string;
  texto: string;
  quemVe: string;
  passoSeguinte: string;
  link: string;
  continuar: string;
  agoraNao: string;
}

const COMUNS = {
  titulo: 'Localização',
  passoSeguinte: 'Na próxima tela, toque em "Durante o uso do app". Depois, marque "Permitir o tempo todo".',
  link: 'Política de privacidade',
  continuar: 'Continuar',
  agoraNao: 'Agora não',
} as const;

export const TEXTOS_AVISO_LOCALIZACAO: Readonly<Record<Variante, TextosAvisoLocalizacao>> = {
  campo: {
    ...COMUNS,
    texto:
      'O Macuxi Campo coleta a localização do celular para registrar o check-in e o checkout nas visitas e o trajeto do dia no horário de trabalho, também com o app fechado ou fora de uso.',
    quemVe: 'Quem vê: o seu supervisor e o escritório da empresa.',
  },
  gestao: {
    ...COMUNS,
    texto:
      'O Macuxi Gestão coleta a localização do celular para registrar o trajeto do dia no horário de trabalho, também com o app fechado ou fora de uso.',
    quemVe: 'Quem vê: o seu gerente e o escritório da empresa.',
  },
};

/**
 * O pedido precisa do aviso antes: é uma janela de localização do app (não "Abrir configurações"), ainda falta "o tempo
 * todo" e o aviso não foi aceito ("Continuar") nesta abertura.
 */
export function precisaDoAvisoDeLocalizacao(p: PedidoDePermissao, e: EstadosPermissoes, avisoAceito: boolean): boolean {
  return p.id === 'localizacao' && p.acao !== 'abrir-configuracoes' && !e.localizacao.tempoTodo.concedida && !avisoAceito;
}

/** O que o portão consulta e guarda (no app: um ref da abertura e a tela). */
export interface FonteDoAviso {
  aceito: () => boolean;
  marcarAceito: () => void;
  /** Mostra a tela; `true` = "Continuar", `false` = "Agora não" ou Voltar. */
  mostrar: () => Promise<boolean>;
}

/**
 * Antes de cada pedido ao aparelho: `true` segue para a janela do Android; `false` adia (o pedido não sai). Sem aviso a
 * mostrar, segue direto.
 */
export function portaoDoAvisoDeLocalizacao(f: FonteDoAviso): (p: PedidoDePermissao, e: EstadosPermissoes) => Promise<boolean> {
  return async (p, e) => {
    if (!precisaDoAvisoDeLocalizacao(p, e, f.aceito())) return true;
    const continuar = await f.mostrar();
    if (continuar) f.marcarAceito();
    return continuar;
  };
}

/**
 * O botão da tela "Permissões" (revisão T-0221, 🟡3): a janela do Android só sai depois do portão, também antes da primeira
 * leitura do aparelho (sem estado guardado, lê antes). Devolve se o pedido saiu; `false` = "Agora não" (nada foi pedido).
 */
export async function pedirPeloBotao(
  p: PedidoDePermissao,
  guardado: EstadosPermissoes | null,
  ler: () => Promise<EstadosPermissoes>,
  antesDoPedido: (p: PedidoDePermissao, e: EstadosPermissoes) => Promise<boolean>,
  pedir: (p: PedidoDePermissao) => Promise<void>,
): Promise<boolean> {
  const e = guardado ?? (await ler());
  if (!(await antesDoPedido(p, e))) return false;
  await pedir(p);
  return true;
}
