/**
 * Máquina de estados do ciclo de rascunho da janela do construtor (FDV-UI-03):
 * - No modo `+ Novo` ou `Duplicar`, nada é criado no servidor ao abrir (zero `POST` automático).
 * - Só cria (`POST` + `PUT`, usando `idIdempotente` estável da abertura) quando o usuário clica explicitamente em
 *   "Salvar rascunho" ou "Publicar".
 * - Trava síncrona `emVoo` impede duplicação em duplo clique antes mesmo da re-renderização.
 * - Ao tentar publicar um rascunho ainda não gravado, valida localmente com o domain antes do `POST` para não criar
 *   rascunho órfão inválido.
 */
import { acaoAoFechar } from '@macuxi/ui/web';
import type {
  CriarQuestionarioRequest,
  PublicarResponse,
  QuestionarioDetalhe,
  SalvarRascunhoRequest,
  ValidacaoConstrutor,
} from '../../contracts';
import { corpoCriarDoForm, corpoDoForm, validarFormParaPublicar, type FormRascunho } from './construtor';

export interface OperacoesRascunho {
  criarESalvar: (entrada: { criar: CriarQuestionarioRequest; rascunho: SalvarRascunhoRequest }) => Promise<QuestionarioDetalhe>;
  salvar: (corpo: SalvarRascunhoRequest) => Promise<QuestionarioDetalhe>;
  publicar: () => Promise<PublicarResponse>;
}

export type ResultadoSalvar =
  | { ok: true; detalhe: QuestionarioDetalhe; criadoAgora: boolean }
  | { ok: false; motivo: 'em_voo' }
  | { ok: false; motivo: 'invalido'; mensagem: string };

export type ResultadoPublicar =
  | { ok: true; resposta: PublicarResponse; id: string; detalheSalvo?: QuestionarioDetalhe; criadoAgora: boolean }
  | { ok: false; motivo: 'em_voo' }
  | { ok: false; motivo: 'invalido'; validacao: ValidacaoConstrutor; mensagem: string };

export interface ControladorRascunho {
  readonly idIdempotente: string;
  idSalvo(): string | null;
  emVoo(): boolean;
  pedirFechar(sujo: boolean, somenteLeitura: boolean): 'fechar' | 'confirmar';
  salvarRascunho(form: FormRascunho, fuso: string, ops: OperacoesRascunho): Promise<ResultadoSalvar>;
  publicar(form: FormRascunho, sujo: boolean, fuso: string, ops: OperacoesRascunho): Promise<ResultadoPublicar>;
}

/** Cria o controlador de ciclo de rascunho para uma abertura da janela (`idSalvoInicial = null` em `+ Novo`/`Duplicar`). */
export function criarControladorRascunho(idIdempotente: string, idSalvoInicial: string | null): ControladorRascunho {
  let idAtual: string | null = idSalvoInicial;
  let ocupado = false;

  const persistir = async (
    form: FormRascunho,
    fuso: string,
    ops: OperacoesRascunho,
  ): Promise<{ ok: true; detalhe: QuestionarioDetalhe; criadoAgora: boolean } | { ok: false; mensagem: string }> => {
    if (!form.titulo.trim()) return { ok: false, mensagem: 'Informe o título.' };
    if (!form.inicio) return { ok: false, mensagem: 'Informe a data de início.' };
    const corpo = corpoDoForm(form, fuso);
    if (idAtual === null) {
      const criado = await ops.criarESalvar({
        criar: corpoCriarDoForm(idIdempotente, form),
        rascunho: corpo,
      });
      idAtual = criado.questionario.id;
      return { ok: true, detalhe: criado, criadoAgora: true };
    }
    const salvo = await ops.salvar(corpo);
    return { ok: true, detalhe: salvo, criadoAgora: false };
  };

  return {
    idIdempotente,
    idSalvo: () => idAtual,
    emVoo: () => ocupado,
    pedirFechar: (sujo, somenteLeitura) => acaoAoFechar(sujo && !somenteLeitura),
    async salvarRascunho(form, fuso, ops) {
      if (ocupado) return { ok: false, motivo: 'em_voo' };
      ocupado = true;
      try {
        const r = await persistir(form, fuso, ops);
        if (!r.ok) return { ok: false, motivo: 'invalido', mensagem: r.mensagem };
        return r;
      } finally {
        ocupado = false;
      }
    },
    async publicar(form, sujo, fuso, ops) {
      if (ocupado) return { ok: false, motivo: 'em_voo' };
      ocupado = true;
      try {
        // Antes de criar um rascunho novo no servidor, valida localmente para não gerar rascunho órfão inválido.
        if (idAtual === null) {
          const validacao = validarFormParaPublicar(form, fuso);
          if (validacao.erros.length > 0) {
            return { ok: false, motivo: 'invalido', validacao, mensagem: validacao.erros[0]!.mensagem };
          }
        }
        let detalheSalvo: QuestionarioDetalhe | undefined;
        let criadoAgora = false;
        if (idAtual === null || sujo) {
          const r = await persistir(form, fuso, ops);
          if (!r.ok) {
            const validacao: ValidacaoConstrutor = { erros: [{ codigo: 'CAMPOS_OBRIGATORIOS', mensagem: r.mensagem }], avisos: [] };
            return { ok: false, motivo: 'invalido', validacao, mensagem: r.mensagem };
          }
          detalheSalvo = r.detalhe;
          criadoAgora = r.criadoAgora;
        }
        const resposta = await ops.publicar();
        return { ok: true, resposta, id: idAtual ?? idIdempotente, detalheSalvo, criadoAgora };
      } finally {
        ocupado = false;
      }
    },
  };
}
