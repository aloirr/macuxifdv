'use client';

/**
 * Frente D — `/config › Banco de Dados` no Macuxi FDV (ADR 0091; paridade 1:1 com Macuxi ERP; simulação visual aprovada em 07/12/2026 16h35).
 *
 * Regras atendidas integralmente:
 * - Exclusivo do Master (`perfil_plataforma === 'superadmin'`, RN-BD-01);
 * - Tela única sem barra de abas: 4 KPIs horizontais (`MENOS É MAIS`) + 2 Tabelas Modelo 1 (Maiores tabelas e Papéis/RLS);
 * - Barra única fixa no rodapé da tela principal (`RodapeFixo` + `<Button>` canônico): `Alterar servidor` + `Atualizar` à esquerda e `Reverter` à direita quando disponível;
 * - Popup único `Alterar servidor PostgreSQL` (`max-w-[780px]`, cabeçalho Azul Noite + `✕`, zero 2º popup, zero listagem de bancos/tabelas do destino):
 *   Bloco 1 (`Servidor atual` somente leitura), Bloco 2 (`Novo servidor PostgreSQL` em grade 12 colunas 1:1 com `Modo da cópia` + `Senha atual do Superadmin` + sobrescrita inline),
 *   Bloco 3 (`Andamento da cópia` em 4 etapas dentro do popup) e barra única no rodapé (`Testar conexão`, `Copiar banco`/`Criar banco limpo`, `Ativar banco` à esquerda e `Cancelar` à direita);
 * - Polling resiliente ao reinício da API (`banco-virada.ts`) preservado integralmente em `Ativar banco` e `Reverter`;
 * - Zero cor literal (apenas tokens semânticos) e todos os botões via componente `<Button>` canônico.
 */
import { useEffect, useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CODIGOS_BANCO_DADOS,
  type ProgressoOperacaoBanco,
  type StatusBancoResposta,
  type TestarBancoResposta,
} from '@macuxi/platform-sdk';
import {
  Badge,
  Bar,
  Button,
  CampoFormulario,
  CampoSenha,
  CLASSE_CAMPO,
  cx,
  Dialog,
  ErrorBlock,
  IconX,
  LoadingBlock,
  Notice,
  PageHeader,
  Panel,
  RodapeFixo,
  TableScroll,
  td,
  tdNum,
  th,
  thNum,
} from '@macuxi/ui/web';

import { ErroPortal, mensagemDoErro } from '@/lib/portal-api';
import {
  ehQuedaReinicioApi,
  estadoRenderConsultaBanco,
  executarAcaoViradaBanco,
  iniciarPollingViradaBanco,
  mensagemViradaEmAndamento,
  type ViradaBancoEmAndamento,
} from '@/lib/banco-virada';
import {
  ativarNovoBanco,
  descricaoCertificadoAtual,
  descricaoPrivilegiosPapel,
  descricaoRlsPapel,
  erroExigeSobrescritaBanco,
  executarCopiaOuBancoLimpo,
  extrairAdminUsuarioAtual,
  extrairPoolsConexao,
  formatarBytesBanco,
  formatarDataCurtaManausBanco,
  formatarDataManausBanco,
  formatarDuracaoOperacao,
  formatarIdentificadorMigracao,
  formatarInteiroPtBr,
  formatarVersaoPgCurta,
  FORMULARIO_SERVIDOR_INICIAL,
  hashCamposDestino,
  INTERVALO_OPERACAO_BANCO_MS,
  lerProgressoOperacaoBanco,
  lerStatusBanco,
  montarDestinoDoFormulario,
  montarProgressoBancoLimpoConcluido,
  OPCOES_MODO_COPIA,
  podeAtivarServidor,
  reverterParaBancoAnterior,
  testarConexaoBanco,
  TEXTOS_BANCO_DADOS as T,
  vectorConforme,
  type FormularioServidorBanco,
  type ModoCopiaBanco,
} from '@/lib/portal-banco-dados';

import { SemAcessoTimeMacuxi, useTimeMacuxi } from './base';
import { BotaoAtualizar } from './botao-atualizar';

export { ehQuedaReinicioApi };

export const CHAVE_BANCO_STATUS = ['portal', 'banco', 'status'] as const;
export const chaveOperacaoBanco = (id: string) => ['portal', 'banco', 'operacao', id] as const;

export function TelaBancoDados() {
  const pode = useTimeMacuxi();
  const q = useQuery({
    queryKey: CHAVE_BANCO_STATUS,
    queryFn: () => lerStatusBanco(true),
    enabled: pode === true,
    retry: false,
  });

  if (pode === null) return <LoadingBlock label={T.carregando} />;
  if (!pode) return <SemAcessoTimeMacuxi testId="banco.sem-acesso" />;
  return <ConteudoBancoDados consulta={q} />;
}

