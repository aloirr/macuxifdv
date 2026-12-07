'use client';

/**
 * Frente D — `/config › Banco de Dados` no Macuxi FDV (ADR 0091; paridade 1:1 com Macuxi ERP; simulações aprovadas em 05/12/2026).
 *
 * Regras atendidas integralmente:
 * - Exclusivo do Master (`perfil_plataforma === 'superadmin'`, RN-BD-01);
 * - `MENOS É MAIS`: 4 KPIs largura total em linha única, formulário em grade de 12 colunas, zero presets;
 * - Abas com sublinhado Azul Noite (`Abas` do `@macuxi/ui/web`, zero laranja);
 * - Selo só na exceção: ZERO badge verde (`conectado`, `Ativo`, `Conferido` em texto limpo Grafite);
 * - Tabela Modelo 1 única (`TableScroll`, `th`, `thNum`, `td`, `tdNum`) com rolagem horizontal em 390 px;
 * - Botões sempre embaixo e juntos (`RodapeFixo`): `Atualizar` na aba Monitoramento; os botões de migração + `Atualizar` + `Reverter` juntos na aba Configurar e trocar servidor;
 * - Zero cor literal (apenas tokens semânticos); preservação do botão `Baixar app oficial` via `AppShell` (`CascaBko`).
 */
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CODIGOS_BANCO_DADOS,
  type MaiorTabelaBanco,
  type ProgressoOperacaoBanco,
  type ResumoBancoServidor,
  type StatusBancoResposta,
  type TestarBancoResposta,
} from '@macuxi/platform-sdk';
import {
  Abas,
  Badge,
  Bar,
  Button,
  CampoFormulario,
  CampoSenha,
  CLASSE_CAMPO,
  cx,
  Dialog,
  ErrorBlock,
  LoadingBlock,
  Notice,
  PageHeader,
  PainelAba,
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
  bancoTemDadosOuTabelas,
  chaveServidorDestino,
  descricaoPrivilegiosPapel,
  descricaoRlsPapel,
  erroExigeSobrescritaBanco,
  formatarBytesBanco,
  formatarDataCurtaManausBanco,
  formatarDataManausBanco,
  formatarDuracaoOperacao,
  formatarInteiroPtBr,
  FORMULARIO_SERVIDOR_INICIAL,
  hashCamposDestino,
  iniciarCopiaBanco,
  inspecionarServidorBanco,
  INTERVALO_OPERACAO_BANCO_MS,
  lerProgressoOperacaoBanco,
  lerStatusBanco,
  montarDestinoDoFormulario,
  montarOpcoesBancos,
  podeAtivarServidor,
  prepararNovoBanco,
  reverterParaBancoAnterior,
  rotuloSituacaoBanco,
  situacaoBancoExcecao,
  testarConexaoBanco,
  TEXTOS_BANCO_DADOS as T,
  vectorConforme,
  type FormularioServidorBanco,
} from '@/lib/portal-banco-dados';

import { SemAcessoTimeMacuxi, useTimeMacuxi } from './base';
import { BotaoAtualizar } from './botao-atualizar';

export { ehQuedaReinicioApi };

export const CHAVE_BANCO_STATUS = ['portal', 'banco', 'status'] as const;
export const chaveOperacaoBanco = (id: string) => ['portal', 'banco', 'operacao', id] as const;

type AbaBanco = 'monitoramento' | 'trocar';
type AcaoModalBanco = 'preparar' | 'copiar' | 'ativar' | 'reverter';

const ABAS_BANCO = [
  { id: 'monitoramento' as const, rotulo: T.abaMonitoramento, testid: 'banco.aba.monitoramento' },
  { id: 'trocar' as const, rotulo: T.abaTrocar, testid: 'banco.aba.trocar' },
] as const;

