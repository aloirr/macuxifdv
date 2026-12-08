'use client';

/**
 * Tela `/primeira-configuracao` do Macuxi FDV — assistente de instalação local sem GitHub,
 * banco de dados nem SMTP prévios.
 *
 * Regras atendidas:
 * - MENOS É MAIS: 100% da largura útil preenchida horizontalmente em grade de 12 colunas;
 * - Botões sempre embaixo e juntos (Regra F12): barra única no rodapé de cada tela/seção via `<RodapeFixo>` + `<Button>`;
 * - Nunca exibe assistente se `modo !== 'primeira_configuracao'`:
 *   - `operacao` → redireciona automaticamente para `/login`;
 *   - `manutencao_banco` → exibe apenas aviso limpo de manutenção (nunca reabre setup em queda do banco);
 * - Banco de Dados e E-mail (SMTP) configuráveis em qualquer ordem (reutilizando `<PainelSmtp modo="setup" />`);
 * - 1º Superadmin só libera quando `etapas.banco === 'ativo'` (senha inicial >= 12 caracteres);
 * - Zero presets/sugestões não autorizadas, zero cor literal, apenas `<Button>` canônico, zero vazamento de senhas.
 */
import { useEffect, useId, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { EstadoSetup, PrepararBancoResposta, StatusSmtp, TestarBancoResposta } from '@macuxi/platform-sdk';
import {
  Badge,
  Button,
  CampoFormulario,
  CampoSenha,
  CLASSE_CAMPO,
  cx,
  ErrorBlock,
  LoadingBlock,
  Notice,
  Panel,
  RodapeFixo,
} from '@macuxi/ui/web';

import { MarcaNaFaixa } from '@/components/marca-faixa';
import { ENTRADA_DO_PORTAL } from '@/lib/portal';
import { ErroPortal, mensagemDoErro } from '@/lib/portal-api';
import { erroExigeSobrescritaBanco, formatarIdentificadorMigracao, formatarVersaoPgCurta } from '@/lib/portal-banco-dados';
import {
  ativarBancoSetup,
  autorizarSessaoSetup,
  COMANDO_CODIGO_SETUP_FDV,
  concluirPrimeiraConfiguracao,
  FORMULARIO_BANCO_SETUP_INICIAL,
  FORMULARIO_SUPERADMIN_INICIAL,
  lerEstadoSetupCliente,
  lerOperacaoBancoSetup,
  montarDestinoBancoSetup,
  prepararBancoSetup,
  resumoProgressoSetup,
  testarBancoSetup,
  TEXTOS_SETUP as T,
  validarSuperadminSetup,
  type FormularioBancoSetup,
  type FormularioSuperadminSetup,
  type ResultadoEstadoSetup,
} from '@/lib/setup-primeira-configuracao';

import { PainelSmtp } from './tela-smtp';

export interface PropsTelaPrimeiraConfiguracao {
  resultadoInicial?: ResultadoEstadoSetup | null;
  secaoInicial?: 'painel' | 'banco' | 'smtp';
}

export function TelaPrimeiraConfiguracao({
  resultadoInicial = null,
  secaoInicial = 'painel',
}: PropsTelaPrimeiraConfiguracao) {
  const router = useRouter();
  const [resultado, setResultado] = useState<ResultadoEstadoSetup | null>(resultadoInicial);
  const [carregando, setCarregando] = useState(resultadoInicial === null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [tokenSetup, setTokenSetup] = useState<string | null>(null);

  const recarregarEstado = async (token?: string | null) => {
    setCarregando(true);
    setErroCarga(null);
    try {
      const novo = await lerEstadoSetupCliente(token ?? tokenSetup);
      setResultado(novo);
      if (novo.tipo === 'operacao') {
        router.replace(ENTRADA_DO_PORTAL);
      }
    } catch (e) {
      setErroCarga(mensagemDoErro(e));
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    if (resultadoInicial?.tipo === 'operacao') {
      router.replace(ENTRADA_DO_PORTAL);
      return;
    }
    if (resultadoInicial !== null) return;
    if (process.env.NODE_ENV === 'test') return;
    void recarregarEstado(null);
  }, [resultadoInicial, router]);

  if (carregando && !resultado) {
    return (
      <div data-testid="setup.carregando" className="flex min-h-screen items-center justify-center bg-ground p-4">
        <LoadingBlock label="Verificando estado da instalação…" />
      </div>
    );
  }

  if (erroCarga && !resultado) {
    return (
      <div data-testid="setup.erro-carga" className="flex min-h-screen items-center justify-center bg-ground p-4">
        <div className="w-full max-w-[640px]">
          <ErrorBlock message={erroCarga} onRetry={() => void recarregarEstado(tokenSetup)} />
        </div>
      </div>
    );
  }

  if (!resultado || resultado.tipo === 'operacao') {
    return (
      <div data-testid="setup.redirecionando" className="flex min-h-screen items-center justify-center bg-ground p-4">
        <LoadingBlock label="Instalação já configurada. Redirecionando para o login…" />
      </div>
    );
  }

  if (resultado.tipo === 'manutencao_banco') {
    return (
      <MolduraSetup selo="Manutenção">
        <div data-testid="setup.manutencao-banco" className="flex w-full flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
            <h1 className="m-0 text-[20px] font-bold text-ink">{T.tituloManutencao}</h1>
            <Badge tone="warning">Banco indisponível</Badge>
          </div>
          <Notice tone="warning">{T.mensagemManutencao}</Notice>
          <RodapeFixo testId="setup.manutencao.rodape" posicao="colado">
            <Button
              variant="primary"
              data-testid="setup.manutencao.atualizar"
              onClick={() => void recarregarEstado(null)}
            >
              Verificar novamente
            </Button>
            <Button
              variant="secondary"
              data-testid="setup.manutencao.login"
              onClick={() => router.replace(ENTRADA_DO_PORTAL)}
            >
              Ir para o login
            </Button>
          </RodapeFixo>
        </div>
      </MolduraSetup>
    );
  }

  return (
    <ConteudoPrimeiraConfiguracao
      estado={resultado.estado}
      tokenSetup={tokenSetup}
      secaoInicial={secaoInicial}
      onAutorizado={async (token) => {
        if (token) setTokenSetup(token);
        await recarregarEstado(token ?? null);
      }}
      onEstadoAtualizado={(novoEstado) => setResultado({ tipo: 'primeira_configuracao', estado: novoEstado })}
      onRecarregar={() => recarregarEstado(tokenSetup)}
      onConcluido={() => router.replace(ENTRADA_DO_PORTAL)}
    />
  );
}

/** Moldura de largura total da Primeira Configuração (cabeçalho Azul Noite da marca Macuxi FDV). */
function MolduraSetup({
  children,
  selo,
}: {
  children: React.ReactNode;
  selo: string;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-ground">
      <header className="bg-faixa text-on-accent">
        <div className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-8">
          <div className="flex flex-col gap-0.5">
            <MarcaNaFaixa area="Primeira configuração" naBarra />
            <span className="text-[12px] text-faixa-texto">{T.marcaSub}</span>
          </div>
          <Badge tone="neutral" data-testid="setup.selo-modo">
            {selo}
          </Badge>
        </div>
      </header>
      <main className="flex w-full flex-1 flex-col gap-4 px-4 py-5 md:px-8">{children}</main>
    </div>
  );
}

export interface PropsConteudoPrimeiraConfiguracao {
  estado: EstadoSetup;
  tokenSetup?: string | null;
  secaoInicial?: 'painel' | 'banco' | 'smtp';
  onAutorizado: (token?: string) => Promise<void>;
  onEstadoAtualizado: (estado: EstadoSetup) => void;
  onRecarregar: () => Promise<void>;
  onConcluido: () => void;
}

export function ConteudoPrimeiraConfiguracao({
  estado,
  tokenSetup = null,
  secaoInicial = 'painel',
  onAutorizado,
  onEstadoAtualizado,
  onRecarregar,
  onConcluido,
}: PropsConteudoPrimeiraConfiguracao) {
  const idBase = useId();
  const [secao, setSecao] = useState<'painel' | 'banco' | 'smtp'>(secaoInicial);

  // Etapa 0: código temporário local da VM
  const [codigo, setCodigo] = useState('');
  const [autorizando, setAutorizando] = useState(false);
  const [diagAcesso, setDiagAcesso] = useState<{ tom: 'ok' | 'aviso' | 'erro'; texto: string }>({
    tom: 'aviso',
    texto: 'Esta tela abre sem banco de dados e sem servidor SMTP configurados.',
  });

  // Etapa 1: Banco de Dados em 4 passos
  const [formBanco, setFormBanco] = useState<FormularioBancoSetup>(() => ({
    ...FORMULARIO_BANCO_SETUP_INICIAL,
    ...(estado.banco_resumo
      ? {
          host: estado.banco_resumo.host,
          porta: String(estado.banco_resumo.porta),
          banco: estado.banco_resumo.banco,
        }
      : {}),
  }));
  const [verSenhaBanco, setVerSenhaBanco] = useState(false);
  const [operacaoBancoId, setOperacaoBancoId] = useState<string | null>(null);
  const [testeBancoOk, setTesteBancoOk] = useState<TestarBancoResposta | null>(null);
  const [preparoBancoOk, setPreparoBancoOk] = useState<PrepararBancoResposta | null>(null);
  const [confirmarSobrescrita, setConfirmarSobrescrita] = useState(false);
  const [exigeSobrescrita, setExigeSobrescrita] = useState(false);
  const [acaoBanco, setAcaoBanco] = useState<'testar' | 'preparar' | 'ativar' | null>(null);
  const [diagBanco, setDiagBanco] = useState<{ tom: 'ok' | 'aviso' | 'erro'; texto: string } | null>(null);

  // Etapa 3: Primeiro Superadmin
  const [formSuperadmin, setFormSuperadmin] = useState<FormularioSuperadminSetup>({ ...FORMULARIO_SUPERADMIN_INICIAL });
  const [verSenhaSuperadmin, setVerSenhaSuperadmin] = useState(false);
  const [concluindo, setConcluindo] = useState(false);
  const [concluidoOk, setConcluidoOk] = useState(false);
  const [diagPainel, setDiagPainel] = useState<{ tom: 'ok' | 'aviso' | 'erro' | 'neutro'; texto: string } | null>(null);

  const progresso = resumoProgressoSetup(estado);
  const bancoAtivo = estado.etapas.banco === 'ativo';
  const smtpAtivo = estado.etapas.smtp === 'ativo';
  const superadminLiberado = progresso.superadminLiberado && !concluidoOk;

  const etapa1Ok = bancoAtivo || Boolean(testeBancoOk);
  const etapa2Ok = bancoAtivo || Boolean(preparoBancoOk);
  const etapa3Ok = bancoAtivo || Boolean(preparoBancoOk?.preparo_ok);
  const etapa4Ok = bancoAtivo;

  // ---------- Etapa de autorização temporária local ----------
  if (!estado.sessao_autenticada) {
    const aoValidarCodigo = async (ev: FormEvent) => {
      ev.preventDefault();
      if (autorizando) return;
      const limpo = codigo.trim();
      if (limpo.length < 6) {
        setDiagAcesso({ tom: 'erro', texto: 'Informe o código temporário exibido no terminal da VM.' });
        return;
      }
      setAutorizando(true);
      try {
        const resp = await autorizarSessaoSetup(limpo);
        setCodigo('');
        setDiagAcesso({
          tom: 'ok',
          texto: 'Código temporário aceito (uso único consumido). Abrindo painel de Primeira configuração…',
        });
        await onAutorizado(resp.token);
      } catch (e) {
        setDiagAcesso({ tom: 'erro', texto: mensagemDoErro(e) });
      } finally {
        setAutorizando(false);
      }
    };

    return (
      <MolduraSetup selo={T.seloModo}>
        <form
          data-testid="setup.tela.acesso"
          onSubmit={(e) => void aoValidarCodigo(e)}
          noValidate
          className="flex w-full flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
            <div>
              <h1 className="m-0 text-[20px] font-bold text-ink">{T.tituloAcesso}</h1>
              <p className="m-0 text-[13px] text-ink-2">{T.metaAcesso}</p>
            </div>
            <Badge tone="warning" data-testid="setup.selo-precondicao">
              {T.seloPreCondicao}
            </Badge>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div data-testid="setup.card.comando" className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4 sm:col-span-6">
              <span className="text-[11px] font-semibold tracking-[0.04em] text-ink-2 uppercase">
                Comando de geração / recuperação na VM
              </span>
              <pre
                data-testid="setup.comando-vm"
                className="m-0 overflow-x-auto rounded-md bg-faixa px-3 py-2.5 font-mono text-[13px] text-on-accent"
              >
                {COMANDO_CODIGO_SETUP_FDV}
              </pre>
              <span className="text-[12px] text-ink-2">
                Uso único · expira em 30 min · bloqueado após concluir o 1º Superadmin.
              </span>
            </div>

            <div data-testid="setup.card.codigo" className="flex flex-col justify-center gap-2 rounded-lg border border-line bg-surface p-4 sm:col-span-6">
              <CampoFormulario rotulo="Código temporário da instalação">
                <input
                  id={`${idBase}-codigo`}
                  data-testid="setup.campo.codigo"
                  type="text"
                  autoComplete="off"
                  autoFocus
                  placeholder="Ex.: MXI-7K9P-4R2Q-8M1V"
                  value={codigo}
                  onChange={(e) => setCodigo(e.target.value)}
                  className={cx(CLASSE_CAMPO, 'font-mono')}
                />
              </CampoFormulario>
              <span className="text-[12px] text-ink-2">
                Gerado localmente na VM. Nunca gravado em log ou repositório.
              </span>
            </div>
          </div>

          <div data-testid="setup.diag.acesso">
            <Notice tone={diagAcesso.tom === 'erro' ? 'danger' : diagAcesso.tom === 'ok' ? 'destaque' : 'warning'}>
              {diagAcesso.texto}
            </Notice>
          </div>

          <RodapeFixo testId="setup.acesso.rodape" posicao="colado">
            <Button
              type="submit"
              variant="primary"
              data-testid="setup.btn.validar-codigo"
              disabled={autorizando}
            >
              {autorizando ? 'Validando…' : T.btnValidarCodigo}
            </Button>
          </RodapeFixo>
        </form>
      </MolduraSetup>
    );
  }

  // ---------- Seção SMTP reutilizando <PainelSmtp modo="setup" /> ----------
  if (secao === 'smtp') {
    const statusSmtpAtual: StatusSmtp = {
      status: estado.smtp_resumo?.status ?? (smtpAtivo ? 'ativo' : 'pendente'),
      ...(estado.smtp_resumo?.host ? { host: estado.smtp_resumo.host } : {}),
      ...(estado.smtp_resumo?.porta ? { porta: estado.smtp_resumo.porta } : {}),
      ...(estado.smtp_resumo?.tls ? { tls: estado.smtp_resumo.tls } : {}),
      ...(estado.smtp_resumo?.usuario ? { usuario: estado.smtp_resumo.usuario } : {}),
      tem_senha: Boolean(estado.smtp_resumo?.tem_senha),
      ...(estado.smtp_resumo?.remetente ? { remetente: estado.smtp_resumo.remetente } : {}),
      escopo: estado.smtp_resumo?.escopo ?? 'produto',
      ...(estado.smtp_resumo?.atualizado_em ? { atualizado_em: estado.smtp_resumo.atualizado_em } : {}),
    };

    return (
      <MolduraSetup selo={T.seloModo}>
        <div data-testid="setup.secao.smtp" className="w-full">
          <PainelSmtp
            modo="setup"
            status={statusSmtpAtual}
            tokenSetup={tokenSetup}
            onVoltar={() => setSecao('painel')}
            onAtualizado={(novoSmtp) => {
              onEstadoAtualizado({
                ...estado,
                etapas: {
                  ...estado.etapas,
                  smtp: novoSmtp.status === 'ativo' ? 'ativo' : 'pendente',
                },
                smtp_resumo: {
                  status: novoSmtp.status,
                  ...(novoSmtp.host ? { host: novoSmtp.host } : {}),
                  ...(novoSmtp.porta ? { porta: novoSmtp.porta } : {}),
                  ...(novoSmtp.tls ? { tls: novoSmtp.tls } : {}),
                  ...(novoSmtp.usuario ? { usuario: novoSmtp.usuario } : {}),
                  tem_senha: novoSmtp.tem_senha,
                  ...(novoSmtp.remetente ? { remetente: novoSmtp.remetente } : {}),
                  escopo: novoSmtp.escopo,
                  ...(novoSmtp.atualizado_em ? { atualizado_em: novoSmtp.atualizado_em } : {}),
                },
              });
            }}
          />
        </div>
      </MolduraSetup>
    );
  }

  // ---------- Seção Banco de Dados em 4 etapas ----------
  const atualizarCampoBanco = <K extends keyof FormularioBancoSetup>(campo: K, valor: FormularioBancoSetup[K]) => {
    setFormBanco((prev) => ({ ...prev, [campo]: valor }));
    setTesteBancoOk(null);
    setPreparoBancoOk(null);
    setOperacaoBancoId(null);
    setExigeSobrescrita(false);
    setConfirmarSobrescrita(false);
  };

  const aoTestarBanco = async () => {
    if (acaoBanco) return;
    const validado = montarDestinoBancoSetup(formBanco);
    if (!validado.ok) {
      setDiagBanco({ tom: 'erro', texto: validado.erro });
      return;
    }
    setAcaoBanco('testar');
    setDiagBanco(null);
    try {
      const resp = await testarBancoSetup(validado.destino, tokenSetup);
      setTesteBancoOk(resp);
      setOperacaoBancoId(resp.operacao_id);
      const pgCurta = formatarVersaoPgCurta(resp.diagnostico.versao_pg);
      setDiagBanco({
        tom: 'ok',
        texto: `Conexão validada · PG ${pgCurta} · ${resp.diagnostico.tls ? 'TLS ativo' : 'Sem TLS'} · ${resp.diagnostico.latencia_ms} ms.`,
      });
    } catch (e) {
      setDiagBanco({ tom: 'erro', texto: mensagemDoErro(e) });
    } finally {
      setAcaoBanco(null);
    }
  };

  const aoPrepararBanco = async () => {
    if (acaoBanco) return;
    if (!operacaoBancoId) {
      setDiagBanco({ tom: 'erro', texto: 'Execute "1. Conectar e testar" antes de preparar o banco.' });
      return;
    }
    const validado = montarDestinoBancoSetup(formBanco);
    if (!validado.ok) {
      setDiagBanco({ tom: 'erro', texto: validado.erro });
      return;
    }
    setAcaoBanco('preparar');
    setDiagBanco(null);
    try {
      const resp = await prepararBancoSetup(
        {
          operacao_id: operacaoBancoId,
          destino: validado.destino,
          confirmar_sobrescrita: confirmarSobrescrita,
        },
        tokenSetup,
      );
      setPreparoBancoOk(resp);
      setExigeSobrescrita(false);
      // Conferência da operação quando disponível
      await lerOperacaoBancoSetup(resp.operacao_id, tokenSetup).catch(() => null);
      const mig = formatarIdentificadorMigracao(resp.resumo.ultima_migracao);
      setDiagBanco({
        tom: 'ok',
        texto: `Banco preparado · migração ${mig} · core.produto validada · vector ${resp.resumo.vector_versao ?? 'ok'} · RLS ${resp.resumo.rls_violacoes} violações.`,
      });
    } catch (e) {
      if (e instanceof ErroPortal && erroExigeSobrescritaBanco(e.codigo, e.message)) {
        setExigeSobrescrita(true);
      }
      setDiagBanco({ tom: 'erro', texto: mensagemDoErro(e) });
    } finally {
      setAcaoBanco(null);
    }
  };

  const aoAtivarBanco = async () => {
    if (acaoBanco) return;
    if (!operacaoBancoId || !preparoBancoOk) {
      setDiagBanco({ tom: 'erro', texto: 'Conclua o preparo e a validação do banco antes de ativar.' });
      return;
    }
    const validado = montarDestinoBancoSetup(formBanco);
    if (!validado.ok) {
      setDiagBanco({ tom: 'erro', texto: validado.erro });
      return;
    }
    setAcaoBanco('ativar');
    setDiagBanco(null);
    try {
      await ativarBancoSetup({ operacao_id: operacaoBancoId, destino: validado.destino }, tokenSetup);
      setFormBanco((prev) => ({ ...prev, admin_senha: '' }));
      onEstadoAtualizado({
        ...estado,
        etapas: { ...estado.etapas, banco: 'ativo' },
        banco_resumo: {
          host: validado.destino.host,
          porta: validado.destino.porta,
          banco: validado.destino.banco,
        },
      });
      setDiagBanco({
        tom: 'ok',
        texto: 'Banco de dados ativado. O bloco "Primeiro Superadmin" foi liberado.',
      });
      await onRecarregar();
      setSecao('painel');
    } catch (e) {
      setDiagBanco({ tom: 'erro', texto: mensagemDoErro(e) });
    } finally {
      setAcaoBanco(null);
    }
  };

  if (secao === 'banco') {
    return (
      <MolduraSetup selo={T.seloModo}>
        <div data-testid="setup.secao.banco" className="flex w-full flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
            <div>
              <h1 className="m-0 text-[20px] font-bold text-ink">Configurar Banco de Dados (PostgreSQL)</h1>
              <p className="m-0 text-[13px] text-ink-2">
                Conecte um PostgreSQL local, Lightsail ou externo em 4 etapas (modo primeira instalação).
              </p>
            </div>
            <Badge tone={bancoAtivo ? 'success' : 'warning'}>
              {bancoAtivo ? 'Banco ativo' : 'Aguardando ativação'}
            </Badge>
          </div>

          <EtapasBancoResumo etapa1Ok={etapa1Ok} etapa2Ok={etapa2Ok} etapa3Ok={etapa3Ok} etapa4Ok={etapa4Ok} />

          <Panel>
            <div data-testid="setup.banco.formulario" className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <CampoFormulario rotulo="Host / IP privado" className="sm:col-span-4">
                <input
                  id={`${idBase}-pg-host`}
                  data-testid="setup.banco.campo.host"
                  type="text"
                  autoComplete="off"
                  placeholder="Ex.: 10.0.0.15 ou pg.seudominio.internal"
                  value={formBanco.host}
                  onChange={(e) => atualizarCampoBanco('host', e.target.value)}
                  className={cx(CLASSE_CAMPO, 'font-mono')}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="Porta" className="sm:col-span-2">
                <input
                  id={`${idBase}-pg-porta`}
                  data-testid="setup.banco.campo.porta"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="Ex.: 5432"
                  value={formBanco.porta}
                  onChange={(e) => atualizarCampoBanco('porta', e.target.value.replace(/[^\d]/g, ''))}
                  className={cx(CLASSE_CAMPO, 'font-mono tabular-nums')}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="Banco" className="sm:col-span-4">
                <input
                  id={`${idBase}-pg-banco`}
                  data-testid="setup.banco.campo.banco"
                  type="text"
                  autoComplete="off"
                  placeholder="Ex.: macuxi_fdv"
                  value={formBanco.banco}
                  onChange={(e) => atualizarCampoBanco('banco', e.target.value)}
                  className={cx(CLASSE_CAMPO, 'font-mono')}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="Volume (GiB)" opcional className="sm:col-span-2">
                <input
                  id={`${idBase}-pg-volume`}
                  data-testid="setup.banco.campo.volume"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="Ex.: 20"
                  value={formBanco.volume_gib}
                  onChange={(e) => atualizarCampoBanco('volume_gib', e.target.value.replace(/[^\d]/g, ''))}
                  className={cx(CLASSE_CAMPO, 'tabular-nums')}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="Usuário admin do PostgreSQL" className="sm:col-span-4">
                <input
                  id={`${idBase}-pg-user`}
                  data-testid="setup.banco.campo.usuario"
                  type="text"
                  autoComplete="off"
                  placeholder="Usuário administrativo"
                  value={formBanco.admin_usuario}
                  onChange={(e) => atualizarCampoBanco('admin_usuario', e.target.value)}
                  className={CLASSE_CAMPO}
                />
              </CampoFormulario>

              <div className="sm:col-span-4">
                <CampoSenha
                  id={`${idBase}-pg-senha`}
                  rotulo="Senha admin do PostgreSQL"
                  testId="setup.banco.campo.senha"
                  finalidade="criacao"
                  compacto
                  visivel={verSenhaBanco}
                  onAlternar={() => setVerSenhaBanco((v) => !v)}
                  placeholder="Senha administrativa"
                  value={formBanco.admin_senha}
                  onChange={(e) => atualizarCampoBanco('admin_senha', e.target.value)}
                />
              </div>

              <CampoFormulario rotulo="Certificado CA PEM" opcional className="sm:col-span-4">
                <textarea
                  id={`${idBase}-pg-ca`}
                  data-testid="setup.banco.campo.ca"
                  rows={3}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Cole o certificado CA (opcional)"
                  value={formBanco.ca_pem}
                  onChange={(e) => atualizarCampoBanco('ca_pem', e.target.value)}
                  className={cx(CLASSE_CAMPO, 'min-h-[68px] resize-y py-1.5 font-mono text-[12px]')}
                />
              </CampoFormulario>

              {exigeSobrescrita && (
                <label className="flex items-center gap-2 text-[13px] font-semibold text-warning sm:col-span-12">
                  <input
                    data-testid="setup.banco.campo.sobrescrita"
                    type="checkbox"
                    checked={confirmarSobrescrita}
                    onChange={(e) => setConfirmarSobrescrita(e.target.checked)}
                  />
                  Confirmo preparar o banco existente sobrescrevendo estrutura anterior neste banco.
                </label>
              )}
            </div>
          </Panel>

          {diagBanco && (
            <div data-testid="setup.banco.diagnostico">
              <Notice tone={diagBanco.tom === 'erro' ? 'danger' : diagBanco.tom === 'ok' ? 'destaque' : 'warning'}>
                {diagBanco.texto}
              </Notice>
            </div>
          )}

          <RodapeFixo testId="setup.banco.rodape" posicao="colado">
            <Button
              variant="primary"
              data-testid="setup.banco.btn.testar"
              disabled={acaoBanco !== null}
              onClick={() => void aoTestarBanco()}
            >
              {acaoBanco === 'testar' ? 'Testando…' : T.btnTestarBanco}
            </Button>
            <Button
              variant="secondary"
              data-testid="setup.banco.btn.preparar"
              disabled={acaoBanco !== null || !operacaoBancoId}
              onClick={() => void aoPrepararBanco()}
            >
              {acaoBanco === 'preparar' ? 'Preparando…' : T.btnPrepararBanco}
            </Button>
            <Button
              variant="secondary"
              data-testid="setup.banco.btn.ativar"
              disabled={acaoBanco !== null || !preparoBancoOk}
              onClick={() => void aoAtivarBanco()}
            >
              {acaoBanco === 'ativar' ? 'Ativando…' : T.btnAtivarBanco}
            </Button>
            <Button
              variant="secondary"
              data-testid="setup.banco.btn.voltar"
              disabled={acaoBanco !== null}
              onClick={() => setSecao('painel')}
            >
              {T.btnVoltarPainel}
            </Button>
          </RodapeFixo>
        </div>
      </MolduraSetup>
    );
  }

  // ---------- Painel principal: 3 etapas em qualquer ordem + bloco 4 etapas + 1º Superadmin ----------
  const aoConcluirSetup = async () => {
    if (concluindo) return;
    const validado = validarSuperadminSetup(estado, formSuperadmin);
    if (!validado.ok) {
      setDiagPainel({ tom: 'erro', texto: validado.erro });
      return;
    }
    setConcluindo(true);
    setDiagPainel(null);
    try {
      await concluirPrimeiraConfiguracao(validado.entrada, tokenSetup);
      setFormSuperadmin({ ...FORMULARIO_SUPERADMIN_INICIAL });
      setConcluidoOk(true);
      onEstadoAtualizado({
        ...estado,
        etapas: { ...estado.etapas, superadmin: 'concluido' },
      });
      setDiagPainel({
        tom: 'ok',
        texto:
          'Primeiro Superadmin criado e Primeira configuração encerrada definitivamente. Redirecionando para o login…',
      });
      onConcluido();
    } catch (e) {
      setDiagPainel({ tom: 'erro', texto: mensagemDoErro(e) });
    } finally {
      setConcluindo(false);
    }
  };

  return (
    <MolduraSetup selo={T.seloModo}>
      <div data-testid="setup.tela.painel" className="flex w-full flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
          <div>
            <h1 className="m-0 text-[20px] font-bold text-ink">{T.tituloPainel}</h1>
            <p className="m-0 text-[13px] text-ink-2">{T.metaPainel}</p>
          </div>
          <Badge tone={bancoAtivo ? 'success' : 'warning'} data-testid="setup.selo.progresso">
            {progresso.rotuloProgresso}
          </Badge>
        </div>

        {/* 3 cartões horizontais lado a lado (100% da largura) */}
        <div data-testid="setup.etapas.cartoes" className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div data-testid="setup.card.banco" className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface p-4">
            <span className="text-[11px] font-semibold tracking-[0.04em] text-ink-2 uppercase">
              1. Banco de Dados (PostgreSQL)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <span data-testid="setup.status.banco" className="text-[16px] font-bold text-ink">
                {bancoAtivo ? 'Ativo' : 'Pendente'}
              </span>
              <Badge tone={bancoAtivo ? 'success' : 'warning'}>{bancoAtivo ? 'Pronto' : 'Obrigatório'}</Badge>
            </div>
            <span className="text-[12px] text-ink-2">
              {bancoAtivo && estado.banco_resumo
                ? `${estado.banco_resumo.host}:${estado.banco_resumo.porta}/${estado.banco_resumo.banco} · core.produto + vector conferidos.`
                : 'Nenhum servidor ativo. Aceita banco local, Lightsail ou externo.'}
            </span>
          </div>

          <div data-testid="setup.card.smtp" className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface p-4">
            <span className="text-[11px] font-semibold tracking-[0.04em] text-ink-2 uppercase">
              2. E-mail transacional (SMTP)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <span data-testid="setup.status.smtp" className="text-[16px] font-bold text-ink">
                {smtpAtivo ? 'Ativo' : 'Pendente'}
              </span>
              <Badge tone={smtpAtivo ? 'success' : 'warning'}>{smtpAtivo ? 'Pronto' : 'Opcional agora'}</Badge>
            </div>
            <span className="text-[12px] text-ink-2">
              {smtpAtivo && estado.smtp_resumo?.host && estado.smtp_resumo?.porta
                ? `${estado.smtp_resumo.host}:${estado.smtp_resumo.porta} · ativo em API + Worker.`
                : 'Envio desativado. Pode ser configurado agora ou depois pela Plataforma.'}
            </span>
          </div>

          <div data-testid="setup.card.superadmin" className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface p-4">
            <span className="text-[11px] font-semibold tracking-[0.04em] text-ink-2 uppercase">
              3. Primeiro Superadmin
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <span data-testid="setup.status.superadmin" className="text-[16px] font-bold text-ink">
                {estado.etapas.superadmin === 'concluido'
                  ? 'Concluído'
                  : bancoAtivo
                    ? 'Liberado'
                    : 'Aguardando banco'}
              </span>
              <Badge tone={bancoAtivo ? 'success' : 'warning'}>
                {estado.etapas.superadmin === 'concluido'
                  ? 'Encerrado'
                  : bancoAtivo
                    ? 'Pode criar'
                    : 'Encerra o assistente'}
              </Badge>
            </div>
            <span className="text-[12px] text-ink-2">
              Ao concluir, esta tela fecha permanentemente e não reabre em queda do banco.
            </span>
          </div>
        </div>

        <EtapasBancoResumo etapa1Ok={etapa1Ok} etapa2Ok={etapa2Ok} etapa3Ok={etapa3Ok} etapa4Ok={etapa4Ok} />

        {/* Bloco Primeiro Superadmin em grade de 12 colunas */}
        <Panel>
          <div data-testid="setup.bloco.superadmin" className="flex flex-col gap-3">
            <span className="text-[11px] font-semibold tracking-[0.04em] text-ink-2 uppercase">
              Primeiro Superadmin
            </span>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <CampoFormulario rotulo="Nome completo" className="sm:col-span-4">
                <input
                  id={`${idBase}-sa-nome`}
                  data-testid="setup.superadmin.nome"
                  type="text"
                  autoComplete="name"
                  disabled={!superadminLiberado}
                  placeholder="Nome do administrador"
                  value={formSuperadmin.nome}
                  onChange={(e) => setFormSuperadmin((p) => ({ ...p, nome: e.target.value }))}
                  className={CLASSE_CAMPO}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="E-mail de acesso" className="sm:col-span-4">
                <input
                  id={`${idBase}-sa-email`}
                  data-testid="setup.superadmin.email"
                  type="email"
                  autoComplete="email"
                  disabled={!superadminLiberado}
                  placeholder="admin@seudominio.com.br"
                  value={formSuperadmin.email}
                  onChange={(e) => setFormSuperadmin((p) => ({ ...p, email: e.target.value }))}
                  className={CLASSE_CAMPO}
                />
              </CampoFormulario>

              <div className="sm:col-span-4">
                <CampoSenha
                  id={`${idBase}-sa-senha`}
                  rotulo="Senha inicial"
                  testId="setup.superadmin.senha"
                  finalidade="criacao"
                  compacto
                  disabled={!superadminLiberado}
                  visivel={verSenhaSuperadmin}
                  onAlternar={() => setVerSenhaSuperadmin((v) => !v)}
                  placeholder="Mínimo 12 caracteres"
                  value={formSuperadmin.senha}
                  onChange={(e) => setFormSuperadmin((p) => ({ ...p, senha: e.target.value }))}
                />
              </div>
            </div>
          </div>
        </Panel>

        <div data-testid="setup.diag.painel">
          {diagPainel ? (
            <Notice tone={diagPainel.tom === 'erro' ? 'danger' : diagPainel.tom === 'ok' ? 'destaque' : 'warning'}>
              {diagPainel.texto}
            </Notice>
          ) : (
            <Notice tone={bancoAtivo ? 'destaque' : 'warning'}>
              {bancoAtivo
                ? 'Banco de dados ativo. Preencha o Primeiro Superadmin e clique em Criar Superadmin e encerrar.'
                : 'Conecte e ative o banco para liberar a criação do primeiro Superadmin.'}
            </Notice>
          )}
        </div>

        {/* Barra única no rodapé (Regra F12: botões juntos, principal à esquerda) */}
        <RodapeFixo testId="setup.painel.rodape" posicao="colado">
          <Button
            variant="primary"
            data-testid="setup.btn.banco"
            disabled={concluindo || concluidoOk}
            onClick={() => setSecao('banco')}
          >
            {T.btnConfigurarBanco}
          </Button>
          <Button
            variant="secondary"
            data-testid="setup.btn.smtp"
            disabled={concluindo || concluidoOk}
            onClick={() => setSecao('smtp')}
          >
            {T.btnConfigurarSmtp}
          </Button>
          <Button
            variant={superadminLiberado ? 'primary' : 'secondary'}
            data-testid="setup.btn.concluir"
            disabled={!superadminLiberado || concluindo}
            onClick={() => void aoConcluirSetup()}
          >
            {concluindo ? 'Encerrando…' : T.btnConcluirSetup}
          </Button>
        </RodapeFixo>
      </div>
    </MolduraSetup>
  );
}

/** Resumo horizontal das 4 etapas do preparo do banco do Macuxi FDV (`core.produto + vector`). */
function EtapasBancoResumo({
  etapa1Ok,
  etapa2Ok,
  etapa3Ok,
  etapa4Ok,
}: {
  etapa1Ok: boolean;
  etapa2Ok: boolean;
  etapa3Ok: boolean;
  etapa4Ok: boolean;
}) {
  const etapas = [
    { id: 1, texto: '1. Conectar e testar', feita: etapa1Ok, ativa: !etapa1Ok },
    { id: 2, texto: '2. Criar/preparar banco', feita: etapa2Ok, ativa: etapa1Ok && !etapa2Ok },
    { id: 3, texto: '3. Validar tabelas (core.produto + vector)', feita: etapa3Ok, ativa: etapa2Ok && !etapa3Ok },
    { id: 4, texto: '4. Ativar', feita: etapa4Ok, ativa: etapa3Ok && !etapa4Ok },
  ];

  return (
    <div data-testid="setup.banco.etapas" className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4">
      <span className="text-[11px] font-semibold tracking-[0.04em] text-ink-2 uppercase">
        Preparo do banco em 4 etapas
      </span>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
        {etapas.map((et) => (
          <div
            key={et.id}
            data-testid={`setup.banco.etapa.${et.id}`}
            data-estado={et.feita ? 'feita' : et.ativa ? 'ativa' : 'pendente'}
            className={cx(
              'rounded-md border px-3 py-2 text-[12px]',
              et.feita && 'border-success bg-success-soft font-semibold text-success',
              !et.feita && et.ativa && 'border-accent bg-accent-soft font-semibold text-accent-ink',
              !et.feita && !et.ativa && 'border-line bg-ground text-ink-2',
            )}
          >
            {et.texto}
          </div>
        ))}
      </div>
    </div>
  );
}