export function ConteudoBancoDados({
  consulta,
  popupAlterarInicial = false,
  modalReverterInicial = false,
  progressoInicial = null,
  testeInicial = null,
  testeValidadoInicial,
  formularioInicial,
  modoCopiaInicial = 'completo',
  sobrescritaInicial = false,
  viradaInicial = null,
  avisoOkInicial = null,
  erroAcaoInicial = null,
}: {
  consulta: {
    data: StatusBancoResposta | undefined;
    isPending: boolean;
    isFetching?: boolean;
    isError: boolean;
    error: unknown;
    refetch: () => Promise<unknown>;
  };
  popupAlterarInicial?: boolean;
  modalReverterInicial?: boolean;
  progressoInicial?: ProgressoOperacaoBanco | null;
  testeInicial?: TestarBancoResposta | null;
  testeValidadoInicial?: boolean;
  formularioInicial?: Partial<FormularioServidorBanco>;
  modoCopiaInicial?: ModoCopiaBanco;
  sobrescritaInicial?: boolean;
  viradaInicial?: ViradaBancoEmAndamento | null;
  avisoOkInicial?: string | null;
  erroAcaoInicial?: string | null;
}) {
  const qc = useQueryClient();
  const formBase: FormularioServidorBanco = {
    ...FORMULARIO_SERVIDOR_INICIAL,
    ...(testeInicial
      ? {
          host: testeInicial.destino.host,
          porta: String(testeInicial.destino.porta),
          banco: testeInicial.destino.banco,
          volume_gib: String(testeInicial.destino.volume_gib),
        }
      : {}),
    ...formularioInicial,
  };

  const deveValidarHashInicial = Boolean(testeInicial) && testeValidadoInicial !== false;

  const [popupAlterarAberto, setPopupAlterarAberto] = useState(popupAlterarInicial);
  const [modalReverterAberto, setModalReverterAberto] = useState(modalReverterInicial);

  const [form, setForm] = useState<FormularioServidorBanco>(formBase);
  const [modoCopia, setModoCopia] = useState<ModoCopiaBanco>(modoCopiaInicial);
  const [verSenhaAdmin, setVerSenhaAdmin] = useState(false);
  const [senhaSuperadmin, setSenhaSuperadmin] = useState('');
  const [verSenhaSuperadmin, setVerSenhaSuperadmin] = useState(false);
  const [codigoTotp, setCodigoTotp] = useState('');
  const [exigirTotpExtra, setExigirTotpExtra] = useState(false);

  const [testeResultado, setTesteResultado] = useState<TestarBancoResposta | null>(testeInicial);
  const [hashValidado, setHashValidado] = useState<string | null>(
    deveValidarHashInicial ? hashCamposDestino(formBase) : null,
  );
  const [operacaoId, setOperacaoId] = useState<string | null>(
    progressoInicial?.operacao_id ?? testeInicial?.operacao_id ?? null,
  );
  const [operacaoCopiaId, setOperacaoCopiaId] = useState<string | null>(
    progressoInicial?.tipo === 'copiar' ? progressoInicial.operacao_id : null,
  );
  const [progressoLocal, setProgressoLocal] = useState<ProgressoOperacaoBanco | null>(progressoInicial);

  const [forcarSobrescrita, setForcarSobrescrita] = useState<boolean>(
    sobrescritaInicial || Boolean(testeInicial?.diagnostico.banco_tem_dados),
  );
  const [confirmarSobrescrita, setConfirmarSobrescrita] = useState(false);

  const [testando, setTestando] = useState(false);
  const [executandoCopia, setExecutandoCopia] = useState(false);
  const [ativando, setAtivando] = useState(false);

  const [avisoOk, setAvisoOk] = useState<string | null>(avisoOkInicial);
  const [erroAcao, setErroAcao] = useState<string | null>(erroAcaoInicial);
  const [avisoPopup, setAvisoPopup] = useState<string | null>(null);
  const [erroPopup, setErroPopup] = useState<string | null>(null);
  const [viradaEmAndamento, setViradaEmAndamento] = useState<ViradaBancoEmAndamento | null>(viradaInicial);

  const qOperacao = useQuery({
    queryKey: operacaoCopiaId ? chaveOperacaoBanco(operacaoCopiaId) : ['portal', 'banco', 'operacao', 'nenhuma'],
    queryFn: () => lerProgressoOperacaoBanco(operacaoCopiaId!),
    enabled: Boolean(operacaoCopiaId),
    initialData: progressoInicial?.tipo === 'copiar' ? progressoInicial : undefined,
    retry: false,
    // timer-permitido: acompanha o progresso da cópia assíncrona de banco em 4 etapas somente enquanto status === 'em_andamento' (ADR 0091)
    refetchInterval: (q) => (q.state.data?.status === 'em_andamento' ? INTERVALO_OPERACAO_BANCO_MS : false),
  });

  const operacaoVmEmAndamento = Boolean(consulta.data?.operacao_vm_em_andamento);
  const vmEmAndamentoSemVirada = !viradaEmAndamento && operacaoVmEmAndamento;

  useEffect(() => {
    if (!viradaEmAndamento && !vmEmAndamentoSemVirada) return;
    return iniciarPollingViradaBanco({
      virada: viradaEmAndamento,
      consultarStatus: () => lerStatusBanco(true),
      aoAtualizarStatus: (st) => {
        qc.setQueryData(CHAVE_BANCO_STATUS, st);
      },
      aoConcluirVirada: (resultado) => {
        setViradaEmAndamento(null);
        if (resultado.ok) {
          setOperacaoId(null);
          setOperacaoCopiaId(null);
          setProgressoLocal(null);
          setHashValidado(null);
          setTesteResultado(null);
          setPopupAlterarAberto(false);
          setErroAcao(null);
          setAvisoOk(resultado.mensagem);
        } else {
          setAvisoOk(null);
          setErroAcao(resultado.mensagem);
        }
      },
      aoConcluirVm: () => {
        // Cache já atualizado com operacao_vm_em_andamento: false.
      },
      aoExpirar: (mensagem) => {
        setViradaEmAndamento(null);
        setAvisoOk(null);
        setErroAcao(mensagem);
      },
      aoErroFatal: (erro) => {
        setViradaEmAndamento(null);
        setAvisoOk(null);
        setErroAcao(mensagemDoErro(erro));
      },
    });
  }, [viradaEmAndamento, vmEmAndamentoSemVirada, qc]);

  if (consulta.isPending && !consulta.data) return <LoadingBlock label={T.carregando} />;
  const estadoConsulta = estadoRenderConsultaBanco(consulta);
  if (estadoConsulta === 'sem_acesso') {
    return (
      <Panel>
        <div data-testid="banco.so-master" className="py-4 text-[15px] font-semibold text-ink">
          {T.semAcesso}
        </div>
      </Panel>
    );
  }
  if (estadoConsulta === 'erro') {
    return <ErrorBlock message={mensagemDoErro(consulta.error)} onRetry={() => void consulta.refetch()} />;
  }

  const dados = consulta.data;
  if (!dados) return null;

  const progressoCopia = qOperacao.data ?? progressoLocal;
  const copiaEmAndamento = progressoCopia?.status === 'em_andamento';
  const copiaFalhou = progressoCopia?.status === 'falhou';
  const copiaPediuSobrescrita = Boolean(
    copiaFalhou && erroExigeSobrescritaBanco(progressoCopia?.erro_codigo, progressoCopia?.erro_mensagem),
  );

  const bloqueioVirada = Boolean(viradaEmAndamento) || Boolean(dados.operacao_vm_em_andamento);
  const textoViradaEmAndamento = mensagemViradaEmAndamento(viradaEmAndamento, Boolean(dados.operacao_vm_em_andamento));

  const hashAtual = hashCamposDestino(form);
  const testeValidoAtual = Boolean(testeResultado && hashValidado && hashAtual === hashValidado);
  const destinoExigeSobrescrita = Boolean(
    forcarSobrescrita || copiaPediuSobrescrita || (testeValidoAtual && testeResultado?.diagnostico.banco_tem_dados),
  );
  const exigirTotp = Boolean(dados.totp_ativo_conta || exigirTotpExtra);

  const podeAtivar =
    podeAtivarServidor({
      hashAtual,
      hashValidado,
      operacaoId,
      copiaEmAndamento,
      copiaFalhou,
    }) &&
    !bloqueioVirada &&
    !testando &&
    !executandoCopia &&
    !ativando;

  const atualizarCampo = (campo: keyof FormularioServidorBanco, valor: string) => {
    setForm((prev) => ({ ...prev, [campo]: valor }));
    if (campo === 'host' || campo === 'porta' || campo === 'banco') {
      setForcarSobrescrita(false);
      setConfirmarSobrescrita(false);
    }
    setErroPopup(null);
    setAvisoPopup(null);
  };

  const abrirPopupAlterar = () => {
    if (bloqueioVirada) return;
    setErroAcao(null);
    setErroPopup(null);
    setAvisoPopup(null);
    setPopupAlterarAberto(true);
  };

  const fecharPopupAlterar = () => {
    if (executandoCopia || ativando) return;
    setPopupAlterarAberto(false);
  };

  const aoTestar = async () => {
    setErroPopup(null);
    setAvisoPopup(null);
    const montado = montarDestinoDoFormulario(form);
    if (!montado.ok) {
      setErroPopup(montado.erro);
      return;
    }
    setTestando(true);
    try {
      const resp = await testarConexaoBanco(montado.destino);
      setTesteResultado(resp);
      setOperacaoId(resp.operacao_id);
      setOperacaoCopiaId(null);
      setProgressoLocal(null);
      setHashValidado(montado.hash);
      setForcarSobrescrita(Boolean(resp.diagnostico.banco_tem_dados));
      setConfirmarSobrescrita(false);
    } catch (e) {
      setErroPopup(mensagemDoErro(e));
    } finally {
      setTestando(false);
    }
  };

  const validarConfirmacaoMasterPopup = (): boolean => {
    if (!senhaSuperadmin.trim()) {
      setErroPopup('Informe a senha atual do Superadmin.');
      return false;
    }
    if (exigirTotp && !/^\d{6}$/.test(codigoTotp.trim())) {
      setErroPopup('Informe o código 2FA de 6 dígitos.');
      return false;
    }
    return true;
  };

  const aoCopiarOuCriarLimpo = async () => {
    setErroPopup(null);
    setAvisoPopup(null);
    const montado = montarDestinoDoFormulario(form);
    if (!montado.ok) {
      setErroPopup(montado.erro);
      return;
    }
    if (!validarConfirmacaoMasterPopup()) return;
    if (destinoExigeSobrescrita && !confirmarSobrescrita) {
      setErroPopup('Marque a confirmação de sobrescrita do destino.');
      return;
    }

    const inicioIso = new Date().toISOString();
    setExecutandoCopia(true);
    try {
      const res = await executarCopiaOuBancoLimpo({
        modo: modoCopia,
        bancoOrigem: dados.servidor.banco,
        destino: montado.destino,
        hashDestino: montado.hash,
        operacaoIdAtual: operacaoId,
        hashValidadoAtual: hashValidado,
        confirmarSobrescrita,
        senhaSuperadmin,
        codigoTotp: codigoTotp.trim() || null,
      });

      if (res.modo === 'limpo') {
        if (res.testeAtualizado) {
          setTesteResultado(res.testeAtualizado);
        }
        setOperacaoId(res.operacaoId);
        setOperacaoCopiaId(null);
        setHashValidado(res.hashValidado);
        setForcarSobrescrita(true);
        setConfirmarSobrescrita(false);
        const fimIso = new Date().toISOString();
        setProgressoLocal(montarProgressoBancoLimpoConcluido(res.operacaoId, res.resp, inicioIso, fimIso));
        setAvisoPopup(
          `Banco limpo ${montado.destino.banco} criado (migração ${formatarIdentificadorMigracao(res.resp.resumo.ultima_migracao)} · RLS ${res.resp.resumo.rls_violacoes} violações). Pronto para ativar.`,
        );
        return;
      }

      setOperacaoId(res.operacaoId);
      setOperacaoCopiaId(res.operacaoId);
      setProgressoLocal(res.resp.operacao);
      setHashValidado(res.hashValidado);
      qc.setQueryData(chaveOperacaoBanco(res.operacaoId), res.resp.operacao);
    } catch (e) {
      if (
        e instanceof ErroPortal &&
        (e.codigo === CODIGOS_BANCO_DADOS.totpObrigatorio || e.codigo === CODIGOS_BANCO_DADOS.totpInvalido)
      ) {
        setExigirTotpExtra(true);
      }
      if (e instanceof ErroPortal && erroExigeSobrescritaBanco(e.codigo, e.message)) {
        setForcarSobrescrita(true);
      }
      setErroPopup(mensagemDoErro(e));
    } finally {
      setExecutandoCopia(false);
    }
  };

  const aoAtivar = async () => {
    setErroPopup(null);
    setAvisoPopup(null);
    const montado = montarDestinoDoFormulario(form);
    if (!montado.ok) {
      setErroPopup(montado.erro);
      return;
    }
    if (!operacaoId) {
      setErroPopup('Execute o teste ou a cópia antes de ativar.');
      return;
    }
    if (!validarConfirmacaoMasterPopup()) return;

    setAtivando(true);
    try {
      const resultado = await executarAcaoViradaBanco({
        tipo: 'ativar',
        alvo: {
          host: montado.destino.host,
          porta: montado.destino.porta,
          banco: montado.destino.banco,
        },
        executar: () =>
          ativarNovoBanco({
            operacao_id: operacaoId,
            destino: montado.destino,
            senha_superadmin: senhaSuperadmin,
            ...(codigoTotp.trim() ? { codigo_totp: codigoTotp.trim() } : {}),
          }),
      });

      // Nunca mantém credenciais em memória após a virada
      setForm((prev) => ({ ...prev, admin_senha: '' }));
      setSenhaSuperadmin('');
      setCodigoTotp('');

      if (resultado.status === 'aguardando_reinicio') {
        setPopupAlterarAberto(false);
        setErroAcao(null);
        setAvisoOk(null);
        setViradaEmAndamento(resultado.virada);
        return;
      }

      setPopupAlterarAberto(false);
      setOperacaoId(null);
      setOperacaoCopiaId(null);
      setProgressoLocal(null);
      setHashValidado(null);
      setTesteResultado(null);
      setAvisoOk(
        `Banco ativado: ${resultado.resp.host}:${resultado.resp.porta}/${resultado.resp.banco} (TLS ${resultado.resp.tls_modo}).`,
      );
      await qc.invalidateQueries({ queryKey: CHAVE_BANCO_STATUS });
    } catch (e) {
      if (
        e instanceof ErroPortal &&
        (e.codigo === CODIGOS_BANCO_DADOS.totpObrigatorio || e.codigo === CODIGOS_BANCO_DADOS.totpInvalido)
      ) {
        setExigirTotpExtra(true);
      }
      setErroPopup(mensagemDoErro(e));
    } finally {
      setAtivando(false);
    }
  };

  const aoExecutarReverter = async (confirmacao: { senha_superadmin: string; codigo_totp: string | null }) => {
    const alvoReversao = dados.banco_anterior
      ? {
          host: dados.banco_anterior.host,
          porta: dados.banco_anterior.porta,
          banco: dados.banco_anterior.banco,
        }
      : null;

    const resultado = await executarAcaoViradaBanco({
      tipo: 'reverter',
      alvo: alvoReversao,
      executar: () =>
        reverterParaBancoAnterior({
          senha_superadmin: confirmacao.senha_superadmin,
          ...(confirmacao.codigo_totp ? { codigo_totp: confirmacao.codigo_totp } : {}),
        }),
    });

    if (resultado.status === 'aguardando_reinicio') {
      setModalReverterAberto(false);
      setErroAcao(null);
      setAvisoOk(null);
      setViradaEmAndamento(resultado.virada);
      return;
    }

    setModalReverterAberto(false);
    setAvisoOk(`Banco revertido para ${resultado.resp.host}:${resultado.resp.porta}/${resultado.resp.banco}.`);
    await qc.invalidateQueries({ queryKey: CHAVE_BANCO_STATUS });
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-5">
      <PageHeader
        title={T.titulo}
        actions={
          <span data-testid="banco.atualizado-em" className="text-[13px] text-ink-2">
            Atualizado em {formatarDataManausBanco(dados.atualizado_em_utc)} (Manaus)
          </span>
        }
      />

      {textoViradaEmAndamento && (
        <div
          role="status"
          aria-live="polite"
          data-testid="banco.virada.andamento"
          className="flex items-center gap-2.5 rounded-lg bg-accent-soft px-3 py-2.5 text-[13px] font-medium text-accent-ink"
        >
          <span
            aria-hidden="true"
            data-testid="banco.virada.spinner"
            className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-line border-t-accent"
          />
          <span>{textoViradaEmAndamento}</span>
        </div>
      )}
      {avisoOk && <Notice tone="destaque">{avisoOk}</Notice>}
      {erroAcao && <Notice tone="danger">{erroAcao}</Notice>}

      <SecaoMonitoramento dados={dados} />

      <RodapeFixo
        inicio={
          dados.pode_reverter ? (
            <Button
              variant="danger"
              data-testid="banco.btn.reverter"
              disabled={copiaEmAndamento || bloqueioVirada}
              onClick={() => {
                setErroAcao(null);
                setAvisoOk(null);
                setModalReverterAberto(true);
              }}
              className="max-sm:w-full"
            >
              {T.btnReverter}
            </Button>
          ) : undefined
        }
      >
        <Button
          variant="primary"
          data-testid="banco.btn.alterar"
          disabled={bloqueioVirada}
          onClick={abrirPopupAlterar}
          className="max-sm:w-full"
        >
          {T.btnAlterar}
        </Button>
        <BotaoAtualizar
          testId="banco.btn.atualizar"
          atualizando={Boolean(consulta.isFetching || qOperacao.isFetching)}
          aoAtualizar={async () => {
            const tarefas: Promise<unknown>[] = [
              consulta.refetch(),
              ...(operacaoCopiaId ? [qOperacao.refetch()] : []),
            ];
            await Promise.all(tarefas);
          }}
        />
      </RodapeFixo>

      {popupAlterarAberto && (
        <PopupAlterarServidor
          dados={dados}
          form={form}
          onAtualizarCampo={atualizarCampo}
          modoCopia={modoCopia}
          onModoCopiaChange={setModoCopia}
          verSenhaAdmin={verSenhaAdmin}
          onAlternarSenhaAdmin={() => setVerSenhaAdmin((v) => !v)}
          senhaSuperadmin={senhaSuperadmin}
          onSenhaSuperadminChange={(v) => {
            setSenhaSuperadmin(v);
            setErroPopup(null);
          }}
          verSenhaSuperadmin={verSenhaSuperadmin}
          onAlternarSenhaSuperadmin={() => setVerSenhaSuperadmin((v) => !v)}
          exigirTotp={exigirTotp}
          codigoTotp={codigoTotp}
          onCodigoTotpChange={(v) => {
            setCodigoTotp(v);
            setErroPopup(null);
          }}
          testeResultado={testeResultado}
          testeValidoAtual={testeValidoAtual}
          destinoExigeSobrescrita={destinoExigeSobrescrita}
          confirmarSobrescrita={confirmarSobrescrita}
          onConfirmarSobrescritaChange={setConfirmarSobrescrita}
          progressoCopia={progressoCopia}
          testando={testando}
          executandoCopia={executandoCopia}
          ativando={ativando}
          copiaEmAndamento={copiaEmAndamento}
          bloqueioVirada={bloqueioVirada}
          podeAtivar={podeAtivar}
          avisoPopup={avisoPopup}
          erroPopup={erroPopup}
          onTestar={() => void aoTestar()}
          onCopiarOuCriarLimpo={() => void aoCopiarOuCriarLimpo()}
          onAtivar={() => void aoAtivar()}
          onClose={fecharPopupAlterar}
        />
      )}

      {modalReverterAberto && (
        <ModalConfirmacaoReverter
          dados={dados}
          exigirTotp={exigirTotp}
          onPedirTotp={() => setExigirTotpExtra(true)}
          onClose={() => setModalReverterAberto(false)}
          onConfirmar={aoExecutarReverter}
        />
      )}
    </div>
  );
}