const CLASSE_BOTAO_REVERTER =
  'inline-flex h-[34px] max-sm:min-h-[44px] max-sm:w-full sm:ml-auto items-center justify-center rounded-md border border-danger bg-danger-soft px-3.5 text-[13px] font-semibold text-danger transition-colors hover:bg-danger hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:border-line disabled:bg-neutral-soft disabled:text-texto-apoio';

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
  abaInicial = 'monitoramento',
  progressoInicial = null,
  testeInicial = null,
  formularioInicial,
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
  abaInicial?: AbaBanco;
  progressoInicial?: ProgressoOperacaoBanco | null;
  testeInicial?: TestarBancoResposta | null;
  formularioInicial?: Partial<FormularioServidorBanco>;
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
        }
      : {}),
    ...formularioInicial,
  };

  const [aba, setAba] = useState<AbaBanco>(abaInicial);
  const [form, setForm] = useState<FormularioServidorBanco>(formBase);
  const [verSenhaAdmin, setVerSenhaAdmin] = useState(false);

  const [testeResultado, setTesteResultado] = useState<TestarBancoResposta | null>(testeInicial);
  const [chaveServidorValidado, setChaveServidorValidado] = useState<string | null>(
    testeInicial ? chaveServidorDestino(formBase) : null,
  );
  const [bancosDestino, setBancosDestino] = useState<ResumoBancoServidor[]>(testeInicial?.bancos_destino ?? []);
  const [bancosOrigem, setBancosOrigem] = useState<string[]>(testeInicial?.bancos_origem ?? []);
  const [tabelasDestino, setTabelasDestino] = useState<MaiorTabelaBanco[]>(testeInicial?.tabelas ?? []);
  const [bancoInspecionado, setBancoInspecionado] = useState<string | null>(testeInicial?.destino.banco ?? null);
  const [inspecionando, setInspecionando] = useState(false);

  const [hashValidado, setHashValidado] = useState<string | null>(null);
  const [operacaoId, setOperacaoId] = useState<string | null>(progressoInicial?.operacao_id ?? testeInicial?.operacao_id ?? null);
  const [operacaoCopiaId, setOperacaoCopiaId] = useState<string | null>(progressoInicial?.operacao_id ?? null);
  const [forcarSobrescrita, setForcarSobrescrita] = useState(false);

  const [testando, setTestando] = useState(false);
  const [avisoOk, setAvisoOk] = useState<string | null>(avisoOkInicial);
  const [erroAcao, setErroAcao] = useState<string | null>(erroAcaoInicial);
  const [viradaEmAndamento, setViradaEmAndamento] = useState<ViradaBancoEmAndamento | null>(viradaInicial);

  const [modalAcao, setModalAcao] = useState<AcaoModalBanco | null>(null);
  const [exigirTotpExtra, setExigirTotpExtra] = useState(false);

  const qOperacao = useQuery({
    queryKey: operacaoCopiaId ? chaveOperacaoBanco(operacaoCopiaId) : ['portal', 'banco', 'operacao', 'nenhuma'],
    queryFn: () => lerProgressoOperacaoBanco(operacaoCopiaId!),
    enabled: Boolean(operacaoCopiaId),
    initialData: progressoInicial ?? undefined,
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
          setHashValidado(null);
          setAba('monitoramento');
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

  const progressoCopia = qOperacao.data ?? progressoInicial;
  const copiaEmAndamento = progressoCopia?.status === 'em_andamento';
  const copiaFalhou = progressoCopia?.status === 'falhou';
  const copiaPediuSobrescrita = Boolean(
    copiaFalhou && erroExigeSobrescritaBanco(progressoCopia?.erro_codigo, progressoCopia?.erro_mensagem),
  );
  const sobrescritaForcada = forcarSobrescrita || copiaPediuSobrescrita;

  const bloqueioVirada = Boolean(viradaEmAndamento) || Boolean(dados.operacao_vm_em_andamento);
  const textoViradaEmAndamento = mensagemViradaEmAndamento(viradaEmAndamento, Boolean(dados.operacao_vm_em_andamento));

  const hashAtual = hashCamposDestino(form);
  const chaveServidorAtual = chaveServidorDestino(form);
  const mesmoServidorValidado = Boolean(testeResultado && chaveServidorValidado && chaveServidorAtual === chaveServidorValidado);
  const mesmoDestinoValidado = Boolean(operacaoId && hashValidado && hashAtual === hashValidado);
  const podePreparar = (mesmoDestinoValidado || mesmoServidorValidado) && !copiaEmAndamento && !bloqueioVirada;
  const podeAtivar =
    podeAtivarServidor({
      hashAtual,
      hashValidado,
      operacaoId,
      copiaEmAndamento,
      copiaFalhou,
    }) && !bloqueioVirada;

  const atualizarCampo = (campo: keyof FormularioServidorBanco, valor: string) => {
    setForm((prev) => ({ ...prev, [campo]: valor }));
    if (campo === 'host' || campo === 'porta' || campo === 'banco') {
      setForcarSobrescrita(false);
    }
    setErroAcao(null);
  };

  const reinspecionar = async (destinoAlvo: ReturnType<typeof montarDestinoDoFormulario>) => {
    if (!destinoAlvo.ok) return;
    setInspecionando(true);
    try {
      const resp = await inspecionarServidorBanco(destinoAlvo.destino);
      setBancosDestino(resp.bancos_destino);
      setBancosOrigem(resp.bancos_origem);
      setTabelasDestino(resp.tabelas);
      setBancoInspecionado(resp.banco_selecionado);
    } catch (e) {
      setErroAcao(mensagemDoErro(e));
    } finally {
      setInspecionando(false);
    }
  };

  const aoTestar = async () => {
    setErroAcao(null);
    setAvisoOk(null);
    const montado = montarDestinoDoFormulario(form);
    if (!montado.ok) {
      setErroAcao(montado.erro);
      return;
    }
    setTestando(true);
    try {
      const resp = await testarConexaoBanco(montado.destino);
      setTesteResultado(resp);
      setOperacaoId(resp.operacao_id);
      setHashValidado(montado.hash);
      setChaveServidorValidado(chaveServidorDestino(form));
      setBancosDestino(resp.bancos_destino ?? []);
      setBancosOrigem(resp.bancos_origem ?? [dados.servidor.banco]);
      setTabelasDestino(resp.tabelas ?? []);
      setBancoInspecionado(resp.destino.banco);
      setForcarSobrescrita(Boolean(resp.diagnostico.banco_tem_dados));
      setAvisoOk(
        `Conexão validada em ${resp.destino.host}:${resp.destino.porta}/${resp.destino.banco} (${resp.diagnostico.latencia_ms} ms).`,
      );
    } catch (e) {
      setErroAcao(mensagemDoErro(e));
    } finally {
      setTestando(false);
    }
  };

  const aoSelecionarBanco = async (nomeBanco: string) => {
    setErroAcao(null);
    const proximoForm: FormularioServidorBanco = { ...form, banco: nomeBanco };
    setForm(proximoForm);
    setBancoInspecionado(nomeBanco);
    setForcarSobrescrita(bancoTemDadosOuTabelas(bancosDestino, nomeBanco, false));
    const montado = montarDestinoDoFormulario(proximoForm);
    if (montado.ok) {
      await reinspecionar(montado);
    }
  };

  const abrirModal = (acao: AcaoModalBanco) => {
    if (bloqueioVirada) return;
    setErroAcao(null);
    setAvisoOk(null);
    if (acao !== 'reverter') {
      const montado = montarDestinoDoFormulario(form);
      if (!montado.ok) {
        setErroAcao(montado.erro);
        return;
      }
    }
    if (copiaPediuSobrescrita) {
      setForcarSobrescrita(true);
    }
    setModalAcao(acao);
  };

  const aoExecutarModal = async (confirmacao: {
    senha_superadmin: string;
    codigo_totp: string | null;
    confirmar_sobrescrita: boolean;
    banco_origem?: string;
    banco_destino?: string;
  }) => {
    if (!modalAcao) return;
    if (modalAcao === 'reverter') {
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
        setModalAcao(null);
        setErroAcao(null);
        setAvisoOk(null);
        setViradaEmAndamento(resultado.virada);
        return;
      }
      setModalAcao(null);
      setAvisoOk(`Banco revertido para ${resultado.resp.host}:${resultado.resp.porta}/${resultado.resp.banco}.`);
      await qc.invalidateQueries({ queryKey: CHAVE_BANCO_STATUS });
      return;
    }

    const bancoAlvo = confirmacao.banco_destino?.trim() || form.banco.trim();
    const formAlvo: FormularioServidorBanco = { ...form, banco: bancoAlvo };
    const montado = montarDestinoDoFormulario(formAlvo);
    if (!montado.ok) throw new ErroPortal(400, 'VALIDACAO', montado.erro);

    if (bancoAlvo !== form.banco.trim()) {
      setForm(formAlvo);
    }

    if (modalAcao === 'preparar') {
      let opIdPreparo = operacaoId;
      if (!opIdPreparo || hashValidado !== montado.hash) {
        const testeAlvo = await testarConexaoBanco(montado.destino);
        opIdPreparo = testeAlvo.operacao_id;
        setTesteResultado(testeAlvo);
        setOperacaoId(testeAlvo.operacao_id);
        setHashValidado(montado.hash);
        setChaveServidorValidado(chaveServidorDestino(formAlvo));
      }

      try {
        const resp = await prepararNovoBanco({
          operacao_id: opIdPreparo,
          destino: montado.destino,
          modo_preparo: 'superadmin',
          confirmar_sobrescrita: confirmacao.confirmar_sobrescrita,
          senha_superadmin: confirmacao.senha_superadmin,
          ...(confirmacao.codigo_totp ? { codigo_totp: confirmacao.codigo_totp } : {}),
        });
        setHashValidado(montado.hash);
        setBancoInspecionado(montado.destino.banco);
        setForcarSobrescrita(true);
        setTesteResultado((prev) =>
          prev
            ? {
                ...prev,
                destino: { ...prev.destino, banco: montado.destino.banco },
                diagnostico: {
                  ...prev.diagnostico,
                  banco_existe: true,
                  banco_tem_dados: true,
                  tabelas_existentes: Math.max(prev.diagnostico.tabelas_existentes, 1),
                },
              }
            : prev,
        );
        setModalAcao(null);
        setAvisoOk(
          `Banco ${montado.destino.banco} preparado (migração ${resp.resumo.ultima_migracao ?? 'ok'} · RLS ${resp.resumo.rls_violacoes} violações).`,
        );
        void inspecionarServidorBanco(montado.destino)
          .then((insp) => {
            setBancosDestino(insp.bancos_destino);
            setBancosOrigem(insp.bancos_origem);
            setTabelasDestino(insp.tabelas);
            setBancoInspecionado(insp.banco_selecionado);
          })
          .catch(() => undefined);
        return;
      } catch (e) {
        if (e instanceof ErroPortal && erroExigeSobrescritaBanco(e.codigo, e.message)) {
          setForcarSobrescrita(true);
        }
        throw e;
      }
    }

    if (modalAcao === 'copiar') {
      try {
        const usarOpAtual = Boolean(operacaoId && hashValidado === montado.hash);
        const resp = await iniciarCopiaBanco({
          ...(usarOpAtual && operacaoId ? { operacao_id: operacaoId } : {}),
          destino: montado.destino,
          ...(confirmacao.banco_origem ? { banco_origem: confirmacao.banco_origem } : {}),
          confirmar_sobrescrita: confirmacao.confirmar_sobrescrita,
          senha_superadmin: confirmacao.senha_superadmin,
          ...(confirmacao.codigo_totp ? { codigo_totp: confirmacao.codigo_totp } : {}),
        });
        setOperacaoId(resp.operacao_id);
        setOperacaoCopiaId(resp.operacao_id);
        setHashValidado(montado.hash);
        setBancoInspecionado(montado.destino.banco);
        qc.setQueryData(chaveOperacaoBanco(resp.operacao_id), resp.operacao);
        setModalAcao(null);
        setAvisoOk('Cópia iniciada.');
        return;
      } catch (e) {
        if (e instanceof ErroPortal && erroExigeSobrescritaBanco(e.codigo, e.message)) {
          setForcarSobrescrita(true);
        }
        throw e;
      }
    }

    if (modalAcao === 'ativar') {
      if (!operacaoId) throw new ErroPortal(409, CODIGOS_BANCO_DADOS.preValidacaoObrigatoria, 'Execute o teste ou a cópia antes de ativar.');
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
            senha_superadmin: confirmacao.senha_superadmin,
            ...(confirmacao.codigo_totp ? { codigo_totp: confirmacao.codigo_totp } : {}),
          }),
      });
      if (resultado.status === 'aguardando_reinicio') {
        setModalAcao(null);
        // Nunca mantém a senha admin em memória após a virada
        setForm((prev) => ({ ...prev, admin_senha: '' }));
        setErroAcao(null);
        setAvisoOk(null);
        setViradaEmAndamento(resultado.virada);
        return;
      }
      setModalAcao(null);
      // Nunca mantém a senha admin em memória após a virada
      setForm((prev) => ({ ...prev, admin_senha: '' }));
      setAvisoOk(`Banco ativado: ${resultado.resp.host}:${resultado.resp.porta}/${resultado.resp.banco} (TLS ${resultado.resp.tls_modo}).`);
      await qc.invalidateQueries({ queryKey: CHAVE_BANCO_STATUS });
    }
  };

  const opcoesBancosDestino = montarOpcoesBancos(
    bancosDestino.map((b) => b.nome),
    form.banco,
  );
  const opcoesBancosOrigem = montarOpcoesBancos(bancosOrigem, dados.servidor.banco);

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

      <Abas
        idBase="banco-dados"
        rotulo="Seções de Banco de Dados"
        abas={ABAS_BANCO}
        valor={aba}
        onChange={(nova) => {
          setAba(nova);
          setErroAcao(null);
        }}
        testid="banco.abas"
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

      <PainelAba idBase="banco-dados" id="monitoramento" ativo={aba === 'monitoramento'}>
        <SecaoMonitoramento dados={dados} />
      </PainelAba>

      <PainelAba idBase="banco-dados" id="trocar" ativo={aba === 'trocar'}>
        <div className="flex flex-col gap-4">
          <Panel title={T.subtituloFormulario}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12" data-testid="banco.formulario">
              {/* Linha 1: 4 + 2 + 4 + 2 = 12 */}
              <CampoFormulario rotulo="Host / IP privado" className="sm:col-span-4">
                <input
                  data-testid="banco.campo.host"
                  type="text"
                  value={form.host}
                  onChange={(e) => atualizarCampo('host', e.target.value)}
                  placeholder="10.42.0.45"
                  autoComplete="off"
                  className={CLASSE_CAMPO}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="Porta" className="sm:col-span-2">
                <input
                  data-testid="banco.campo.porta"
                  type="number"
                  min={1024}
                  max={65535}
                  value={form.porta}
                  onChange={(e) => atualizarCampo('porta', e.target.value)}
                  className={CLASSE_CAMPO}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="Banco" className="sm:col-span-4">
                <input
                  data-testid="banco.campo.banco"
                  type="text"
                  value={form.banco}
                  onChange={(e) => atualizarCampo('banco', e.target.value)}
                  placeholder="macuxi"
                  autoComplete="off"
                  className={CLASSE_CAMPO}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="Volume (GiB)" className="sm:col-span-2">
                <input
                  data-testid="banco.campo.volume"
                  type="number"
                  min={5}
                  max={65536}
                  value={form.volume_gib}
                  onChange={(e) => atualizarCampo('volume_gib', e.target.value)}
                  className={CLASSE_CAMPO}
                />
              </CampoFormulario>

              {/* Linha 2: 4 + 4 + 4 = 12 */}
              <CampoFormulario rotulo="Usuário admin do PostgreSQL" className="sm:col-span-4">
                <input
                  data-testid="banco.campo.admin-usuario"
                  type="text"
                  value={form.admin_usuario}
                  onChange={(e) => atualizarCampo('admin_usuario', e.target.value)}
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
                  visivel={verSenhaAdmin}
                  onAlternar={() => setVerSenhaAdmin((v) => !v)}
                  value={form.admin_senha}
                  onChange={(e) => atualizarCampo('admin_senha', e.target.value)}
                  testId="banco.campo.admin-senha"
                />
              </div>

              <CampoFormulario rotulo="Certificado CA PEM" opcional className="sm:col-span-4">
                <textarea
                  data-testid="banco.campo.ca-pem"
                  rows={1}
                  value={form.ca_pem}
                  onChange={(e) => atualizarCampo('ca_pem', e.target.value)}
                  placeholder="-----BEGIN CERTIFICATE-----"
                  spellCheck={false}
                  className={cx(CLASSE_CAMPO, 'h-[34px] min-h-[34px] resize-y py-1.5 font-mono text-[12px]')}
                />
              </CampoFormulario>
            </div>
          </Panel>

          {testeResultado && mesmoServidorValidado && (
            <Panel
              title={`Bancos em ${testeResultado.destino.host}:${testeResultado.destino.porta}`}
              aside={<span className="text-[12px] text-ink-2">Clique em um banco para consultar</span>}
            >
              <div
                className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-b border-line pb-2.5 text-[12px] text-ink-2"
                data-testid="banco.diagnostico"
              >
                <span>
                  <strong className="font-semibold text-ink">PostgreSQL:</strong> {testeResultado.diagnostico.versao_pg}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <strong className="font-semibold text-ink">vector:</strong> {testeResultado.diagnostico.vector_versao ?? '—'}
                  {!vectorConforme(testeResultado.diagnostico.vector_versao) && <Badge tone="warning">vector &lt; 0.8</Badge>}
                </span>
                <span>
                  <strong className="font-semibold text-ink">TLS:</strong> {testeResultado.destino.tls_modo}
                </span>
                <span className="tabular-nums">
                  <strong className="font-semibold text-ink">Latência:</strong> {testeResultado.diagnostico.latencia_ms} ms
                </span>
              </div>

              <TableScroll minWidth={680}>
                <table className="w-full border-collapse text-[13px]" data-testid="banco.tabela.bancos">
                  <thead>
                    <tr>
                      <th className={th}>Banco</th>
                      <th className={thNum}>Tamanho</th>
                      <th className={thNum}>Tabelas</th>
                      <th className={th}>Última migração</th>
                      <th className={th}>RLS</th>
                      <th className={th}>Situação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bancosDestino.length === 0 ? (
                      <tr>
                        <td colSpan={6} className={cx(td, 'text-ink-2')}>
                          Nenhum banco encontrado neste servidor.
                        </td>
                      </tr>
                    ) : (
                      bancosDestino.map((b) => {
                        const selecionado = (bancoInspecionado ?? form.banco.trim()) === b.nome;
                        return (
                          <tr
                            key={b.nome}
                            data-testid={`banco.linha.${b.nome}`}
                            onClick={() => void aoSelecionarBanco(b.nome)}
                            className={cx('cursor-pointer transition-colors hover:bg-ground', selecionado && 'bg-accent-soft')}
                          >
                            <td className={td}>
                              <label
                                className="flex cursor-pointer items-center gap-2 font-mono text-[12px] font-medium text-ink"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="radio"
                                  name="banco-destino-selecionado"
                                  data-testid={`banco.radio.${b.nome}`}
                                  checked={selecionado}
                                  onChange={() => void aoSelecionarBanco(b.nome)}
                                  className="h-3.5 w-3.5 accent-accent"
                                />
                                <span>{b.nome}</span>
                              </label>
                            </td>
                            <td className={tdNum}>{formatarBytesBanco(b.tamanho_bytes)}</td>
                            <td className={tdNum}>{formatarInteiroPtBr(b.tabelas_qtd)}</td>
                            <td className={cx(td, 'font-mono text-[12px] text-ink')}>{b.ultima_migracao ?? '—'}</td>
                            <td className={td}>
                              {b.rls_violacoes === null ? (
                                <span className="text-ink-2">—</span>
                              ) : b.rls_violacoes === 0 ? (
                                <span className="text-ink">Ok</span>
                              ) : (
                                <Badge tone="danger">{b.rls_violacoes} violações</Badge>
                              )}
                            </td>
                            <td className={td}>
                              {situacaoBancoExcecao(b.situacao) ? (
                                <Badge tone="danger">{rotuloSituacaoBanco(b.situacao)}</Badge>
                              ) : (
                                <span className="font-medium text-ink">{rotuloSituacaoBanco(b.situacao)}</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </TableScroll>
            </Panel>
          )}

          {testeResultado && mesmoServidorValidado && bancoInspecionado && (
            <Panel
              title={`Tabelas em ${bancoInspecionado}`}
              aside={inspecionando ? <span className="text-[12px] text-ink-2">Consultando…</span> : undefined}
            >
              <TableScroll minWidth={560}>
                <table className="w-full border-collapse text-[13px]" data-testid="banco.tabela.tabelas-destino">
                  <thead>
                    <tr>
                      <th className={th}>Schema</th>
                      <th className={th}>Tabela</th>
                      <th className={thNum}>Tamanho</th>
                      <th className={thNum}>Linhas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tabelasDestino.length === 0 ? (
                      <tr>
                        <td colSpan={4} className={cx(td, 'text-ink-2')}>
                          Nenhuma tabela encontrada em {bancoInspecionado}.
                        </td>
                      </tr>
                    ) : (
                      tabelasDestino.map((item) => (
                        <tr key={`${item.schema}.${item.tabela}`}>
                          <td className={cx(td, 'font-mono text-[12px] text-ink')}>{item.schema}</td>
                          <td className={cx(td, 'font-mono text-[12px] text-ink')}>{item.tabela}</td>
                          <td className={tdNum}>{formatarBytesBanco(item.tamanho_bytes)}</td>
                          <td className={tdNum}>{formatarInteiroPtBr(item.linhas_estimadas)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </TableScroll>
            </Panel>
          )}

          {progressoCopia && <PainelCopiaBanco progresso={progressoCopia} />}
        </div>
      </PainelAba>

      {aba === 'monitoramento' ? (
        <RodapeFixo>
          <BotaoAtualizar
            testId="banco.btn.atualizar"
            atualizando={Boolean(consulta.isFetching)}
            aoAtualizar={() => consulta.refetch()}
          />
        </RodapeFixo>
      ) : (
        <RodapeFixo>
          <Button
            variant="secondary"
            data-testid="banco.btn.testar"
            disabled={testando || copiaEmAndamento}
            onClick={() => void aoTestar()}
            className="max-sm:w-full"
          >
            {testando ? 'Testando…' : T.btnTestar}
          </Button>
          <Button
            variant="secondary"
            data-testid="banco.btn.preparar"
            disabled={!podePreparar}
            onClick={() => abrirModal('preparar')}
            className="max-sm:w-full"
          >
            {T.btnPreparar}
          </Button>
          <Button
            variant="secondary"
            data-testid="banco.btn.copiar"
            disabled={copiaEmAndamento || bloqueioVirada}
            onClick={() => abrirModal('copiar')}
            className="max-sm:w-full"
          >
            {copiaEmAndamento ? 'Copiando…' : T.btnCopiar}
          </Button>
          <Button
            variant="primary"
            data-testid="banco.btn.ativar"
            disabled={!podeAtivar}
            onClick={() => abrirModal('ativar')}
            className="max-sm:w-full"
          >
            {T.btnAtivar}
          </Button>
          <BotaoAtualizar
            testId="banco.btn.atualizar"
            atualizando={Boolean(consulta.isFetching || qOperacao.isFetching || inspecionando)}
            aoAtualizar={async () => {
              const tarefas: Promise<unknown>[] = [
                consulta.refetch(),
                ...(operacaoCopiaId ? [qOperacao.refetch()] : []),
              ];
              if (mesmoServidorValidado) {
                const montado = montarDestinoDoFormulario(form);
                if (montado.ok) tarefas.push(reinspecionar(montado));
              }
              await Promise.all(tarefas);
            }}
          />
          <button
            type="button"
            data-testid="banco.btn.reverter"
            disabled={!dados.pode_reverter || copiaEmAndamento || bloqueioVirada}
            onClick={() => abrirModal('reverter')}
            className={CLASSE_BOTAO_REVERTER}
          >
            {T.btnReverter}
          </button>
        </RodapeFixo>
      )}

      {modalAcao && (
        <ModalConfirmacaoBanco
          acao={modalAcao}
          dados={dados}
          destinoResumo={{
            host: form.host.trim() || '—',
            porta: form.porta.trim() || '5432',
            banco: form.banco.trim() || 'macuxi',
          }}
          bancosDestino={bancosDestino}
          opcoesDestino={opcoesBancosDestino}
          opcoesOrigem={opcoesBancosOrigem}
          destinoPadraoTemDados={Boolean(testeResultado?.diagnostico.banco_tem_dados)}
          forcarSobrescrita={sobrescritaForcada}
          exigirTotp={dados.totp_ativo_conta || exigirTotpExtra}
          onPedirTotp={() => setExigirTotpExtra(true)}
          onClose={() => setModalAcao(null)}
          onConfirmar={aoExecutarModal}
        />
      )}
    </div>
  );
}

/** Aba Monitoramento: 4 KPIs largura total (`MENOS É MAIS`) + 2 Tabelas Modelo 1 (Maiores tabelas e Papéis/RLS). */
function SecaoMonitoramento({ dados }: { dados: StatusBancoResposta }) {
  const vecOk = vectorConforme(dados.vector_versao);
  const backupAnomalia = dados.ultimo_backup_timer.situacao === 'erro' || dados.ultimo_backup_timer.situacao === 'atrasado' || !dados.ultimo_backup_timer.timer_ativo;
  const usoTexto = dados.recursos.volume_gib
    ? `${formatarBytesBanco(dados.recursos.uso_bytes)} / ${dados.recursos.volume_gib} GiB${dados.recursos.uso_pct !== null ? ` (${Math.round(dados.recursos.uso_pct)}%)` : ''}`
    : formatarBytesBanco(dados.recursos.uso_bytes);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="banco.kpis">
        {/* KPI 1: Conexão — texto limpo sem badge verde; selo só na exceção */}
        <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface px-4 py-3.5" data-testid="banco.kpi.conexao">
          <span className="text-[11px] font-bold tracking-[0.06em] text-ink-2 uppercase">Conexão</span>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[18px] leading-snug font-bold text-ink tabular-nums">
              {dados.conectado ? `Conectado · ${dados.latencia_ms ?? 0} ms` : 'Sem conexão'}
            </span>
            {!dados.conectado && <Badge tone="danger">Indisponível</Badge>}
          </div>
          <span className="text-[12px] text-ink-2">
            Origem: {dados.origem === 'superadmin' ? 'Superadmin (VM)' : 'Secrets do GitHub'}
          </span>
        </div>

        {/* KPI 2: Servidor atual (inclui pgvector no FDV) */}
        <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface px-4 py-3.5" data-testid="banco.kpi.servidor">
          <span className="text-[11px] font-bold tracking-[0.06em] text-ink-2 uppercase">Servidor atual</span>
          <span className="truncate text-[16px] leading-snug font-bold text-ink tabular-nums">
            {dados.servidor.host}:{dados.servidor.porta}
          </span>
          <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-ink-2">
            <span>
              {dados.servidor.banco} · PG {dados.servidor.versao_pg?.split(' ')[0] ?? '—'} · vector {dados.vector_versao ?? '—'} ·{' '}
              {dados.servidor.tls_ativo ? 'TLS ativo' : 'Sem TLS'}
            </span>
            {!vecOk && <Badge tone="warning">vector &lt; 0.8</Badge>}
            {!dados.servidor.tls_ativo && <Badge tone="danger">Sem TLS</Badge>}
          </div>
        </div>

        {/* KPI 3: Espaço e Conexões */}
        <div className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface px-4 py-3.5" data-testid="banco.kpi.recursos">
          <span className="text-[11px] font-bold tracking-[0.06em] text-ink-2 uppercase">Espaço e conexões</span>
          <span className="text-[18px] leading-snug font-bold text-ink tabular-nums">{usoTexto}</span>
          <Bar pct={dados.recursos.uso_pct ?? 0} colorClass="bg-accent" min={60} />
          <span className="text-[12px] text-ink-2 tabular-nums">
            {formatarInteiroPtBr(dados.recursos.conexoes_totais)} / {formatarInteiroPtBr(dados.recursos.conexoes_max)} conexões
          </span>
        </div>

        {/* KPI 4: Migrações e Backup (`macuxi-backup.timer` no FDV) */}
        <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface px-4 py-3.5" data-testid="banco.kpi.backup">
          <span className="text-[11px] font-bold tracking-[0.06em] text-ink-2 uppercase">Migrações e backup</span>
          <span className="truncate text-[15px] leading-snug font-bold text-ink">
            {dados.migracoes.ultima_migracao ?? '—'}
          </span>
          <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-ink-2">
            <span>
              macuxi-backup.timer · {formatarDataCurtaManausBanco(dados.ultimo_backup_timer.ultimo_em_utc)}
            </span>
            {backupAnomalia && (
              <Badge tone={dados.ultimo_backup_timer.situacao === 'erro' ? 'danger' : 'warning'}>
                {dados.ultimo_backup_timer.situacao === 'erro' ? 'Erro no backup' : 'Timer inativo'}
              </Badge>
            )}
          </div>
        </div>
      </div>

      {/* Tabela Modelo 1: Maiores tabelas / schemas */}
      <Panel title={T.tituloMaioresTabelas}>
        <TableScroll minWidth={560}>
          <table className="w-full border-collapse text-[13px]" data-testid="banco.tabela.maiores">
            <thead>
              <tr>
                <th className={th}>Schema</th>
                <th className={th}>Tabela</th>
                <th className={thNum}>Tamanho</th>
                <th className={thNum}>Linhas estimadas</th>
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
                    <td className={cx(td, 'font-mono text-[12px] text-ink')}>{item.schema}</td>
                    <td className={cx(td, 'font-mono text-[12px] text-ink')}>{item.tabela}</td>
                    <td className={tdNum}>{formatarBytesBanco(item.tamanho_bytes)}</td>
                    <td className={tdNum}>{formatarInteiroPtBr(item.linhas_estimadas)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </TableScroll>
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

function formatarCronometroMmSs(iniciadaEmUtc: string, agoraMs: number): string {
  const inicio = Date.parse(iniciadaEmUtc);
  const totalSeg = Number.isNaN(inicio) ? 0 : Math.max(0, Math.floor((agoraMs - inicio) / 1000));
  const min = Math.floor(totalSeg / 60);
  const seg = totalSeg % 60;
  return `${String(min).padStart(2, '0')}:${String(seg).padStart(2, '0')}`;
}

/** Painel de progresso em 4 etapas + mini-tabela Conferência pós-cópia (Origem × Destino). */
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
  const erroWorkerDistinto =
    Boolean(progresso.erro_worker) && progresso.erro_worker !== progresso.erro_mensagem;
  const alertaWorkerSemMensagem =
    progresso.status === 'falhou' && !progresso.worker_retomado && !progresso.erro_worker;

  return (
    <Panel
      title={T.tituloCopia}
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
                  <td className={cx(tdNum, 'font-mono text-[12px]')}>{conf.ultima_migracao_origem ?? '—'}</td>
                  <td className={cx(tdNum, 'font-mono text-[12px]')}>{conf.ultima_migracao_destino ?? '—'}</td>
                  <td className={td}>
                    {conf.migracoes_iguais ? <span className="font-medium text-ink">Conferido</span> : <Badge tone="danger">Divergente</Badge>}
                  </td>
                </tr>
                <tr>
                  <td className={td}>Papéis, vector e RLS</td>
                  <td className={tdNum}>4 papéis · RLS ok</td>
                  <td className={tdNum}>
                    vector {conf.vector_versao ?? '—'} · {conf.rls_violacoes === 0 ? 'RLS ok' : `${conf.rls_violacoes} violações`}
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

/** Modal de confirmação forte (Senha de login do Master + 2FA quando ativo + seletores e sobrescrita automática). */
export function ModalConfirmacaoBanco({
  acao,
  dados,
  destinoResumo,
  bancosDestino = [],
  opcoesDestino,
  opcoesOrigem,
  destinoPadraoTemDados = false,
  forcarSobrescrita = false,
  exigirSobrescrita,
  exigirTotp,
  onPedirTotp,
  onClose,
  onConfirmar,
}: {
  acao: AcaoModalBanco;
  dados: StatusBancoResposta;
  destinoResumo: { host: string; porta: string; banco: string };
  bancosDestino?: ResumoBancoServidor[];
  opcoesDestino?: string[];
  opcoesOrigem?: string[];
  destinoPadraoTemDados?: boolean;
  forcarSobrescrita?: boolean;
  /** Compatibilidade para testes diretos do modal. */
  exigirSobrescrita?: boolean;
  exigirTotp: boolean;
  onPedirTotp: () => void;
  onClose: () => void;
  onConfirmar: (c: {
    senha_superadmin: string;
    codigo_totp: string | null;
    confirmar_sobrescrita: boolean;
    banco_origem?: string;
    banco_destino?: string;
  }) => Promise<void>;
}) {
  const listaDestino = montarOpcoesBancos(
    opcoesDestino ?? bancosDestino.map((b) => b.nome),
    destinoResumo.banco,
  );
  const listaOrigem = montarOpcoesBancos(opcoesOrigem ?? [], dados.servidor.banco);

  const [bancoOrigem, setBancoOrigem] = useState(dados.servidor.banco);
  const [bancoDestino, setBancoDestino] = useState(destinoResumo.banco);
  const [senha, setSenha] = useState('');
  const [verSenha, setVerSenha] = useState(false);
  const [totp, setTotp] = useState('');
  const [sobrescrever, setSobrescrever] = useState(false);
  const [sobrescritaLocal, setSobrescritaLocal] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const exigirSobrescritaAtual =
    (acao === 'copiar' || acao === 'preparar') &&
    (Boolean(exigirSobrescrita) ||
      forcarSobrescrita ||
      sobrescritaLocal ||
      bancoTemDadosOuTabelas(
        bancosDestino,
        bancoDestino,
        bancoDestino === destinoResumo.banco && destinoPadraoTemDados,
      ));

  const titulos: Record<AcaoModalBanco, { titulo: string; botao: string; resumo?: string }> = {
    preparar: {
      titulo: 'Confirmar preparo',
      botao: 'Confirmar e preparar',
    },
    copiar: {
      titulo: 'Confirmar cópia',
      botao: 'Confirmar e copiar',
    },
    ativar: {
      titulo: 'Confirmar ativação',
      botao: 'Confirmar e ativar',
      resumo: `${dados.servidor.host}:${dados.servidor.porta}/${dados.servidor.banco} → ${destinoResumo.host}:${destinoResumo.porta}/${destinoResumo.banco}`,
    },
    reverter: {
      titulo: 'Confirmar reversão',
      botao: 'Confirmar reversão',
      resumo: dados.banco_anterior
        ? `${dados.banco_anterior.host}:${dados.banco_anterior.porta}/${dados.banco_anterior.banco}`
        : 'Instância anterior',
    },
  };

  const info = titulos[acao];

  const confirmar = async () => {
    setErro(null);
    if (!senha.trim()) {
      setErro('Informe a senha de login do Master.');
      return;
    }
    if (exigirTotp && !/^\d{6}$/.test(totp.trim())) {
      setErro('Informe o código 2FA de 6 dígitos.');
      return;
    }
    if (exigirSobrescritaAtual && !sobrescrever) {
      setErro('Marque a confirmação de sobrescrita do banco de destino.');
      return;
    }
    setEnviando(true);
    try {
      await onConfirmar({
        senha_superadmin: senha,
        codigo_totp: totp.trim() || null,
        confirmar_sobrescrita: sobrescrever,
        ...(acao === 'copiar' ? { banco_origem: bancoOrigem, banco_destino: bancoDestino } : {}),
        ...(acao === 'preparar' ? { banco_destino: bancoDestino } : {}),
      });
    } catch (e) {
      if (e instanceof ErroPortal && (e.codigo === CODIGOS_BANCO_DADOS.totpObrigatorio || e.codigo === CODIGOS_BANCO_DADOS.totpInvalido)) {
        onPedirTotp();
      }
      if (e instanceof ErroPortal && erroExigeSobrescritaBanco(e.codigo, e.message)) {
        setSobrescritaLocal(true);
      }
      setErro(mensagemDoErro(e));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog
      open
      title={info.titulo}
      subtitle={info.resumo}
      onClose={onClose}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button
            variant={acao === 'reverter' ? 'danger' : 'primary'}
            data-testid="banco.modal.confirmar"
            disabled={enviando || (exigirSobrescritaAtual && !sobrescrever)}
            onClick={() => void confirmar()}
            className="max-sm:w-full"
          >
            {enviando ? 'Processando…' : info.botao}
          </Button>
          <Button variant="secondary" data-testid="banco.modal.cancelar" disabled={enviando} onClick={onClose} className="max-sm:w-full">
            Cancelar
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {erro && <Notice tone="danger">{erro}</Notice>}

        {acao === 'preparar' && (
          <CampoFormulario rotulo={`Banco a preparar · ${destinoResumo.host}`}>
            <select
              data-testid="banco.modal.banco-preparar"
              value={bancoDestino}
              onChange={(e) => {
                setBancoDestino(e.target.value);
                setSobrescrever(false);
              }}
              className={CLASSE_CAMPO}
            >
              {listaDestino.map((nome) => (
                <option key={nome} value={nome}>
                  {nome}
                </option>
              ))}
            </select>
          </CampoFormulario>
        )}

        {acao === 'copiar' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <CampoFormulario rotulo={`Origem · ${dados.servidor.host}`}>
              <select
                data-testid="banco.modal.banco-origem"
                value={bancoOrigem}
                onChange={(e) => setBancoOrigem(e.target.value)}
                className={CLASSE_CAMPO}
              >
                {listaOrigem.map((nome) => (
                  <option key={nome} value={nome}>
                    {nome === dados.servidor.banco ? `${nome} (atual)` : nome}
                  </option>
                ))}
              </select>
            </CampoFormulario>

            <CampoFormulario rotulo={`Destino · ${destinoResumo.host}`}>
              <select
                data-testid="banco.modal.banco-destino"
                value={bancoDestino}
                onChange={(e) => {
                  setBancoDestino(e.target.value);
                  setSobrescrever(false);
                }}
                className={CLASSE_CAMPO}
              >
                {listaDestino.map((nome) => (
                  <option key={nome} value={nome}>
                    {nome}
                  </option>
                ))}
              </select>
            </CampoFormulario>
          </div>
        )}

        {exigirSobrescritaAtual && (
          <div className="flex flex-col gap-2 rounded-lg border border-warning bg-warning-soft p-3" data-testid="banco.modal.sobrescrita">
            <span className="text-[13px] font-semibold text-warning">
              {acao === 'preparar'
                ? 'O banco selecionado já possui dados e será sobrescrito.'
                : 'O destino já possui dados e será sobrescrito.'}
            </span>
            <label className="flex cursor-pointer items-start gap-2 text-[13px] text-ink">
              <input
                type="checkbox"
                data-testid="banco.modal.checkbox-sobrescrita"
                checked={sobrescrever}
                onChange={(e) => setSobrescrever(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-accent"
              />
              <span>{acao === 'preparar' ? 'Confirmo sobrescrever o banco.' : 'Confirmo sobrescrever o destino.'}</span>
            </label>
          </div>
        )}

        <div className="flex flex-col gap-1">
          <CampoSenha
            id="banco-confirmacao-senha"
            rotulo="Senha de login do Master (Macuxi FDV)"
            compacto
            descrito="banco-confirmacao-senha-ajuda"
            visivel={verSenha}
            onAlternar={() => setVerSenha((v) => !v)}
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            testId="banco.modal.senha"
          />
          <span id="banco-confirmacao-senha-ajuda" className="text-[11px] text-ink-2">
            Não é a senha do PostgreSQL.
          </span>
        </div>

        {exigirTotp && (
          <CampoFormulario rotulo="Código 2FA (6 dígitos)">
            <input
              data-testid="banco.modal.totp"
              type="text"
              inputMode="numeric"
              maxLength={6}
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
