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
 * - Zero cor literal (apenas tokens semânticos); preservação do botão `Baixar app oficial` via `MolduraPlataforma`.
 */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CODIGOS_BANCO_DADOS,
  type ProgressoOperacaoBanco,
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
  ativarNovoBanco,
  descricaoPrivilegiosPapel,
  descricaoRlsPapel,
  formatarBytesBanco,
  formatarDataCurtaManausBanco,
  formatarDataManausBanco,
  formatarDuracaoOperacao,
  formatarInteiroPtBr,
  FORMULARIO_SERVIDOR_INICIAL,
  hashCamposDestino,
  iniciarCopiaBanco,
  INTERVALO_OPERACAO_BANCO_MS,
  lerProgressoOperacaoBanco,
  lerStatusBanco,
  montarDestinoDoFormulario,
  podeAtivarServidor,
  prepararNovoBanco,
  reverterParaBancoAnterior,
  testarConexaoBanco,
  TEXTOS_BANCO_DADOS as T,
  vectorConforme,
  type FormularioServidorBanco,
} from '@/lib/portal-banco-dados';

import { SemAcessoTimeMacuxi, useTimeMacuxi } from './base';
import { BotaoAtualizar } from './botao-atualizar';
import { MolduraPlataforma } from './moldura-plataforma';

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

  return (
    <MolduraPlataforma>
      {pode === null ? (
        <LoadingBlock label={T.carregando} />
      ) : pode ? (
        <ConteudoBancoDados consulta={q} />
      ) : (
        <SemAcessoTimeMacuxi testId="banco.sem-acesso" />
      )}
    </MolduraPlataforma>
  );
}