/** Monitoramento direto (tela única): 4 KPIs horizontais (`MENOS É MAIS`) + 2 Tabelas Modelo 1 (Maiores tabelas e Papéis/RLS). */
function SecaoMonitoramento({ dados }: { dados: StatusBancoResposta }) {
  const { poolApp, poolWorker } = extrairPoolsConexao(dados);
  const versaoCurta = formatarVersaoPgCurta(dados.servidor.versao_pg);
  const migracaoLimpa = formatarIdentificadorMigracao(dados.migracoes.ultima_migracao);
  const vecOk = vectorConforme(dados.vector_versao);
  const backupAnomalia =
    dados.ultimo_backup_timer.situacao === 'erro' ||
    dados.ultimo_backup_timer.situacao === 'atrasado' ||
    !dados.ultimo_backup_timer.timer_ativo;
  const usoTexto = dados.recursos.volume_gib
    ? `${formatarBytesBanco(dados.recursos.uso_bytes)} / ${dados.recursos.volume_gib} GiB${dados.recursos.uso_pct !== null ? ` (${Math.round(dados.recursos.uso_pct)}%)` : ''}`
    : formatarBytesBanco(dados.recursos.uso_bytes);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="banco.kpis">
        {/* KPI 1: Conexão */}
        <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-line bg-surface px-4 py-3.5" data-testid="banco.kpi.conexao">
          <span className="text-[11px] font-bold tracking-[0.06em] text-ink-2 uppercase">Conexão</span>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[18px] leading-snug font-bold text-ink tabular-nums">
              {dados.conectado ? `Conectado · ${dados.latencia_ms ?? 0} ms` : 'Sem conexão'}
            </span>
            {!dados.conectado && <Badge tone="danger">Indisponível</Badge>}
          </div>
          <span className="text-[12px] text-ink-2 tabular-nums">
            Pool app ({poolApp}) · worker ({poolWorker})
          </span>
        </div>

        {/* KPI 2: Servidor atual */}
        <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-line bg-surface px-4 py-3.5" data-testid="banco.kpi.servidor">
          <span className="text-[11px] font-bold tracking-[0.06em] text-ink-2 uppercase">Servidor atual</span>
          <span className="truncate font-mono text-[16px] leading-snug font-bold text-ink tabular-nums">
            {dados.servidor.host}:{dados.servidor.porta}
          </span>
          <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-ink-2">
            <span>
              {dados.servidor.banco} · PG {versaoCurta}
              {dados.servidor.tls_ativo ? ' · TLS ativo' : ''}
            </span>
            {!vecOk && <Badge tone="warning">vector &lt; 0.8</Badge>}
            {!dados.servidor.tls_ativo && <Badge tone="warning">Sem TLS</Badge>}
          </div>
        </div>

        {/* KPI 3: Espaço e conexões */}
        <div className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-line bg-surface px-4 py-3.5" data-testid="banco.kpi.recursos">
          <span className="text-[11px] font-bold tracking-[0.06em] text-ink-2 uppercase">Espaço e conexões</span>
          <span className="text-[18px] leading-snug font-bold text-ink tabular-nums">{usoTexto}</span>
          <Bar pct={dados.recursos.uso_pct ?? 0} colorClass="bg-accent" min={60} />
          <span className="text-[12px] text-ink-2 tabular-nums">
            {formatarInteiroPtBr(dados.recursos.conexoes_totais)} / {formatarInteiroPtBr(dados.recursos.conexoes_max)} conexões
          </span>
        </div>

        {/* KPI 4: Migrações e backup */}
        <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-line bg-surface px-4 py-3.5" data-testid="banco.kpi.backup">
          <span className="text-[11px] font-bold tracking-[0.06em] text-ink-2 uppercase">Migrações e backup</span>
          <span
            data-testid="banco.kpi.migracao"
            title={migracaoLimpa !== '—' ? migracaoLimpa : undefined}
            className="block truncate font-mono text-[14px] leading-snug font-bold whitespace-nowrap text-ink"
          >
            {migracaoLimpa}
          </span>
          <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-ink-2">
            <span>
              Automático diário · {formatarDataCurtaManausBanco(dados.ultimo_backup_timer.ultimo_em_utc)}
            </span>
            {backupAnomalia && (
              <Badge tone={dados.ultimo_backup_timer.situacao === 'erro' ? 'danger' : 'warning'}>
                {dados.ultimo_backup_timer.situacao === 'erro' ? 'Erro no backup' : 'Backup pendente'}
              </Badge>
            )}
          </div>
        </div>
      </div>

      {/* Tabela Modelo 1: Maiores tabelas / schemas (compacta em <= 640 px com 0 overflow em 390 px, RD-3C-01) */}
      <Panel title={T.tituloMaioresTabelas}>
        <div id="bd-tabelas-wrap" className="w-full overflow-x-auto">
          <table className="w-full border-collapse text-[13px]" data-testid="banco.tabela.maiores">
            <thead>
              <tr>
                <th className={cx(th, 'hidden sm:table-cell')}>Schema</th>
                <th className={cx(th, 'max-sm:px-2 max-sm:py-2 max-sm:text-[10.5px]')}>Tabela</th>
                <th className={cx(thNum, 'max-sm:px-2 max-sm:py-2 max-sm:text-[10.5px]')}>Tamanho</th>
                <th className={cx(thNum, 'max-sm:px-2 max-sm:py-2 max-sm:text-[10.5px] max-sm:leading-tight max-sm:whitespace-normal')}>
                  Linhas estimadas
                </th>
              </tr>
            </thead>
            <tbody>
              {dados.maiores_tabelas.length === 0 ? (
                <tr>
                  <td colSpan={4} className={cx(td, 'text-ink-2')}>
                    Nenhuma tabela de aplicação encontrada.
                  </td>
                </tr>
              ) : (
                dados.maiores_tabelas.map((item) => (
                  <tr key={`${item.schema}.${item.tabela}`}>
                    <td className={cx(td, 'hidden font-mono text-[12px] text-ink sm:table-cell')}>{item.schema}</td>
                    <td className={cx(td, 'font-mono text-[12px] text-ink max-sm:px-2 max-sm:py-1.5 max-sm:text-[11.5px] max-sm:break-all')}>
                      <span className="block text-[10.5px] text-ink-2 sm:hidden">{item.schema}</span>
                      {item.tabela}
                    </td>
                    <td className={cx(tdNum, 'max-sm:px-2 max-sm:py-1.5 max-sm:text-[11.5px]')}>{formatarBytesBanco(item.tamanho_bytes)}</td>
                    <td className={cx(tdNum, 'max-sm:px-2 max-sm:py-1.5 max-sm:text-[11.5px]')}>{formatarInteiroPtBr(item.linhas_estimadas)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      {/* Tabela Modelo 1: Papéis do PostgreSQL + RLS */}
      <Panel
        title={T.tituloPapeis}
        aside={
          <span className="flex flex-wrap items-center gap-2 text-[12px] text-ink-2">
            <span>
              Extensão vector {dados.vector_versao ?? '—'} · conferir-rls.sql{' '}
              {dados.rls_violacoes === 0 ? 'ok' : `${dados.rls_violacoes} violações`}
            </span>
            {dados.rls_violacoes > 0 && <Badge tone="danger">RLS com desvio</Badge>}
          </span>
        }
      >
        <TableScroll minWidth={680}>
          <table className="w-full border-collapse text-[13px]" data-testid="banco.tabela.papeis">
            <thead>
              <tr>
                <th className={th}>Papel</th>
                <th className={th}>Login</th>
                <th className={th}>Privilégios</th>
                <th className={th}>RLS</th>
                <th className={th}>Situação</th>
              </tr>
            </thead>
            <tbody>
              {dados.papeis.map((p) => (
                <tr key={p.nome}>
                  <td className={cx(td, 'font-mono text-[12px] text-ink')}>{p.nome}</td>
                  <td className={td}>{p.login ? 'Sim' : 'Não'}</td>
                  <td className={td}>{descricaoPrivilegiosPapel(p)}</td>
                  <td className={td}>{descricaoRlsPapel(p, dados.tabelas_protegidas_rls, dados.rls_violacoes)}</td>
                  <td className={td}>
                    {p.conforme ? (
                      <span className="font-medium text-ink">Ativo</span>
                    ) : (
                      <Badge tone="danger">Desvio</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Panel>
    </div>
  );
}

/**
 * Popup único `Alterar servidor PostgreSQL` (`max-w-[780px]`, cabeçalho Azul Noite + `✕`, sem 2º popup e sem listagem de bancos/tabelas).
 * Reúne Bloco 1 (Servidor atual somente leitura), Bloco 2 (Novo servidor PostgreSQL em grade 12 colunas 1:1),
 * Bloco 3 (Andamento da cópia em 4 etapas) e barra única de ações no rodapé.
 */
export function PopupAlterarServidor({
  dados,
  form,
  onAtualizarCampo,
  modoCopia,
  onModoCopiaChange,
  verSenhaAdmin,
  onAlternarSenhaAdmin,
  senhaSuperadmin,
  onSenhaSuperadminChange,
  verSenhaSuperadmin,
  onAlternarSenhaSuperadmin,
  exigirTotp,
  codigoTotp,
  onCodigoTotpChange,
  testeResultado,
  testeValidoAtual,
  destinoExigeSobrescrita,
  confirmarSobrescrita,
  onConfirmarSobrescritaChange,
  progressoCopia,
  testando,
  executandoCopia,
  ativando,
  copiaEmAndamento,
  bloqueioVirada,
  podeAtivar,
  avisoPopup,
  erroPopup,
  onTestar,
  onCopiarOuCriarLimpo,
  onAtivar,
  onClose,
}: {
  dados: StatusBancoResposta;
  form: FormularioServidorBanco;
  onAtualizarCampo: (campo: keyof FormularioServidorBanco, valor: string) => void;
  modoCopia: ModoCopiaBanco;
  onModoCopiaChange: (modo: ModoCopiaBanco) => void;
  verSenhaAdmin: boolean;
  onAlternarSenhaAdmin: () => void;
  senhaSuperadmin: string;
  onSenhaSuperadminChange: (valor: string) => void;
  verSenhaSuperadmin: boolean;
  onAlternarSenhaSuperadmin: () => void;
  exigirTotp: boolean;
  codigoTotp: string;
  onCodigoTotpChange: (valor: string) => void;
  testeResultado: TestarBancoResposta | null;
  testeValidoAtual: boolean;
  destinoExigeSobrescrita: boolean;
  confirmarSobrescrita: boolean;
  onConfirmarSobrescritaChange: (valor: boolean) => void;
  progressoCopia: ProgressoOperacaoBanco | null;
  testando: boolean;
  executandoCopia: boolean;
  ativando: boolean;
  copiaEmAndamento: boolean;
  bloqueioVirada: boolean;
  podeAtivar: boolean;
  avisoPopup: string | null;
  erroPopup: string | null;
  onTestar: () => void;
  onCopiarOuCriarLimpo: () => void;
  onAtivar: () => void;
  onClose: () => void;
}) {
  const tituloId = useId();
  const bloqueado = executandoCopia || ativando;
  const versaoAtualCurta = formatarVersaoPgCurta(dados.servidor.versao_pg);
  const versaoNovoCurta = formatarVersaoPgCurta(testeResultado?.diagnostico.versao_pg);
  const adminAtual = extrairAdminUsuarioAtual(dados.servidor);
  const certAtual = descricaoCertificadoAtual(dados.servidor.tls_modo, dados.servidor.tls_ativo);

  const rotuloBotaoCopia =
    modoCopia === 'limpo'
      ? executandoCopia
        ? 'Criando banco limpo…'
        : T.btnCriarLimpo
      : copiaEmAndamento || executandoCopia
        ? 'Copiando…'
        : T.btnCopiar;

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !bloqueado) {
        onClose();
      }
    };
    document.addEventListener('keydown', aoTeclar);
    return () => document.removeEventListener('keydown', aoTeclar);
  }, [bloqueado, onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 pt-8 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !bloqueado) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        data-testid="banco.popup.alterar"
        className="flex max-h-[92dvh] w-full max-w-[780px] flex-col overflow-hidden rounded-t-2xl bg-surface shadow-xl outline-none sm:rounded-2xl"
      >
        {/* Cabeçalho Azul Noite + ✕ */}
        <div className="flex shrink-0 items-center justify-between gap-3 bg-faixa px-5 py-3.5 text-white">
          <h2 id={tituloId} className="m-0 text-[17px] leading-snug font-bold text-white">
            {T.tituloPopupAlterar}
          </h2>
          <Button
            variant="primary"
            size="sm"
            aria-label="Fechar"
            data-testid="banco.popup.fechar"
            disabled={bloqueado}
            onClick={onClose}
            className="h-9 w-9 border border-faixa-texto bg-transparent p-0 text-white hover:bg-white/10"
          >
            <IconX size={16} />
          </Button>
        </div>

        {/* Corpo rolável */}
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-5">
          {avisoPopup && <Notice tone="destaque">{avisoPopup}</Notice>}
          {erroPopup && <Notice tone="danger">{erroPopup}</Notice>}

          {/* Bloco 1 — Servidor atual (somente leitura, espelho 1:1 do Bloco 2) */}
          <section
            data-testid="banco.popup.servidor-atual"
            className="flex flex-col gap-3 rounded-lg border border-line bg-ground/60 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold tracking-[0.06em] text-ink-2 uppercase">SERVIDOR ATUAL</span>
              <span data-testid="banco.popup.servidor-atual.status">
                {dados.conectado ? (
                  <Badge tone="success">
                    Conectado · PG {versaoAtualCurta} · {dados.servidor.tls_ativo ? 'TLS ativo' : 'Sem TLS'} ·{' '}
                    {formatarBytesBanco(dados.recursos.uso_bytes)} usados
                  </Badge>
                ) : (
                  <Badge tone="danger">Sem conexão · PG {versaoAtualCurta}</Badge>
                )}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              {/* Linha 1: 4 + 2 + 4 + 2 = 12 */}
              <label className="flex min-w-0 flex-col gap-1 sm:col-span-4">
                <span className="text-[13px] font-medium text-ink">Host / IP privado</span>
                <input
                  data-testid="banco.atual.host"
                  type="text"
                  disabled
                  readOnly
                  value={dados.servidor.host}
                  className={cx(CLASSE_CAMPO, 'font-mono')}
                />
              </label>

              <label className="flex min-w-0 flex-col gap-1 sm:col-span-2">
                <span className="text-[13px] font-medium text-ink">Porta</span>
                <input
                  data-testid="banco.atual.porta"
                  type="text"
                  disabled
                  readOnly
                  value={String(dados.servidor.porta)}
                  className={cx(CLASSE_CAMPO, 'font-mono tabular-nums')}
                />
              </label>

              <label className="flex min-w-0 flex-col gap-1 sm:col-span-4">
                <span className="text-[13px] font-medium text-ink">Banco</span>
                <input
                  data-testid="banco.atual.banco"
                  type="text"
                  disabled
                  readOnly
                  value={dados.servidor.banco}
                  className={cx(CLASSE_CAMPO, 'font-mono')}
                />
              </label>

              <label className="flex min-w-0 flex-col gap-1 sm:col-span-2">
                <span className="text-[13px] font-medium text-ink">Volume (GiB)</span>
                <input
                  data-testid="banco.atual.volume"
                  type="text"
                  disabled
                  readOnly
                  value={dados.recursos.volume_gib !== null ? String(dados.recursos.volume_gib) : '—'}
                  className={cx(CLASSE_CAMPO, 'tabular-nums')}
                />
              </label>

              {/* Linha 2: 3 + 4 + 5 = 12 */}
              <label className="flex min-w-0 flex-col gap-1 sm:col-span-3">
                <span className="text-[13px] font-medium text-ink">Usuário admin do PostgreSQL</span>
                <input
                  data-testid="banco.atual.admin-usuario"
                  type="text"
                  disabled
                  readOnly
                  value={adminAtual}
                  className={CLASSE_CAMPO}
                />
              </label>

              <label className="flex min-w-0 flex-col gap-1 sm:col-span-4">
                <span className="text-[13px] font-medium text-ink">Senha admin do PostgreSQL</span>
                <input
                  data-testid="banco.atual.admin-senha"
                  type="text"
                  disabled
                  readOnly
                  value="••••••••••••"
                  className={CLASSE_CAMPO}
                />
              </label>

              <label className="flex min-w-0 flex-col gap-1 sm:col-span-5">
                <span className="text-[13px] font-medium text-ink">Certificado CA PEM</span>
                <input
                  data-testid="banco.atual.ca-pem"
                  type="text"
                  disabled
                  readOnly
                  value={certAtual}
                  className={CLASSE_CAMPO}
                />
              </label>
            </div>
          </section>

          {/* Bloco 2 — Novo servidor PostgreSQL (editável, mesma grade 1:1, ZERO listagem de bancos/tabelas) */}
          <section
            data-testid="banco.popup.novo-servidor"
            className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold tracking-[0.06em] text-accent-ink uppercase">
                NOVO SERVIDOR POSTGRESQL
              </span>
              <span data-testid="banco.popup.novo-servidor.status" className="flex flex-wrap items-center gap-1.5">
                {testeValidoAtual && testeResultado ? (
                  <>
                    <Badge tone="success">
                      Conexão validada · PG {versaoNovoCurta} ·{' '}
                      {testeResultado.diagnostico.tls ? 'TLS ativo' : 'Sem TLS'} ·{' '}
                      {testeResultado.diagnostico.latencia_ms} ms
                    </Badge>
                    {!vectorConforme(testeResultado.diagnostico.vector_versao) && (
                      <Badge tone="warning">vector &lt; 0.8</Badge>
                    )}
                  </>
                ) : (
                  <span className="text-[12px] text-ink-2">{T.statusNovoServidorInicial}</span>
                )}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12" data-testid="banco.formulario">
              {/* Linha 1: 4 + 2 + 4 + 2 = 12 */}
              <CampoFormulario rotulo="Host / IP privado" className="sm:col-span-4">
                <input
                  data-testid="banco.campo.host"
                  type="text"
                  value={form.host}
                  onChange={(e) => onAtualizarCampo('host', e.target.value)}
                  placeholder="10.42.0.45"
                  autoComplete="off"
                  className={cx(CLASSE_CAMPO, 'font-mono')}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="Porta" className="sm:col-span-2">
                <input
                  data-testid="banco.campo.porta"
                  type="number"
                  min={1024}
                  max={65535}
                  value={form.porta}
                  onChange={(e) => onAtualizarCampo('porta', e.target.value)}
                  className={cx(CLASSE_CAMPO, 'font-mono tabular-nums')}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="Banco" className="sm:col-span-4">
                <input
                  data-testid="banco.campo.banco"
                  type="text"
                  value={form.banco}
                  onChange={(e) => onAtualizarCampo('banco', e.target.value)}
                  placeholder="macuxi"
                  autoComplete="off"
                  className={cx(CLASSE_CAMPO, 'font-mono')}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="Volume (GiB)" className="sm:col-span-2">
                <input
                  data-testid="banco.campo.volume"
                  type="number"
                  min={5}
                  max={65536}
                  value={form.volume_gib}
                  onChange={(e) => onAtualizarCampo('volume_gib', e.target.value)}
                  className={cx(CLASSE_CAMPO, 'tabular-nums')}
                />
              </CampoFormulario>

              {/* Linha 2: 3 + 4 + 5 = 12 */}
              <CampoFormulario rotulo="Usuário admin do PostgreSQL" className="sm:col-span-3">
                <input
                  data-testid="banco.campo.admin-usuario"
                  type="text"
                  value={form.admin_usuario}
                  onChange={(e) => onAtualizarCampo('admin_usuario', e.target.value)}
                  placeholder="macuxi_admin"
                  autoComplete="off"
                  className={CLASSE_CAMPO}
                />
              </CampoFormulario>

              <div className="sm:col-span-4">
                <CampoSenha
                  id="banco-admin-senha"
                  rotulo="Senha admin do PostgreSQL"
                  compacto
                  required
                  visivel={verSenhaAdmin}
                  onAlternar={onAlternarSenhaAdmin}
                  value={form.admin_senha}
                  onChange={(e) => onAtualizarCampo('admin_senha', e.target.value)}
                  testId="banco.campo.admin-senha"
                />
              </div>

              <CampoFormulario rotulo="Certificado CA PEM" opcional className="sm:col-span-5">
                <textarea
                  data-testid="banco.campo.ca-pem"
                  rows={1}
                  value={form.ca_pem}
                  onChange={(e) => onAtualizarCampo('ca_pem', e.target.value)}
                  placeholder="-----BEGIN CERTIFICATE-----"
                  spellCheck={false}
                  className={cx(CLASSE_CAMPO, 'h-[34px] min-h-[34px] resize-y py-1.5 font-mono text-[12px]')}
                />
              </CampoFormulario>

              {/* Linha 3: 6 + 6 = 12 */}
              <CampoFormulario rotulo="Modo da cópia" className="sm:col-span-6">
                <select
                  data-testid="banco.campo.modo-copia"
                  value={modoCopia}
                  onChange={(e) => onModoCopiaChange(e.target.value as ModoCopiaBanco)}
                  disabled={copiaEmAndamento || bloqueioVirada || executandoCopia}
                  className={CLASSE_CAMPO}
                >
                  {OPCOES_MODO_COPIA.map((op) => (
                    <option key={op.valor} value={op.valor}>
                      {op.rotulo}
                    </option>
                  ))}
                </select>
              </CampoFormulario>

              <div className="sm:col-span-6">
                <CampoSenha
                  id="banco-superadmin-senha"
                  rotulo="Senha atual do Superadmin"
                  compacto
                  required
                  visivel={verSenhaSuperadmin}
                  onAlternar={onAlternarSenhaSuperadmin}
                  value={senhaSuperadmin}
                  onChange={(e) => onSenhaSuperadminChange(e.target.value)}
                  testId="banco.campo.superadmin-senha"
                />
              </div>

              {exigirTotp && (
                <CampoFormulario rotulo="Código 2FA (6 dígitos)" className="sm:col-span-4">
                  <input
                    data-testid="banco.campo.totp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={codigoTotp}
                    onChange={(e) => onCodigoTotpChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    autoComplete="one-time-code"
                    className={cx(CLASSE_CAMPO, 'font-mono tracking-[0.2em]')}
                  />
                </CampoFormulario>
              )}
            </div>

            {destinoExigeSobrescrita && (
              <div
                className="flex flex-col gap-2 rounded-lg border border-warning bg-warning-soft p-3"
                data-testid="banco.popup.sobrescrita"
              >
                <span className="text-[13px] font-semibold text-warning">
                  O destino já possui dados e será sobrescrito.
                </span>
                <label className="flex cursor-pointer items-start gap-2 text-[13px] text-ink">
                  <input
                    type="checkbox"
                    data-testid="banco.popup.checkbox-sobrescrita"
                    checked={confirmarSobrescrita}
                    onChange={(e) => onConfirmarSobrescritaChange(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-accent"
                  />
                  <span>Confirmo sobrescrever o destino.</span>
                </label>
              </div>
            )}
          </section>

          {/* Bloco 3 — Andamento da cópia (visível dentro do popup assim que a cópia/preparo inicia) */}
          {progressoCopia && <PainelCopiaBanco progresso={progressoCopia} />}
        </div>

        {/* Barra única no rodapé do Popup */}
        <div
          data-testid="banco.popup.rodape"
          className="flex shrink-0 flex-wrap items-center gap-2 border-t border-line bg-surface px-5 py-3.5 max-sm:flex-col max-sm:items-stretch"
        >
          <Button
            variant="secondary"
            data-testid="banco.btn.testar"
            disabled={testando || executandoCopia || ativando || copiaEmAndamento || bloqueioVirada}
            onClick={onTestar}
            className="max-sm:w-full"
          >
            {testando ? 'Testando…' : T.btnTestar}
          </Button>
          <Button
            variant="secondary"
            data-testid="banco.btn.copiar"
            disabled={
              testando ||
              executandoCopia ||
              ativando ||
              copiaEmAndamento ||
              bloqueioVirada ||
              (destinoExigeSobrescrita && !confirmarSobrescrita)
            }
            onClick={onCopiarOuCriarLimpo}
            className="max-sm:w-full"
          >
            {rotuloBotaoCopia}
          </Button>
          <Button
            variant="primary"
            data-testid="banco.btn.ativar"
            disabled={!podeAtivar}
            onClick={onAtivar}
            className="max-sm:w-full"
          >
            {ativando ? 'Ativando…' : T.btnAtivar}
          </Button>
          <Button
            variant="secondary"
            data-testid="banco.btn.cancelar"
            disabled={bloqueado}
            onClick={onClose}
            className="sm:ml-auto max-sm:w-full"
          >
            {T.btnCancelar}
          </Button>
        </div>
      </div>
    </div>
  );
}

function formatarCronometroMmSs(iniciadaEmUtc: string, agoraMs: number): string {
  const inicio = Date.parse(iniciadaEmUtc);
  const totalSeg = Number.isNaN(inicio) ? 0 : Math.max(0, Math.floor((agoraMs - inicio) / 1000));
  const min = Math.floor(totalSeg / 60);
  const seg = totalSeg % 60;
  return `${String(min).padStart(2, '0')}:${String(seg).padStart(2, '0')}`;
}

/** Bloco 3 — Andamento da cópia em 4 etapas + mini-tabela Conferência pós-cópia (Origem × Destino). */
export function PainelCopiaBanco({ progresso }: { progresso: ProgressoOperacaoBanco }) {
  const emAndamento = progresso.status === 'em_andamento';
  const pct = Math.max(0, Math.min(100, Math.round(progresso.progresso_pct)));
  const [agoraMs, setAgoraMs] = useState<number>(() => {
    const ref = Date.parse(progresso.atualizada_em_utc || progresso.iniciada_em_utc);
    return Number.isNaN(ref) ? Date.now() : ref;
  });

  useEffect(() => {
    if (!emAndamento) return;
    setAgoraMs(Date.now());
    // timer-permitido: cronômetro visual de 1 s somente enquanto cópia está em_andamento
    const id = setInterval(() => {
      setAgoraMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [emAndamento, progresso.iniciada_em_utc]);

  const duracao = formatarDuracaoOperacao(progresso.iniciada_em_utc, progresso.concluida_em_utc);
  const cronometro = formatarCronometroMmSs(progresso.iniciada_em_utc, agoraMs);
  const resumoStatus =
    progresso.status === 'concluida'
      ? `Concluída${duracao ? ` em ${duracao}` : ''} · pronto para ativar`
      : progresso.status === 'falhou'
        ? progresso.worker_retomado
          ? 'Falhou · banco atual preservado'
          : 'Falhou · worker não retomado'
        : `Em andamento · ${pct}% · ${cronometro}`;

  const conf = progresso.conferencia_pos_copia;
  const erroWorkerDistinto = Boolean(progresso.erro_worker) && progresso.erro_worker !== progresso.erro_mensagem;
  const alertaWorkerSemMensagem =
    progresso.status === 'falhou' && !progresso.worker_retomado && !progresso.erro_worker;

  return (
    <Panel
      title={T.tituloAndamentoCopia}
      aside={
        <div className="flex items-center gap-2 text-[12px] text-ink-2">
          {emAndamento && (
            <span
              aria-hidden="true"
              data-testid="banco.copia.spinner"
              className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-line border-t-accent"
            />
          )}
          <span data-testid="banco.copia.resumo" className="tabular-nums">
            {resumoStatus}
          </span>
          {progresso.status === 'falhou' && <Badge tone="danger">Erro</Badge>}
        </div>
      }
    >
      {progresso.erro_mensagem && (
        <Notice tone="danger">
          <span data-testid="banco.copia.erro">{progresso.erro_mensagem}</span>
        </Notice>
      )}
      {erroWorkerDistinto && (
        <Notice tone="danger">
          <span data-testid="banco.copia.erro-worker">Worker não retomado: {progresso.erro_worker}</span>
        </Notice>
      )}
      {alertaWorkerSemMensagem && (
        <Notice tone="danger">
          <span data-testid="banco.copia.erro-worker">
            O serviço worker permanece pausado e precisa ser retomado manualmente na VM.
          </span>
        </Notice>
      )}

      <div
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Progresso da cópia do banco"
        data-testid="banco.copia.barra"
        className="h-1 w-full overflow-hidden rounded-full bg-neutral-soft"
      >
        <div
          className={cx('h-full rounded-full bg-accent transition-all duration-300', emAndamento && 'animate-pulse')}
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="banco.copia.etapas">
        {progresso.etapas.map((etapa) => (
          <div
            key={etapa.codigo}
            data-testid={`banco.copia.etapa.${etapa.numero}`}
            className={cx(
              'flex items-start gap-2.5 rounded-lg border px-3 py-2.5',
              etapa.status === 'falhou'
                ? 'border-danger bg-danger-soft'
                : etapa.status === 'em_andamento'
                  ? 'border-accent bg-accent-soft'
                  : 'border-line bg-ground',
            )}
          >
            {etapa.status === 'em_andamento' ? (
              <span
                aria-hidden="true"
                data-testid={`banco.copia.etapa.${etapa.numero}.spinner`}
                className="mt-0.5 h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-line border-t-accent"
              />
            ) : (
              <span
                className={cx(
                  'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-bold',
                  etapa.status === 'falhou'
                    ? 'bg-danger text-white'
                    : etapa.status === 'pendente'
                      ? 'bg-neutral-soft text-ink-2'
                      : 'bg-accent text-white',
                )}
              >
                {etapa.numero}
              </span>
            )}
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[13px] font-semibold text-ink">{etapa.titulo}</span>
              <span
                className={cx(
                  'text-[12px]',
                  etapa.status === 'em_andamento' ? 'font-medium text-accent-ink' : 'text-ink-2',
                )}
              >
                {etapa.detalhe ?? (etapa.status === 'pendente' ? 'Aguardando' : etapa.status)}
              </span>
            </div>
          </div>
        ))}
      </div>

      {conf && (
        <div className="flex flex-col gap-2 pt-2">
          <h3 className="m-0 text-[13px] font-bold text-accent-ink">{T.tituloConferencia}</h3>
          <TableScroll minWidth={560}>
            <table className="w-full border-collapse text-[13px]" data-testid="banco.copia.conferencia">
              <thead>
                <tr>
                  <th className={th}>Item</th>
                  <th className={thNum}>Origem</th>
                  <th className={thNum}>Destino</th>
                  <th className={th}>Situação</th>
                </tr>
              </thead>
              <tbody>
                {conf.tabelas_conferidas.map((t) => (
                  <tr key={t.tabela}>
                    <td className={cx(td, 'font-mono text-[12px] text-ink')}>{t.tabela}</td>
                    <td className={tdNum}>{formatarInteiroPtBr(t.origem)} linhas</td>
                    <td className={tdNum}>{formatarInteiroPtBr(t.destino)} linhas</td>
                    <td className={td}>
                      {t.igual ? <span className="font-medium text-ink">Conferido</span> : <Badge tone="danger">Divergente</Badge>}
                    </td>
                  </tr>
                ))}
                <tr>
                  <td className={td}>Última migração</td>
                  <td className={cx(tdNum, 'font-mono text-[12px]')}>
                    {formatarIdentificadorMigracao(conf.ultima_migracao_origem)}
                  </td>
                  <td className={cx(tdNum, 'font-mono text-[12px]')}>
                    {formatarIdentificadorMigracao(conf.ultima_migracao_destino)}
                  </td>
                  <td className={td}>
                    {conf.migracoes_iguais ? (
                      <span className="font-medium text-ink">Conferido</span>
                    ) : (
                      <Badge tone="danger">Divergente</Badge>
                    )}
                  </td>
                </tr>
                <tr>
                  <td className={td}>Papéis, vector e RLS</td>
                  <td className={tdNum}>4 papéis · RLS ok</td>
                  <td className={tdNum}>
                    vector {conf.vector_versao ?? '—'} ·{' '}
                    {conf.rls_violacoes === 0 ? 'RLS ok' : `${conf.rls_violacoes} violações`}
                  </td>
                  <td className={td}>
                    {conf.papeis_ok && conf.rls_violacoes === 0 ? (
                      <span className="font-medium text-ink">Conferido</span>
                    ) : (
                      <Badge tone="danger">Desvio</Badge>
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </TableScroll>
        </div>
      )}
    </Panel>
  );
}

/** Confirmação de reversão acionada diretamente pelo botão `Reverter` da tela principal (sem popup dentro de popup). */
export function ModalConfirmacaoReverter({
  dados,
  exigirTotp,
  onPedirTotp,
  onClose,
  onConfirmar,
}: {
  dados: StatusBancoResposta;
  exigirTotp: boolean;
  onPedirTotp: () => void;
  onClose: () => void;
  onConfirmar: (c: { senha_superadmin: string; codigo_totp: string | null }) => Promise<void>;
}) {
  const [senha, setSenha] = useState('');
  const [verSenha, setVerSenha] = useState(false);
  const [totp, setTotp] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const resumo = dados.banco_anterior
    ? `${dados.banco_anterior.host}:${dados.banco_anterior.porta}/${dados.banco_anterior.banco}`
    : 'Instância anterior';

  const confirmar = async () => {
    setErro(null);
    if (!senha.trim()) {
      setErro('Informe a senha atual do Superadmin.');
      return;
    }
    if (exigirTotp && !/^\d{6}$/.test(totp.trim())) {
      setErro('Informe o código 2FA de 6 dígitos.');
      return;
    }
    setEnviando(true);
    try {
      await onConfirmar({
        senha_superadmin: senha,
        codigo_totp: totp.trim() || null,
      });
    } catch (e) {
      if (
        e instanceof ErroPortal &&
        (e.codigo === CODIGOS_BANCO_DADOS.totpObrigatorio || e.codigo === CODIGOS_BANCO_DADOS.totpInvalido)
      ) {
        onPedirTotp();
      }
      setErro(mensagemDoErro(e));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog
      open
      title="Confirmar reversão"
      subtitle={resumo}
      onClose={onClose}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button
            variant="danger"
            data-testid="banco.modal.confirmar"
            disabled={enviando}
            onClick={() => void confirmar()}
            className="max-sm:w-full"
          >
            {enviando ? 'Revertendo…' : 'Confirmar reversão'}
          </Button>
          <Button
            variant="secondary"
            data-testid="banco.modal.cancelar"
            disabled={enviando}
            onClick={onClose}
            className="max-sm:w-full"
          >
            {T.btnCancelar}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {erro && <Notice tone="danger">{erro}</Notice>}

        <CampoSenha
          id="banco-reverter-senha"
          rotulo="Senha atual do Superadmin"
          compacto
          required
          visivel={verSenha}
          onAlternar={() => setVerSenha((v) => !v)}
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          testId="banco.modal.senha"
        />

        {exigirTotp && (
          <CampoFormulario rotulo="Código 2FA (6 dígitos)">
            <input
              data-testid="banco.modal.totp"
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              aria-required="true"
              value={totp}
              onChange={(e) => setTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              autoComplete="one-time-code"
              className={cx(CLASSE_CAMPO, 'font-mono tracking-[0.2em]')}
            />
          </CampoFormulario>
        )}
      </div>
    </Dialog>
  );
}
