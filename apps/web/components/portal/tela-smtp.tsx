'use client';

/**
 * Painel reutilizável `E-mail (SMTP)` (`/config/smtp` na Plataforma e etapa SMTP da `Primeira configuração`).
 *
 * Regras atendidas:
 * - MENOS É MAIS: 4 cartões KPI horizontais (100% da largura) + formulário em grade de 12 colunas + diagnóstico claro;
 * - Botões sempre embaixo e juntos (Regra F12): barra única no rodapé com
 *   `Salvar e ativar SMTP` (primário) · `Testar conexão e autenticação` · `Enviar e-mail de teste` · `Deixar pendente` (perigo);
 * - Zero presets/sugestões não autorizadas (apenas placeholders neutros);
 * - Zero vazamento de credenciais: senha nunca é exibida após salvar; vazia na edição preserva a senha salva;
 * - Zero cor literal (apenas tokens semânticos) e todos os botões via `<Button>` canônico.
 */
import { useEffect, useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { StatusSmtp } from '@macuxi/platform-sdk';
import {
  Button,
  CampoFormulario,
  CampoSenha,
  CLASSE_CAMPO,
  cx,
  ErrorBlock,
  LoadingBlock,
  Notice,
  PageHeader,
  Panel,
  RodapeFixo,
} from '@macuxi/ui/web';

import { ErroPortal, mensagemDoErro } from '@/lib/portal-api';
import {
  descreverDiagnosticoConexao,
  descreverDiagnosticoEnvio,
  enviarTesteSmtp,
  erroExigeTotpSmtp,
  FORMULARIO_SMTP_INICIAL,
  formularioSmtpDeStatus,
  lerStatusSmtp,
  marcarSmtpPendente,
  montarConfigSmtpEntrada,
  montarEnviarTesteSmtpEntrada,
  OPCOES_ESCOPO_SMTP,
  OPCOES_TLS_SMTP,
  resumoUltimoTesteSmtp,
  salvarSmtp,
  testarConexaoSmtp,
  TEXTOS_SMTP as T,
  type DiagnosticoSmtpVisual,
  type FormularioSmtp,
  type ModoPainelSmtp,
} from '@/lib/portal-smtp';

import { SemAcessoTimeMacuxi, useTimeMacuxi } from './base';

export const CHAVE_SMTP_STATUS = ['portal', 'smtp', 'status'] as const;

const STATUS_SMTP_PADRAO: StatusSmtp = { status: 'pendente', tem_senha: false, escopo: 'produto' };

export interface PropsTelaSmtp {
  modo?: ModoPainelSmtp;
  /** Quando true (embutido na aba Servidor SMTP de Plataforma › E-mail), omite o PageHeader duplicado. */
  embutido?: boolean;
  tokenSetup?: string | null;
  statusInicial?: StatusSmtp | null;
  onAtualizado?: (status: StatusSmtp) => void;
  onVoltar?: () => void;
}

export function TelaSmtp({
  modo = 'plataforma',
  embutido = false,
  tokenSetup = null,
  statusInicial = null,
  onAtualizado,
  onVoltar,
}: PropsTelaSmtp) {
  const podePortal = useTimeMacuxi();
  const liberado = modo === 'setup' ? true : podePortal === true;

  const q = useQuery({
    queryKey: modo === 'setup' ? ['setup', 'smtp', 'status'] : CHAVE_SMTP_STATUS,
    queryFn: () => lerStatusSmtp(modo, tokenSetup),
    enabled: liberado,
    initialData: statusInicial ?? undefined,
    retry: false,
  });

  if (modo === 'plataforma') {
    if (podePortal === null) return <LoadingBlock label={T.carregando} />;
    if (!podePortal) return <SemAcessoTimeMacuxi testId="smtp.sem-acesso" />;
  }

  if (q.isPending && !q.data) {
    return <LoadingBlock label={T.carregando} />;
  }

  if (q.isError && !q.data) {
    const semAcesso = q.error instanceof ErroPortal && q.error.status === 403;
    if (semAcesso && modo === 'plataforma') {
      return (
        <Panel>
          <div data-testid="smtp.sem-acesso-master" className="py-4 text-[15px] font-semibold text-ink">
            {T.semAcesso}
          </div>
        </Panel>
      );
    }
    return <ErrorBlock message={mensagemDoErro(q.error)} onRetry={() => void q.refetch()} />;
  }

  return (
    <PainelSmtp
      modo={modo}
      embutido={embutido}
      status={q.data ?? STATUS_SMTP_PADRAO}
      tokenSetup={tokenSetup}
      onAtualizado={(novo) => {
        onAtualizado?.(novo);
        void q.refetch();
      }}
      onVoltar={onVoltar}
    />
  );
}

export interface PropsPainelSmtp {
  modo: ModoPainelSmtp;
  embutido?: boolean;
  status: StatusSmtp;
  tokenSetup?: string | null;
  onAtualizado?: (status: StatusSmtp) => void;
  onVoltar?: () => void;
  /** Props opcionais para hidratação determinística em testes/simulações. */
  formularioInicial?: Partial<FormularioSmtp>;
  diagnosticoInicial?: DiagnosticoSmtpVisual | null;
  confirmarPendenteInicial?: boolean;
  exigirTotpInicial?: boolean;
}

export function PainelSmtp({
  modo,
  embutido = false,
  status,
  tokenSetup = null,
  onAtualizado,
  onVoltar,
  formularioInicial,
  diagnosticoInicial = null,
  confirmarPendenteInicial = false,
  exigirTotpInicial = false,
}: PropsPainelSmtp) {
  const qc = useQueryClient();
  const idBase = useId();
  const [statusAtual, setStatusAtual] = useState<StatusSmtp>(status);
  const [form, setForm] = useState<FormularioSmtp>(() => ({
    ...FORMULARIO_SMTP_INICIAL,
    ...formularioSmtpDeStatus(status),
    ...formularioInicial,
  }));
  const [senhaVisivel, setSenhaVisivel] = useState(false);
  const [diagnostico, setDiagnostico] = useState<DiagnosticoSmtpVisual | null>(diagnosticoInicial);
  const [confirmandoPendente, setConfirmandoPendente] = useState(confirmarPendenteInicial);
  const [exigirTotp, setExigirTotp] = useState(exigirTotpInicial);
  const [codigoTotp, setCodigoTotp] = useState('');
  const [acaoAtiva, setAcaoAtiva] = useState<'salvar' | 'testar' | 'enviar' | 'pendente' | null>(null);

  useEffect(() => {
    setStatusAtual(status);
    setForm((anterior) => ({
      ...formularioSmtpDeStatus(status),
      destinatario: anterior.destinatario,
    }));
  }, [status]);

  const ocupado = acaoAtiva !== null;
  const ativo = statusAtual.status === 'ativo';
  const temSenha = statusAtual.tem_senha;
  const ultimoTeste = resumoUltimoTesteSmtp(statusAtual.ultimo_teste);

  const atualizarCampo = <K extends keyof FormularioSmtp>(campo: K, valor: FormularioSmtp[K]) => {
    setForm((prev) => ({ ...prev, [campo]: valor }));
  };

  const propagarStatus = (novo: StatusSmtp) => {
    setStatusAtual(novo);
    setForm((prev) => ({
      ...formularioSmtpDeStatus(novo),
      destinatario: prev.destinatario,
      senha: '',
    }));
    setConfirmandoPendente(false);
    setCodigoTotp('');
    setExigirTotp(false);
    if (modo === 'plataforma') {
      qc.setQueryData(CHAVE_SMTP_STATUS, novo);
    }
    onAtualizado?.(novo);
  };

  const aoTestarConexao = async () => {
    if (ocupado) return;
    setConfirmandoPendente(false);
    const validado = montarConfigSmtpEntrada(form, { temSenha, exigirSenha: !temSenha });
    if (!validado.ok) {
      setDiagnostico({ tom: 'erro', titulo: validado.erro, detalhe: 'Corrija o campo indicado e tente novamente.' });
      return;
    }
    setAcaoAtiva('testar');
    try {
      const resp = await testarConexaoSmtp(modo, validado.dados, tokenSetup);
      setDiagnostico(descreverDiagnosticoConexao(resp));
    } catch (e) {
      setDiagnostico({
        tom: 'erro',
        titulo: 'Não foi possível testar a conexão SMTP.',
        detalhe: mensagemDoErro(e),
      });
    } finally {
      setAcaoAtiva(null);
    }
  };

  const aoEnviarTeste = async () => {
    if (ocupado) return;
    setConfirmandoPendente(false);
    const validado = montarEnviarTesteSmtpEntrada(form, { temSenha });
    if (!validado.ok) {
      setDiagnostico({
        tom: 'erro',
        titulo: validado.erro,
        detalhe: 'Preencha o campo "Destinatário para e-mail de teste" e os parâmetros SMTP.',
      });
      return;
    }
    setAcaoAtiva('enviar');
    try {
      const resp = await enviarTesteSmtp(modo, validado.dados, tokenSetup);
      setDiagnostico(descreverDiagnosticoEnvio(resp, validado.dados.destinatario));
    } catch (e) {
      setDiagnostico({
        tom: 'erro',
        titulo: 'Não foi possível enviar o e-mail de teste.',
        detalhe: mensagemDoErro(e),
      });
    } finally {
      setAcaoAtiva(null);
    }
  };

  const aoSalvar = async () => {
    if (ocupado) return;
    setConfirmandoPendente(false);
    const validado = montarConfigSmtpEntrada(form, { temSenha, exigirSenha: true });
    if (!validado.ok) {
      setDiagnostico({ tom: 'erro', titulo: validado.erro, detalhe: 'Preencha os campos obrigatórios antes de salvar.' });
      return;
    }
    setAcaoAtiva('salvar');
    try {
      const novo = await salvarSmtp(modo, validado.dados, {
        tokenSetup,
        ...(exigirTotp && codigoTotp.trim() ? { codigoTotp: codigoTotp.trim() } : {}),
      });
      propagarStatus(novo);
      setDiagnostico({
        tom: 'ok',
        titulo: 'Configuração SMTP salva e ativada.',
        detalhe: 'Envio transacional ativo.',
      });
    } catch (e) {
      if (erroExigeTotpSmtp(e)) {
        setExigirTotp(true);
      }
      setDiagnostico({
        tom: 'erro',
        titulo: 'Não foi possível salvar a configuração SMTP.',
        detalhe: mensagemDoErro(e),
      });
    } finally {
      setAcaoAtiva(null);
    }
  };

  const aoConfirmarPendente = async () => {
    if (ocupado) return;
    setAcaoAtiva('pendente');
    try {
      const novo = await marcarSmtpPendente(modo, {
        tokenSetup,
        ...(exigirTotp && codigoTotp.trim() ? { codigoTotp: codigoTotp.trim() } : {}),
      });
      propagarStatus(novo);
      setDiagnostico({
        tom: 'aviso',
        titulo: 'E-mail marcado como pendente.',
        detalhe: 'O sistema opera normalmente sem travar o acesso; recursos dependentes de e-mail avisam até o SMTP ser ativado.',
      });
    } catch (e) {
      if (erroExigeTotpSmtp(e)) {
        setExigirTotp(true);
      }
      setDiagnostico({
        tom: 'erro',
        titulo: 'Não foi possível marcar o e-mail como pendente.',
        detalhe: mensagemDoErro(e),
      });
    } finally {
      setAcaoAtiva(null);
    }
  };

  const botoesRodape = (
    <>
      <Button
        variant="primary"
        data-testid="smtp.btn.salvar"
        disabled={ocupado}
        onClick={() => void aoSalvar()}
      >
        {acaoAtiva === 'salvar' ? 'Salvando…' : T.btnSalvar}
      </Button>
      <Button
        variant="secondary"
        data-testid="smtp.btn.testar-conexao"
        disabled={ocupado}
        onClick={() => void aoTestarConexao()}
      >
        {acaoAtiva === 'testar' ? 'Testando…' : T.btnTestarConexao}
      </Button>
      <Button
        variant="secondary"
        data-testid="smtp.btn.enviar-teste"
        disabled={ocupado}
        onClick={() => void aoEnviarTeste()}
      >
        {acaoAtiva === 'enviar' ? 'Enviando…' : T.btnEnviarTeste}
      </Button>
      {onVoltar && (
        <Button
          variant="secondary"
          data-testid="smtp.btn.voltar"
          disabled={ocupado}
          onClick={onVoltar}
        >
          {T.btnVoltarPainel}
        </Button>
      )}
      <Button
        variant="danger"
        data-testid="smtp.btn.pendente"
        disabled={ocupado}
        onClick={() => {
          if (confirmandoPendente) {
            void aoConfirmarPendente();
          } else {
            setConfirmandoPendente(true);
          }
        }}
      >
        {acaoAtiva === 'pendente'
          ? 'Marcando…'
          : confirmandoPendente
            ? 'Confirmar deixar pendente'
            : T.btnPendente}
      </Button>
    </>
  );

  return (
    <div data-testid="smtp.tela" className="flex w-full flex-col gap-4">
      {!embutido && <PageHeader title={T.tituloPagina} />}

      {/* 2 KPIs de estado ocupando 100% da largura horizontal (MENOS É MAIS — zero repetição dos campos abaixo) */}
      <div data-testid="smtp.kpis" className="grid grid-cols-2 gap-3 sm:grid-cols-2">
        <div data-testid="smtp.kpi.status" className="flex flex-col gap-1 rounded-lg border border-line bg-surface p-4">
          <span className="text-[11px] font-semibold tracking-[0.04em] text-ink-2 uppercase">Status do envio</span>
          <span className="text-[16px] font-bold text-ink">{ativo ? 'Ativo' : 'Pendente'}</span>
        </div>

        <div data-testid="smtp.kpi.ultimo-teste" className="flex flex-col gap-1 rounded-lg border border-line bg-surface p-4">
          <span className="text-[11px] font-semibold tracking-[0.04em] text-ink-2 uppercase">Último teste</span>
          <span className="text-[16px] font-bold text-ink tabular-nums">{ultimoTeste.valor}</span>
          {statusAtual.ultimo_teste && (
            <span className="truncate text-[12px] text-ink-2" title={ultimoTeste.subtitulo}>
              {ultimoTeste.subtitulo}
            </span>
          )}
        </div>
      </div>

      {/* Formulário em grade de 12 colunas (zero presets não autorizados) */}
      <Panel title="Parâmetros de envio">
        <div data-testid="smtp.formulario" className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          {/* Linha 1: 5 + 2 + 2 + 3 = 12 */}
          <CampoFormulario rotulo="Servidor" className="sm:col-span-5">
            <input
              id={`${idBase}-host`}
              data-testid="smtp.campo.host"
              type="text"
              required
              aria-required="true"
              autoComplete="off"
              placeholder={T.placeholderHost}
              value={form.host}
              onChange={(e) => atualizarCampo('host', e.target.value)}
              className={cx(CLASSE_CAMPO, 'font-mono')}
            />
          </CampoFormulario>

          <CampoFormulario rotulo="Porta" className="sm:col-span-2">
            <input
              id={`${idBase}-porta`}
              data-testid="smtp.campo.porta"
              type="text"
              inputMode="numeric"
              required
              aria-required="true"
              autoComplete="off"
              placeholder={T.placeholderPorta}
              value={form.porta}
              onChange={(e) => atualizarCampo('porta', e.target.value.replace(/[^\d]/g, ''))}
              className={cx(CLASSE_CAMPO, 'font-mono tabular-nums')}
            />
          </CampoFormulario>

          <CampoFormulario rotulo="Segurança" className="sm:col-span-2">
            <select
              id={`${idBase}-tls`}
              data-testid="smtp.campo.tls"
              required
              aria-required="true"
              value={form.tls}
              onChange={(e) => atualizarCampo('tls', e.target.value as FormularioSmtp['tls'])}
              className={CLASSE_CAMPO}
            >
              {OPCOES_TLS_SMTP.map((o) => (
                <option key={o.valor} value={o.valor}>
                  {o.rotulo}
                </option>
              ))}
            </select>
          </CampoFormulario>

          <CampoFormulario rotulo="Escopo" className="sm:col-span-3">
            <select
              id={`${idBase}-escopo`}
              data-testid="smtp.campo.escopo"
              required
              aria-required="true"
              value={form.escopo}
              onChange={(e) => atualizarCampo('escopo', e.target.value as FormularioSmtp['escopo'])}
              className={CLASSE_CAMPO}
            >
              {OPCOES_ESCOPO_SMTP.map((o) => (
                <option key={o.valor} value={o.valor}>
                  {o.rotulo}
                </option>
              ))}
            </select>
          </CampoFormulario>

          {/* Linha 2: 4 + 4 + 4 = 12 */}
          <CampoFormulario rotulo="Usuário" opcional className="sm:col-span-4">
            <input
              id={`${idBase}-usuario`}
              data-testid="smtp.campo.usuario"
              type="text"
              autoComplete="off"
              placeholder={T.placeholderUsuario}
              value={form.usuario}
              onChange={(e) => atualizarCampo('usuario', e.target.value)}
              className={CLASSE_CAMPO}
            />
          </CampoFormulario>

          <div className="sm:col-span-4">
            <CampoSenha
              id={`${idBase}-senha`}
              rotulo="Senha"
              testId="smtp.campo.senha"
              finalidade="criacao"
              compacto
              visivel={senhaVisivel}
              onAlternar={() => setSenhaVisivel((v) => !v)}
              placeholder={temSenha ? T.placeholderSenhaManter : T.placeholderSenhaObrigatoria}
              value={form.senha}
              onChange={(e) => atualizarCampo('senha', e.target.value)}
            />
          </div>

          <CampoFormulario rotulo="Remetente" className="sm:col-span-4">
            <input
              id={`${idBase}-remetente`}
              data-testid="smtp.campo.remetente"
              type="text"
              required
              aria-required="true"
              autoComplete="off"
              placeholder={T.placeholderRemetente}
              value={form.remetente}
              onChange={(e) => atualizarCampo('remetente', e.target.value)}
              className={CLASSE_CAMPO}
            />
          </CampoFormulario>

          {/* Linha 3: 12 */}
          <CampoFormulario rotulo="Destinatário para e-mail de teste" opcional className="sm:col-span-12">
            <input
              id={`${idBase}-destinatario`}
              data-testid="smtp.campo.destinatario"
              type="email"
              autoComplete="off"
              placeholder={T.placeholderDestinatario}
              value={form.destinatario}
              onChange={(e) => atualizarCampo('destinatario', e.target.value)}
              className={CLASSE_CAMPO}
            />
          </CampoFormulario>

          {exigirTotp && modo === 'plataforma' && (
            <CampoFormulario rotulo="Código 2FA (6 dígitos)" className="sm:col-span-4">
              <input
                id={`${idBase}-totp`}
                data-testid="smtp.campo.totp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                aria-required="true"
                autoComplete="one-time-code"
                placeholder="000000"
                value={codigoTotp}
                onChange={(e) => setCodigoTotp(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                className={cx(CLASSE_CAMPO, 'font-mono tabular-nums')}
              />
            </CampoFormulario>
          )}
        </div>
      </Panel>

      {/* Confirmação inline ao marcar como pendente */}
      {confirmandoPendente && (
        <div data-testid="smtp.confirmacao-pendente">
          <Notice tone="warning">
            Clique em &quot;Confirmar deixar pendente&quot; para desativar o envio transacional sem bloquear o acesso ao sistema.
          </Notice>
        </div>
      )}

      {/* Área de diagnóstico claro (exibida somente quando há retorno real de validação, teste ou salvamento) */}
      {diagnostico && (
        <div
          data-testid="smtp.diagnostico"
          data-categoria={diagnostico.categoria ?? ''}
          className={cx(
            'flex flex-col gap-1 rounded-lg border px-4 py-3 text-[13px]',
            diagnostico.tom === 'ok' && 'border-success bg-success-soft text-success',
            diagnostico.tom === 'aviso' && 'border-warning bg-warning-soft text-warning',
            diagnostico.tom === 'erro' && 'border-danger bg-danger-soft text-danger',
            diagnostico.tom === 'neutro' && 'border-line bg-surface text-ink-2',
          )}
        >
          <strong className="font-semibold">{diagnostico.titulo}</strong>
          <span>{diagnostico.detalhe}</span>
        </div>
      )}

      {/* Barra única no rodapé (Regra F12: todos os botões juntos, ação principal à esquerda e destrutivo à direita) */}
      <RodapeFixo testId="smtp.rodape" posicao={modo === 'plataforma' ? 'fixo' : 'colado'}>
        {botoesRodape}
      </RodapeFixo>
    </div>
  );
}