export function ConteudoBancoDados({
  consulta,
  abaInicial = 'monitoramento',
  progressoInicial = null,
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
}) {
  const qc = useQueryClient();
  const [aba, setAba] = useState<AbaBanco>(abaInicial);
  const [form, setForm] = useState<FormularioServidorBanco>(FORMULARIO_SERVIDOR_INICIAL);
  const [verSenhaAdmin, setVerSenhaAdmin] = useState(false);

  const [testeResultado, setTesteResultado] = useState<TestarBancoResposta | null>(null);
  const [hashValidado, setHashValidado] = useState<string | null>(null);
  const [operacaoId, setOperacaoId] = useState<string | null>(progressoInicial?.operacao_id ?? null);
  const [operacaoCopiaId, setOperacaoCopiaId] = useState<string | null>(progressoInicial?.operacao_id ?? null);

  const [testando, setTestando] = useState(false);
  const [avisoOk, setAvisoOk] = useState<string | null>(null);
  const [erroAcao, setErroAcao] = useState<string | null>(null);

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

  if (consulta.isPending) return <LoadingBlock label={T.carregando} />;
  if (consulta.isError) {
    if (consulta.error instanceof ErroPortal && consulta.error.status === 403) {
      return (
        <Panel>
          <div data-testid="banco.so-master" className="py-4 text-[15px] font-semibold text-ink">
            {T.semAcesso}
          </div>
        </Panel>
      );
    }
    return <ErrorBlock message={mensagemDoErro(consulta.error)} onRetry={() => void consulta.refetch()} />;
  }

  const dados = consulta.data;
  if (!dados) return null;

  const progressoCopia = qOperacao.data ?? progressoInicial;
  const copiaEmAndamento = progressoCopia?.status === 'em_andamento';
  const copiaFalhou = progressoCopia?.status === 'falhou';
  const hashAtual = hashCamposDestino(form);
  const mesmoDestinoValidado = Boolean(operacaoId && hashValidado && hashAtual === hashValidado);
  const podePreparar = mesmoDestinoValidado && !copiaEmAndamento;
  const podeAtivar = podeAtivarServidor({
    hashAtual,
    hashValidado,
    operacaoId,
    copiaEmAndamento,
    copiaFalhou,
  });

  const atualizarCampo = (campo: keyof FormularioServidorBanco, valor: string) => {
    setForm((prev) => ({ ...prev, [campo]: valor }));
    setErroAcao(null);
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
      setAvisoOk(
        `Conexão validada em ${resp.destino.host}:${resp.destino.porta}/${resp.destino.banco} (${resp.diagnostico.latencia_ms} ms · PG ${resp.diagnostico.versao_pg}${resp.diagnostico.vector_versao ? ` · vector ${resp.diagnostico.vector_versao}` : ''}).`,
      );
    } catch (e) {
      setErroAcao(mensagemDoErro(e));
    } finally {
      setTestando(false);
    }
  };

  const abrirModal = (acao: AcaoModalBanco) => {
    setErroAcao(null);
    setAvisoOk(null);
    if (acao !== 'reverter') {
      const montado = montarDestinoDoFormulario(form);
      if (!montado.ok) {
        setErroAcao(montado.erro);
        return;
      }
    }
    setModalAcao(acao);
  };

  const aoExecutarModal = async (confirmacao: {
    senha_superadmin: string;
    codigo_totp: string | null;
    confirmar_sobrescrita: boolean;
  }) => {
    if (!modalAcao) return;
    if (modalAcao === 'reverter') {
      const resp = await reverterParaBancoAnterior({
        senha_superadmin: confirmacao.senha_superadmin,
        ...(confirmacao.codigo_totp ? { codigo_totp: confirmacao.codigo_totp } : {}),
      });
      setModalAcao(null);
      setAvisoOk(`Banco revertido para ${resp.host}:${resp.porta}/${resp.banco}.`);
      await qc.invalidateQueries({ queryKey: CHAVE_BANCO_STATUS });
      return;
    }

    const montado = montarDestinoDoFormulario(form);
    if (!montado.ok) throw new ErroPortal(400, 'VALIDACAO', montado.erro);

    if (modalAcao === 'preparar') {
      if (!operacaoId) throw new ErroPortal(409, CODIGOS_BANCO_DADOS.preValidacaoObrigatoria, 'Execute o teste de conexão antes de preparar.');
      const resp = await prepararNovoBanco({
        operacao_id: operacaoId,
        destino: montado.destino,
        modo_preparo: 'superadmin',
        confirmar_sobrescrita: confirmacao.confirmar_sobrescrita,
        senha_superadmin: confirmacao.senha_superadmin,
        ...(confirmacao.codigo_totp ? { codigo_totp: confirmacao.codigo_totp } : {}),
      });
      setHashValidado(montado.hash);
      setModalAcao(null);
      setAvisoOk(`Novo banco preparado (migração ${resp.resumo.ultima_migracao ?? 'ok'} · RLS ${resp.resumo.rls_violacoes} violações).`);
      return;
    }

    if (modalAcao === 'copiar') {
      const resp = await iniciarCopiaBanco({
        ...(mesmoDestinoValidado && operacaoId ? { operacao_id: operacaoId } : {}),
        destino: montado.destino,
        confirmar_sobrescrita: confirmacao.confirmar_sobrescrita,
        senha_superadmin: confirmacao.senha_superadmin,
        ...(confirmacao.codigo_totp ? { codigo_totp: confirmacao.codigo_totp } : {}),
      });
      setOperacaoId(resp.operacao_id);
      setOperacaoCopiaId(resp.operacao_id);
      setHashValidado(montado.hash);
      qc.setQueryData(chaveOperacaoBanco(resp.operacao_id), resp.operacao);
      setModalAcao(null);
      setAvisoOk('Cópia iniciada. Acompanhe o progresso das 4 etapas abaixo.');
      return;
    }

    if (modalAcao === 'ativar') {
      if (!operacaoId) throw new ErroPortal(409, CODIGOS_BANCO_DADOS.preValidacaoObrigatoria, 'Execute o teste ou a cópia antes de ativar.');
      const resp = await ativarNovoBanco({
        operacao_id: operacaoId,
        destino: montado.destino,
        senha_superadmin: confirmacao.senha_superadmin,
        ...(confirmacao.codigo_totp ? { codigo_totp: confirmacao.codigo_totp } : {}),
      });
      setModalAcao(null);
      // Nunca mantém a senha admin em memória após a virada
      setForm((prev) => ({ ...prev, admin_senha: '' }));
      setAvisoOk(`Novo banco ativado: ${resp.host}:${resp.porta}/${resp.banco} (TLS ${resp.tls_modo}).`);
      await qc.invalidateQueries({ queryKey: CHAVE_BANCO_STATUS });
    }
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

      <PainelAba idBase="banco-dados" id="monitoramento" ativo={aba === 'monitoramento'}>
        <SecaoMonitoramento dados={dados} />
      </PainelAba>

      <PainelAba idBase="banco-dados" id="trocar" ativo={aba === 'trocar'}>
        <div className="flex flex-col gap-4">
          <Notice tone="warning">{T.avisoPrevalencia}</Notice>

          {avisoOk && <Notice tone="destaque">{avisoOk}</Notice>}
          {erroAcao && <Notice tone="danger">{erroAcao}</Notice>}

          <Panel title={T.subtituloFormulario}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12" data-testid="banco.formulario">
              <CampoFormulario rotulo="Host / IP privado" className="sm:col-span-5">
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

              <CampoFormulario rotulo="Nome do banco" className="sm:col-span-3">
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

              <CampoFormulario rotulo="Usuário admin" className="sm:col-span-6">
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

              <div className="sm:col-span-6">
                <CampoSenha
                  id="banco-admin-senha"
                  rotulo="Senha admin"
                  visivel={verSenhaAdmin}
                  onAlternar={() => setVerSenhaAdmin((v) => !v)}
                  value={form.admin_senha}
                  onChange={(e) => atualizarCampo('admin_senha', e.target.value)}
                  testId="banco.campo.admin-senha"
                />
              </div>

              <CampoFormulario rotulo="Certificado CA PEM" opcional className="sm:col-span-12">
                <textarea
                  data-testid="banco.campo.ca-pem"
                  rows={3}
                  value={form.ca_pem}
                  onChange={(e) => atualizarCampo('ca_pem', e.target.value)}
                  placeholder="-----BEGIN CERTIFICATE-----"
                  spellCheck={false}
                  className={cx(CLASSE_CAMPO, 'h-auto min-h-[82px] py-2 font-mono text-[12px]')}
                />
              </CampoFormulario>
            </div>
          </Panel>

          {testeResultado && mesmoDestinoValidado && (
            <Panel
              title="Diagnóstico do destino"
              aside={
                <span className="text-[12px] text-ink-2">
                  Válido até {formatarDataManausBanco(testeResultado.expira_em_utc)} (Manaus)
                </span>
              }
            >
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] text-ink" data-testid="banco.diagnostico">
                <span>
                  <strong>PostgreSQL:</strong> {testeResultado.diagnostico.versao_pg}
                </span>
                <span>
                  <strong>Extensão vector:</strong> {testeResultado.diagnostico.vector_versao ?? '—'}
                </span>
                <span>
                  <strong>TLS:</strong> {testeResultado.destino.tls_modo}
                </span>
                <span>
                  <strong>Latência:</strong> {testeResultado.diagnostico.latencia_ms} ms
                </span>
                {testeResultado.diagnostico.banco_tem_dados && (
                  <Badge tone="warning">Destino já possui {testeResultado.diagnostico.tabelas_existentes} tabelas</Badge>
                )}
              </div>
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
            disabled={copiaEmAndamento}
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
            atualizando={Boolean(consulta.isFetching || qOperacao.isFetching)}
            aoAtualizar={async () => {
              await Promise.all([
                consulta.refetch(),
                ...(operacaoCopiaId ? [qOperacao.refetch()] : []),
              ]);
            }}
          />
          <button
            type="button"
            data-testid="banco.btn.reverter"
            disabled={!dados.pode_reverter || copiaEmAndamento}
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
          exigirSobrescrita={
            (modalAcao === 'copiar' || modalAcao === 'preparar') &&
            Boolean(testeResultado?.diagnostico.banco_tem_dados)
          }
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

/** Painel de progresso em 4 etapas + mini-tabela Conferência pós-cópia (Origem × Destino). */
export function PainelCopiaBanco({ progresso }: { progresso: ProgressoOperacaoBanco }) {
  const duracao = formatarDuracaoOperacao(progresso.iniciada_em_utc, progresso.concluida_em_utc);
  const resumoStatus =
    progresso.status === 'concluida'
      ? `Concluída${duracao ? ` em ${duracao}` : ''} · pronto para ativar`
      : progresso.status === 'falhou'
        ? 'Falhou · banco atual preservado'
        : `Em andamento (${progresso.progresso_pct}%)`;

  const conf = progresso.conferencia_pos_copia;

  return (
    <Panel
      title={T.tituloCopia}
      aside={
        <div className="flex items-center gap-2 text-[12px] text-ink-2">
          <span data-testid="banco.copia.resumo">{resumoStatus}</span>
          {progresso.status === 'falhou' && <Badge tone="danger">Erro</Badge>}
        </div>
      }
    >
      {progresso.erro_mensagem && <Notice tone="danger">{progresso.erro_mensagem}</Notice>}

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
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[13px] font-semibold text-ink">{etapa.titulo}</span>
              <span className="text-[12px] text-ink-2">{etapa.detalhe ?? (etapa.status === 'pendente' ? 'Aguardando' : etapa.status)}</span>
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

/** Modal de confirmação forte (Senha do Master + 2FA quando ativo + checkbox de sobrescrita quando destino tem dados). */
export function ModalConfirmacaoBanco({
  acao,
  dados,
  destinoResumo,
  exigirSobrescrita,
  exigirTotp,
  onPedirTotp,
  onClose,
  onConfirmar,
}: {
  acao: AcaoModalBanco;
  dados: StatusBancoResposta;
  destinoResumo: { host: string; porta: string; banco: string };
  exigirSobrescrita: boolean;
  exigirTotp: boolean;
  onPedirTotp: () => void;
  onClose: () => void;
  onConfirmar: (c: { senha_superadmin: string; codigo_totp: string | null; confirmar_sobrescrita: boolean }) => Promise<void>;
}) {
  const [senha, setSenha] = useState('');
  const [verSenha, setVerSenha] = useState(false);
  const [totp, setTotp] = useState('');
  const [sobrescrever, setSobrescrever] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const titulos: Record<AcaoModalBanco, { titulo: string; botao: string; resumo: string }> = {
    preparar: {
      titulo: 'Confirmar preparo do novo banco',
      botao: 'Confirmar e preparar',
      resumo: `Preparar ${destinoResumo.host}:${destinoResumo.porta}/${destinoResumo.banco} com migrações, vector e papéis.`,
    },
    copiar: {
      titulo: 'Confirmar cópia do banco atual',
      botao: 'Confirmar e copiar',
      resumo: `Origem ${dados.servidor.host}:${dados.servidor.porta}/${dados.servidor.banco} → Destino ${destinoResumo.host}:${destinoResumo.porta}/${destinoResumo.banco}.`,
    },
    ativar: {
      titulo: 'Confirmar ativação do novo banco',
      botao: 'Confirmar e ativar',
      resumo: `Virada de ${dados.servidor.host}:${dados.servidor.porta}/${dados.servidor.banco} → ${destinoResumo.host}:${destinoResumo.porta}/${destinoResumo.banco}. Rollback automático garantido em até 30 s se a saúde falhar.`,
    },
    reverter: {
      titulo: 'Confirmar reversão para banco anterior',
      botao: 'Confirmar reversão',
      resumo: dados.banco_anterior
        ? `Retornar para ${dados.banco_anterior.host}:${dados.banco_anterior.porta}/${dados.banco_anterior.banco}.`
        : 'Retornar para a instância anterior salva na VM.',
    },
  };

  const info = titulos[acao];

  const confirmar = async () => {
    setErro(null);
    if (!senha.trim()) {
      setErro('Informe a senha atual da conta Master.');
      return;
    }
    if (exigirTotp && !/^\d{6}$/.test(totp.trim())) {
      setErro('Informe o código 2FA de 6 dígitos.');
      return;
    }
    if (exigirSobrescrita && !sobrescrever) {
      setErro('Marque a confirmação explícita de sobrescrita dos dados do banco destino.');
      return;
    }
    setEnviando(true);
    try {
      await onConfirmar({
        senha_superadmin: senha,
        codigo_totp: totp.trim() || null,
        confirmar_sobrescrita: sobrescrever,
      });
    } catch (e) {
      if (e instanceof ErroPortal && (e.codigo === CODIGOS_BANCO_DADOS.totpObrigatorio || e.codigo === CODIGOS_BANCO_DADOS.totpInvalido)) {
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
      title={info.titulo}
      subtitle={info.resumo}
      onClose={onClose}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button
            variant={acao === 'reverter' ? 'danger' : 'primary'}
            data-testid="banco.modal.confirmar"
            disabled={enviando || (exigirSobrescrita && !sobrescrever)}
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

        {exigirSobrescrita && (
          <div className="flex flex-col gap-2 rounded-lg border border-warning bg-warning-soft p-3" data-testid="banco.modal.sobrescrita">
            <span className="text-[13px] font-semibold text-warning">
              O banco destino já contém tabelas/dados e será sobrescrito por esta operação.
            </span>
            <label className="flex cursor-pointer items-start gap-2 text-[13px] text-ink">
              <input
                type="checkbox"
                data-testid="banco.modal.checkbox-sobrescrita"
                checked={sobrescrever}
                onChange={(e) => setSobrescrever(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-accent"
              />
              <span>Confirmo que desejo sobrescrever os dados existentes no banco destino.</span>
            </label>
          </div>
        )}

        <CampoSenha
          id="banco-confirmacao-senha"
          rotulo="Senha atual do Master"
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
