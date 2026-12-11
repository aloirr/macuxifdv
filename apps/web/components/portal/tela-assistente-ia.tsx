'use client';

/**
 * Frente C — `/config › Assistente IA` no Macuxi FDV (ADR 0090, RF-IA-01..05, RN-IA-01..05, RN-IA-07, RN-IA-12).
 *
 * 100% aderente ao Parecer de Enxugamento (UX + Marca + Corretor de Redundâncias):
 * - Zero textos técnicos de bastidores ou frases óbvias de ajuda em cards e campos;
 * - 1 único campo `Chave de API` (mostrando prefixo mascarado atual no placeholder; digitar nova substitui ao salvar);
 * - Lista Claude atualizada com `claude-haiku-5-5` e `claude-sonnet-5-5` + ID customizado;
 * - Sublinhado de aba Azul Noite via `Abas` do `@macuxi/ui/web` (zero cor literal);
 * - Tabela Modelo 1 única com coluna `Situação` unificada (sem coluna vazia `EXCEÇÃO`; selo só na exceção; zero badge verde);
 * - 4 períodos autorizados (`Hoje`, `7 dias`, `Mês atual`, `Mês anterior`);
 * - Botões sempre embaixo e juntos (`RodapeFixo`): aba Provedores com ações + `Atualizar` + `Revogar chave`; aba Consumo com `Gerar resumo executivo do período` + `Atualizar`;
 * - Preservação do botão `Baixar app oficial` no rodapé legal via `AppShell` (`CascaBko`).
 */
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CATALOGO_PROVEDORES_IA,
  type MonitoramentoIaResposta,
  type PainelConfigIaResposta,
  type PeriodoMonitoramentoIa,
  type ProvedorIa,
  type ResumoExecutivoIa,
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

import { mensagemDoErro } from '@/lib/portal-api';
import {
  atualizarEmpresaIa,
  atualizarUsuarioCotaIa,
  calcularPercentualTetoGlobal,
  calcularTetoBrlCents,
  formatarBrlCents,
  formatarDataManausIa,
  formatarInteiroIa,
  formatarMicroUsd,
  formatarPercentualIa,
  formatarSituacaoEmpresaIa,
  formatarSituacaoUsuarioIa,
  formatarTokensCompactos,
  formatarUsdCents,
  formularioDasTravas,
  formularioDoProvedor,
  gerarResumoExecutivoIa,
  lerConfigIa,
  lerMonitoramentoIa,
  montarPayloadSalvarProvedor,
  montarPayloadSalvarTravas,
  obterCatalogoProvedor,
  OPCOES_PERIODO_IA,
  resumoUltimoTesteProvedor,
  revogarChaveIa,
  salvarProvedorIa,
  salvarTravasIa,
  testarProvedorIa,
  TEXTOS_ASSISTENTE_IA as T,
  type FormularioProvedorIa,
  type FormularioTravasIa,
} from '@/lib/portal-assistente-ia';

import { SemAcessoTimeMacuxi, useTimeMacuxi } from './base';
import { BotaoAtualizar } from './botao-atualizar';

export const CHAVE_IA_CONFIG = ['portal', 'ia', 'config'] as const;
export const chaveIaMonitoramento = (periodo: PeriodoMonitoramentoIa, tenantId: string | null) =>
  ['portal', 'ia', 'monitoramento', periodo, tenantId ?? 'todas'] as const;

type AbaIa = 'provedores' | 'consumo';

const ABAS_IA = [
  { id: 'provedores' as const, rotulo: T.abaProvedores, testid: 'ia.aba.provedores' },
  { id: 'consumo' as const, rotulo: T.abaConsumo, testid: 'ia.aba.consumo' },
] as const;

const CLASSE_BOTAO_REVOGAR =
  'inline-flex h-[34px] max-sm:min-h-[44px] max-sm:w-full sm:ml-auto items-center justify-center rounded-md border border-danger bg-danger-soft px-3.5 text-[13px] font-semibold text-danger transition-colors hover:bg-danger hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:border-line disabled:bg-neutral-soft disabled:text-texto-apoio';

const CLASSE_LINK_TABELA =
  'text-[13px] font-semibold text-accent-ink underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

export function TelaAssistenteIa() {
  const pode = useTimeMacuxi();
  const [periodo, setPeriodo] = useState<PeriodoMonitoramentoIa>('mes_atual');
  const [tenantFiltro, setTenantFiltro] = useState<string>('');

  const qConfig = useQuery({
    queryKey: CHAVE_IA_CONFIG,
    queryFn: () => lerConfigIa(true),
    enabled: pode === true,
    retry: false,
  });

  const qMon = useQuery({
    queryKey: chaveIaMonitoramento(periodo, tenantFiltro || null),
    queryFn: () => lerMonitoramentoIa(periodo, tenantFiltro || null, true),
    enabled: pode === true,
    retry: false,
  });

  if (pode === null) return <LoadingBlock label={T.carregando} />;
  if (!pode) return <SemAcessoTimeMacuxi testId="ia.sem-acesso" />;
  return (
    <ConteudoAssistenteIa
      consultaConfig={qConfig}
      consultaMon={qMon}
      periodo={periodo}
      onMudarPeriodo={setPeriodo}
      tenantFiltro={tenantFiltro}
      onMudarTenantFiltro={setTenantFiltro}
    />
  );
}

type ConsultaQuery<D> = {
  data: D | undefined;
  isPending: boolean;
  isFetching?: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => Promise<unknown>;
};

export function ConteudoAssistenteIa({
  consultaConfig,
  consultaMon,
  periodo,
  onMudarPeriodo,
  tenantFiltro,
  onMudarTenantFiltro,
  abaInicial = 'provedores',
}: {
  consultaConfig: ConsultaQuery<PainelConfigIaResposta>;
  consultaMon: ConsultaQuery<MonitoramentoIaResposta>;
  periodo: PeriodoMonitoramentoIa;
  onMudarPeriodo: (p: PeriodoMonitoramentoIa) => void;
  tenantFiltro: string;
  onMudarTenantFiltro: (tenantId: string) => void;
  abaInicial?: AbaIa;
}) {
  const qc = useQueryClient();
  const [aba, setAba] = useState<AbaIa>(abaInicial);

  const dadosConfig = consultaConfig.data;
  const provedorAtivoInicial: ProvedorIa =
    dadosConfig?.provedores.find((p) => p.ativo)?.provedor ?? 'claude';

  const [provedorSel, setProvedorSel] = useState<ProvedorIa>(provedorAtivoInicial);
  const [formProv, setFormProv] = useState<FormularioProvedorIa>(() =>
    formularioDoProvedor(
      dadosConfig?.provedores.find((p) => p.provedor === provedorAtivoInicial),
      provedorAtivoInicial,
    ),
  );
  const [verChave, setVerChave] = useState(false);
  const [formTravas, setFormTravas] = useState<FormularioTravasIa>(() =>
    dadosConfig
      ? formularioDasTravas(dadosConfig.travas)
      : {
          teto_mensal_usd: '500,00',
          cambio_usd_brl: '5,80',
          alerta_percentual: '80',
          pausar_automaticamente_100: true,
          cota_mensal_usuario_padrao: '300',
        },
  );

  const [salvandoProv, setSalvandoProv] = useState(false);
  const [testando, setTestando] = useState(false);
  const [salvandoTravas, setSalvandoTravas] = useState(false);
  const [gerandoResumo, setGerandoResumo] = useState(false);
  const [avisoOk, setAvisoOk] = useState<string | null>(null);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [resumoLocal, setResumoLocal] = useState<ResumoExecutivoIa | null>(null);

  const [modalRevogar, setModalRevogar] = useState(false);
  const [empresaEditando, setEmpresaEditando] = useState<MonitoramentoIaResposta['por_empresa'][number] | null>(null);
  const [usuarioEditando, setUsuarioEditando] = useState<MonitoramentoIaResposta['por_usuario'][number] | null>(null);

  // Sincroniza formulários quando os dados da API chegam ou o provedor selecionado muda
  useEffect(() => {
    if (!dadosConfig) return;
    const resumo = dadosConfig.provedores.find((p) => p.provedor === provedorSel);
    setFormProv(formularioDoProvedor(resumo, provedorSel));
    setFormTravas(formularioDasTravas(dadosConfig.travas));
  }, [dadosConfig, provedorSel]);

  if (consultaConfig.isPending) return <LoadingBlock label={T.carregando} />;
  if (consultaConfig.isError) {
    return <ErrorBlock message={mensagemDoErro(consultaConfig.error)} onRetry={() => void consultaConfig.refetch()} />;
  }
  if (!dadosConfig) return null;

  const resumoSel = dadosConfig.provedores.find((p) => p.provedor === provedorSel);
  const catSel = obterCatalogoProvedor(provedorSel);

  const travasParsed = montarPayloadSalvarTravas(formTravas);
  const tetoBrlCents = travasParsed.ok
    ? calcularTetoBrlCents(travasParsed.dados.teto_mensal_usd_cents, travasParsed.dados.cambio_usd_brl_milesimos)
    : calcularTetoBrlCents(dadosConfig.travas.teto_mensal_usd_cents, dadosConfig.travas.cambio_usd_brl_milesimos);

  const gastoMicro = dadosConfig.travas.gasto_mes_micro_usd;
  const pctTeto = calcularPercentualTetoGlobal(gastoMicro, dadosConfig.travas.teto_mensal_usd_cents);
  const alertaPct = dadosConfig.travas.alerta_percentual;

  const selecionarProvedor = (codigo: ProvedorIa) => {
    setProvedorSel(codigo);
    setVerChave(false);
    setErroAcao(null);
    setAvisoOk(null);
    const resumo = dadosConfig.provedores.find((p) => p.provedor === codigo);
    setFormProv(formularioDoProvedor(resumo, codigo));
  };

  const aoSalvarProvedor = async () => {
    setErroAcao(null);
    setAvisoOk(null);
    const montado = montarPayloadSalvarProvedor(formProv);
    if (!montado.ok) {
      setErroAcao(montado.erro);
      return;
    }
    setSalvandoProv(true);
    try {
      const resp = await salvarProvedorIa(montado.dados);
      setFormProv((prev) => ({ ...prev, chave_api: '' }));
      setAvisoOk(
        `${catSel.nome} salvo (${resp.modelo_customizado_id || resp.modelo_padrao}${resp.ativo ? ' · ativo' : ''}).`,
      );
      await qc.invalidateQueries({ queryKey: CHAVE_IA_CONFIG });
    } catch (e) {
      setErroAcao(mensagemDoErro(e));
    } finally {
      setSalvandoProv(false);
    }
  };

  const aoTestarConexao = async () => {
    setErroAcao(null);
    setAvisoOk(null);
    setTestando(true);
    try {
      const modeloTeste = formProv.modelo_customizado_id.trim() || formProv.modelo_padrao;
      const resp = await testarProvedorIa(provedorSel, modeloTeste);
      if (resp.ok) {
        setAvisoOk(`${catSel.nome} respondeu em ${resp.latencia_ms} ms (${resp.modelo_testado}).`);
      } else {
        setErroAcao(`${catSel.nome}: ${resp.mensagem}`);
      }
      await qc.invalidateQueries({ queryKey: CHAVE_IA_CONFIG });
    } catch (e) {
      setErroAcao(mensagemDoErro(e));
    } finally {
      setTestando(false);
    }
  };

  const aoSalvarTravas = async () => {
    setErroAcao(null);
    setAvisoOk(null);
    const montado = montarPayloadSalvarTravas(formTravas);
    if (!montado.ok) {
      setErroAcao(montado.erro);
      return;
    }
    setSalvandoTravas(true);
    try {
      await salvarTravasIa(montado.dados);
      setAvisoOk('Travas financeiras atualizadas.');
      await qc.invalidateQueries({ queryKey: CHAVE_IA_CONFIG });
    } catch (e) {
      setErroAcao(mensagemDoErro(e));
    } finally {
      setSalvandoTravas(false);
    }
  };

  const aoGerarResumo = async () => {
    setErroAcao(null);
    setAvisoOk(null);
    setGerandoResumo(true);
    try {
      const salvo = await gerarResumoExecutivoIa(periodo, tenantFiltro || null);
      setResumoLocal(salvo);
      setAvisoOk('Resumo executivo gerado.');
      await qc.invalidateQueries({ queryKey: ['portal', 'ia', 'monitoramento'] });
    } catch (e) {
      setErroAcao(mensagemDoErro(e));
    } finally {
      setGerandoResumo(false);
    }
  };

  const placeholderChave = resumoSel?.chave_prefixo
    ? `Atual: ${resumoSel.chave_prefixo}`
    : catSel.placeholderChave;

  const mon = consultaMon.data;
  const resumoExibido = resumoLocal ?? mon?.ultimo_resumo_executivo ?? null;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-5">
      <PageHeader title={T.titulo} />

      <Abas
        idBase="assistente-ia"
        rotulo="Seções do Assistente IA"
        abas={ABAS_IA}
        valor={aba}
        onChange={(nova) => {
          setAba(nova);
          setErroAcao(null);
          setAvisoOk(null);
        }}
        testid="ia.abas"
      />

      {avisoOk && <Notice tone="destaque">{avisoOk}</Notice>}
      {erroAcao && <Notice tone="danger">{erroAcao}</Notice>}

      <PainelAba idBase="assistente-ia" id="provedores" ativo={aba === 'provedores'}>
        <div className="flex flex-col gap-4">
          {/* 3 cards de provedores lado a lado em largura total (MENOS É MAIS) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="ia.provedores.cards">
            {CATALOGO_PROVEDORES_IA.map((cat) => {
              const resumo = dadosConfig.provedores.find((p) => p.provedor === cat.codigo);
              const selecionado = provedorSel === cat.codigo;
              const ativo = Boolean(resumo?.ativo);
              const teste = resumo ? resumoUltimoTesteProvedor(resumo) : { texto: 'Não testado', falha: false };

              return (
                <button
                  key={cat.codigo}
                  type="button"
                  data-testid={`ia.provedor.card.${cat.codigo}`}
                  aria-pressed={selecionado}
                  onClick={() => selecionarProvedor(cat.codigo)}
                  className={cx(
                    'flex flex-col items-start gap-1.5 rounded-lg border px-4 py-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                    selecionado
                      ? 'border-accent bg-accent-soft'
                      : 'border-line bg-surface hover:border-accent',
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-[15px] font-bold text-ink">
                      {cat.nome} · {cat.empresa}
                    </span>
                    {ativo && (
                      <span
                        data-testid={`ia.provedor.ativo.${cat.codigo}`}
                        className="text-[12px] font-semibold text-accent-ink"
                      >
                        Ativo
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[12px] text-ink-2">
                    {resumo?.chave_prefixo ?? 'Sem chave'}
                  </span>
                  <div className="flex items-center gap-2 text-[12px] text-ink-2">
                    <span>Último teste: {teste.texto}</span>
                    {teste.falha && <Badge tone="danger">Falha</Badge>}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Formulário do provedor selecionado (12 colunas, 1 único campo Chave de API) */}
          <Panel title={`${T.tituloConfigProvedor} · ${catSel.nome}`}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12" data-testid="ia.provedor.formulario">
              <div className="sm:col-span-6">
                <CampoSenha
                  id="ia-chave-api"
                  rotulo="Chave de API"
                  required={!resumoSel?.chave_prefixo}
                  visivel={verChave}
                  onAlternar={() => setVerChave((v) => !v)}
                  value={formProv.chave_api}
                  onChange={(e) => setFormProv((prev) => ({ ...prev, chave_api: e.target.value }))}
                  placeholder={placeholderChave}
                  testId="ia.campo.chave-api"
                />
              </div>

              <CampoFormulario rotulo="Modelo padrão" className="sm:col-span-3">
                <select
                  data-testid="ia.campo.modelo-padrao"
                  value={formProv.modelo_padrao}
                  onChange={(e) => setFormProv((prev) => ({ ...prev, modelo_padrao: e.target.value }))}
                  className={CLASSE_CAMPO}
                >
                  {catSel.modelosOficiais.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </CampoFormulario>

              <CampoFormulario rotulo="Modelo complexo" className="sm:col-span-3">
                <select
                  data-testid="ia.campo.modelo-complexo"
                  value={formProv.modelo_complexo}
                  onChange={(e) => setFormProv((prev) => ({ ...prev, modelo_complexo: e.target.value }))}
                  className={CLASSE_CAMPO}
                >
                  {catSel.modelosOficiais.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </CampoFormulario>

              <CampoFormulario rotulo="ID de modelo customizado" opcional className="sm:col-span-6">
                <input
                  data-testid="ia.campo.modelo-customizado"
                  type="text"
                  value={formProv.modelo_customizado_id}
                  onChange={(e) => setFormProv((prev) => ({ ...prev, modelo_customizado_id: e.target.value }))}
                  placeholder={catSel.modeloPadraoSugerido}
                  autoComplete="off"
                  className={cx(CLASSE_CAMPO, 'font-mono text-[13px]')}
                />
              </CampoFormulario>

              <div className="flex items-end sm:col-span-6">
                <label className="flex min-h-[38px] cursor-pointer items-center gap-2 text-[13px] font-medium text-ink">
                  <input
                    type="checkbox"
                    data-testid="ia.campo.definir-ativo"
                    checked={formProv.definir_como_ativo}
                    onChange={(e) => setFormProv((prev) => ({ ...prev, definir_como_ativo: e.target.checked }))}
                    className="h-4 w-4 accent-accent"
                  />
                  <span>Definir {catSel.nome} como provedor ativo</span>
                </label>
              </div>
            </div>
          </Panel>

          {/* Travas financeiras globais (12 colunas, sem textos de ajuda óbvios) */}
          <Panel
            title={T.tituloTravas}
            aside={
              <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink tabular-nums" data-testid="ia.travas.consumo">
                <span>
                  {formatarMicroUsd(gastoMicro)} / {formatarUsdCents(dadosConfig.travas.teto_mensal_usd_cents)} (
                  {formatarPercentualIa(pctTeto)})
                </span>
                {pctTeto >= 100 ? (
                  <Badge tone="danger">Teto atingido</Badge>
                ) : pctTeto >= alertaPct ? (
                  <Badge tone="warning">Alerta {alertaPct}%</Badge>
                ) : null}
              </div>
            }
          >
            <div className="flex flex-col gap-3">
              <Bar
                pct={Math.min(100, pctTeto)}
                colorClass={pctTeto >= 100 ? 'bg-danger' : pctTeto >= alertaPct ? 'bg-warning' : 'bg-accent'}
                min={60}
              />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12" data-testid="ia.travas.formulario">
                <CampoFormulario rotulo="Teto mensal global (US$)" className="sm:col-span-3">
                  <input
                    data-testid="ia.campo.teto-usd"
                    type="text"
                    inputMode="decimal"
                    value={formTravas.teto_mensal_usd}
                    onChange={(e) => setFormTravas((prev) => ({ ...prev, teto_mensal_usd: e.target.value }))}
                    className={cx(CLASSE_CAMPO, 'tabular-nums')}
                  />
                  <span data-testid="ia.travas.equivalente-brl" className="mt-1 text-[12px] font-medium text-ink-2 tabular-nums">
                    {formatarBrlCents(tetoBrlCents)}
                  </span>
                </CampoFormulario>

                <CampoFormulario rotulo="Câmbio (R$ / US$)" className="sm:col-span-2">
                  <input
                    data-testid="ia.campo.cambio"
                    type="text"
                    inputMode="decimal"
                    value={formTravas.cambio_usd_brl}
                    onChange={(e) => setFormTravas((prev) => ({ ...prev, cambio_usd_brl: e.target.value }))}
                    className={cx(CLASSE_CAMPO, 'tabular-nums')}
                  />
                </CampoFormulario>

                <CampoFormulario rotulo="Alerta (%)" className="sm:col-span-2">
                  <input
                    data-testid="ia.campo.alerta-pct"
                    type="number"
                    min={50}
                    max={99}
                    value={formTravas.alerta_percentual}
                    onChange={(e) => setFormTravas((prev) => ({ ...prev, alerta_percentual: e.target.value }))}
                    className={cx(CLASSE_CAMPO, 'tabular-nums')}
                  />
                </CampoFormulario>

                <CampoFormulario rotulo="Cota mensal por usuário" className="sm:col-span-2">
                  <input
                    data-testid="ia.campo.cota-usuario"
                    type="number"
                    min={10}
                    max={50000}
                    value={formTravas.cota_mensal_usuario_padrao}
                    onChange={(e) => setFormTravas((prev) => ({ ...prev, cota_mensal_usuario_padrao: e.target.value }))}
                    className={cx(CLASSE_CAMPO, 'tabular-nums')}
                  />
                </CampoFormulario>

                <div className="flex items-end sm:col-span-3">
                  <label className="flex min-h-[38px] cursor-pointer items-center gap-2 text-[13px] font-medium text-ink">
                    <input
                      type="checkbox"
                      data-testid="ia.campo.pausar-100"
                      checked={formTravas.pausar_automaticamente_100}
                      onChange={(e) =>
                        setFormTravas((prev) => ({ ...prev, pausar_automaticamente_100: e.target.checked }))
                      }
                      className="h-4 w-4 accent-accent"
                    />
                    <span>Pausar aos 100%</span>
                  </label>
                </div>
              </div>
            </div>
          </Panel>
        </div>
      </PainelAba>

      <PainelAba idBase="assistente-ia" id="consumo" ativo={aba === 'consumo'}>
        <SecaoConsumoPesquisas
          consultaMon={consultaMon}
          periodo={periodo}
          onMudarPeriodo={onMudarPeriodo}
          tenantFiltro={tenantFiltro}
          onMudarTenantFiltro={onMudarTenantFiltro}
          alertaPct={alertaPct}
          resumoExibido={resumoExibido}
          onEditarEmpresa={setEmpresaEditando}
          onEditarUsuario={setUsuarioEditando}
        />
      </PainelAba>

      {aba === 'provedores' ? (
        <RodapeFixo>
          <Button
            variant="primary"
            data-testid="ia.btn.salvar-provedor"
            disabled={salvandoProv || testando}
            onClick={() => void aoSalvarProvedor()}
            className="max-sm:w-full"
          >
            {salvandoProv ? 'Salvando…' : T.btnSalvarProvedor}
          </Button>
          <Button
            variant="secondary"
            data-testid="ia.btn.testar"
            disabled={testando || salvandoProv || !resumoSel?.chave_configurada}
            onClick={() => void aoTestarConexao()}
            className="max-sm:w-full"
          >
            {testando ? 'Testando…' : T.btnTestarConexao}
          </Button>
          <Button
            variant="secondary"
            data-testid="ia.btn.salvar-travas"
            disabled={salvandoTravas}
            onClick={() => void aoSalvarTravas()}
            className="max-sm:w-full"
          >
            {salvandoTravas ? 'Salvando…' : T.btnSalvarTravas}
          </Button>
          <BotaoAtualizar
            testId="ia.btn.atualizar"
            atualizando={Boolean(consultaConfig.isFetching)}
            aoAtualizar={() => consultaConfig.refetch()}
          />
          <button
            type="button"
            data-testid="ia.btn.revogar"
            disabled={!resumoSel?.chave_configurada || salvandoProv}
            onClick={() => setModalRevogar(true)}
            className={CLASSE_BOTAO_REVOGAR}
          >
            {T.btnRevogarChave}
          </button>
        </RodapeFixo>
      ) : (
        <RodapeFixo>
          <Button
            variant="primary"
            data-testid="ia.btn.gerar-resumo"
            disabled={gerandoResumo || consultaMon.isPending}
            onClick={() => void aoGerarResumo()}
            className="max-sm:w-full"
          >
            {gerandoResumo ? 'Gerando…' : T.btnGerarResumo}
          </Button>
          <BotaoAtualizar
            testId="ia.btn.atualizar"
            atualizando={Boolean(consultaMon.isFetching || consultaConfig.isFetching)}
            aoAtualizar={async () => {
              await Promise.all([consultaMon.refetch(), consultaConfig.refetch()]);
            }}
          />
        </RodapeFixo>
      )}

      {modalRevogar && (
        <ModalRevogarChaveIa
          provedor={provedorSel}
          nomeProvedor={catSel.nome}
          onClose={() => setModalRevogar(false)}
          onConfirmar={async (senha) => {
            await revogarChaveIa(provedorSel, senha);
            setModalRevogar(false);
            setAvisoOk(`Chave de ${catSel.nome} revogada.`);
            await qc.invalidateQueries({ queryKey: CHAVE_IA_CONFIG });
          }}
        />
      )}

      {empresaEditando && (
        <ModalConfigurarEmpresaIa
          empresa={empresaEditando}
          onClose={() => setEmpresaEditando(null)}
          onSalvar={async (dados) => {
            await atualizarEmpresaIa(empresaEditando.tenant_id, dados);
            setEmpresaEditando(null);
            setAvisoOk(`Configuração de ${empresaEditando.empresa_nome} atualizada.`);
            await qc.invalidateQueries({ queryKey: ['portal', 'ia', 'monitoramento'] });
          }}
        />
      )}

      {usuarioEditando && (
        <ModalCotaUsuarioIa
          usuario={usuarioEditando}
          onClose={() => setUsuarioEditando(null)}
          onSalvar={async (dados) => {
            await atualizarUsuarioCotaIa(usuarioEditando.tenant_id, usuarioEditando.usuario_id, dados);
            setUsuarioEditando(null);
            setAvisoOk(`Cota de ${usuarioEditando.usuario_nome} atualizada.`);
            await qc.invalidateQueries({ queryKey: ['portal', 'ia', 'monitoramento'] });
          }}
        />
      )}
    </div>
  );
}

/** Aba Consumo e Pesquisas: 4 períodos autorizados, 6 KPIs, 2 Tabelas Modelo 1 (Situação unificada), Pesquisas LGPD e Resumo executivo. */
function SecaoConsumoPesquisas({
  consultaMon,
  periodo,
  onMudarPeriodo,
  tenantFiltro,
  onMudarTenantFiltro,
  alertaPct,
  resumoExibido,
  onEditarEmpresa,
  onEditarUsuario,
}: {
  consultaMon: ConsultaQuery<MonitoramentoIaResposta>;
  periodo: PeriodoMonitoramentoIa;
  onMudarPeriodo: (p: PeriodoMonitoramentoIa) => void;
  tenantFiltro: string;
  onMudarTenantFiltro: (tenantId: string) => void;
  alertaPct: number;
  resumoExibido: ResumoExecutivoIa | null;
  onEditarEmpresa: (e: MonitoramentoIaResposta['por_empresa'][number]) => void;
  onEditarUsuario: (u: MonitoramentoIaResposta['por_usuario'][number]) => void;
}) {
  if (consultaMon.isPending) return <LoadingBlock label={T.carregando} />;
  if (consultaMon.isError) {
    return <ErrorBlock message={mensagemDoErro(consultaMon.error)} onRetry={() => void consultaMon.refetch()} />;
  }
  const mon = consultaMon.data;
  if (!mon) return null;

  const empresasOrdenadas = [...mon.por_empresa].sort((a, b) => a.empresa_nome.localeCompare(b.empresa_nome, 'pt-BR'));
  const usuariosOrdenados = [...mon.por_usuario].sort((a, b) => a.usuario_nome.localeCompare(b.usuario_nome, 'pt-BR'));

  return (
    <div className="flex flex-col gap-4">
      {/* Filtros: somente os 4 períodos autorizados + filtro opcional de empresa */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-12" data-testid="ia.consumo.filtros">
        <label className="flex min-w-0 flex-col gap-1 text-[12px] font-semibold text-accent-ink sm:col-span-4">
          <span>Período</span>
          <select
            data-testid="ia.filtro.periodo"
            value={periodo}
            onChange={(e) => onMudarPeriodo(e.target.value as PeriodoMonitoramentoIa)}
            className={CLASSE_CAMPO}
          >
            {OPCOES_PERIODO_IA.map((op) => (
              <option key={op.valor} value={op.valor}>
                {op.rotulo}
              </option>
            ))}
          </select>
        </label>

        <label className="flex min-w-0 flex-col gap-1 text-[12px] font-semibold text-accent-ink sm:col-span-8">
          <span>Empresa</span>
          <select
            data-testid="ia.filtro.empresa"
            value={tenantFiltro}
            onChange={(e) => onMudarTenantFiltro(e.target.value)}
            className={CLASSE_CAMPO}
          >
            <option value="">Todas as empresas</option>
            {empresasOrdenadas.map((emp) => (
              <option key={emp.tenant_id} value={emp.tenant_id}>
                {emp.empresa_nome}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* 6 KPIs em largura total (MENOS É MAIS) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6" data-testid="ia.consumo.kpis">
        <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface px-4 py-3.5" data-testid="ia.kpi.orcamentos">
          <span className="text-[11px] font-bold tracking-[0.06em] text-ink-2 uppercase">Orçamentos</span>
          <span className="text-[20px] leading-snug font-bold text-ink tabular-nums">
            {formatarInteiroIa(mon.kpis.orcamentos_gerados)}
          </span>
        </div>

        <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface px-4 py-3.5" data-testid="ia.kpi.empresas">
          <span className="text-[11px] font-bold tracking-[0.06em] text-ink-2 uppercase">Empresas ativas</span>
          <span className="text-[20px] leading-snug font-bold text-ink tabular-nums">
            {formatarInteiroIa(mon.kpis.empresas_ativas)}
          </span>
        </div>

        <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface px-4 py-3.5" data-testid="ia.kpi.usuarios">
          <span className="text-[11px] font-bold tracking-[0.06em] text-ink-2 uppercase">Usuários ativos</span>
          <span className="text-[20px] leading-snug font-bold text-ink tabular-nums">
            {formatarInteiroIa(mon.kpis.usuarios_ativos)}
          </span>
        </div>

        <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface px-4 py-3.5" data-testid="ia.kpi.tokens">
          <span className="text-[11px] font-bold tracking-[0.06em] text-ink-2 uppercase">Tokens</span>
          <span className="text-[16px] leading-snug font-bold text-ink tabular-nums">
            {formatarTokensCompactos(mon.kpis.tokens_entrada + mon.kpis.tokens_saida)}
          </span>
          <span className="text-[12px] text-ink-2 tabular-nums">
            Cache: {formatarTokensCompactos(mon.kpis.tokens_cache_leitura)}
          </span>
        </div>

        <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface px-4 py-3.5" data-testid="ia.kpi.custo">
          <span className="text-[11px] font-bold tracking-[0.06em] text-ink-2 uppercase">Custo estimado</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[18px] leading-snug font-bold text-ink tabular-nums">
              {formatarUsdCents(mon.kpis.custo_estimado_usd_cents)}
            </span>
            {mon.kpis.percentual_teto_global >= 100 ? (
              <Badge tone="danger">100%</Badge>
            ) : mon.kpis.percentual_teto_global >= alertaPct ? (
              <Badge tone="warning">{formatarPercentualIa(mon.kpis.percentual_teto_global)}</Badge>
            ) : null}
          </div>
          <span className="text-[12px] text-ink-2 tabular-nums">
            {formatarBrlCents(mon.kpis.custo_estimado_brl_cents)} · {formatarPercentualIa(mon.kpis.percentual_teto_global)}
          </span>
        </div>

        <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface px-4 py-3.5" data-testid="ia.kpi.conversao">
          <span className="text-[11px] font-bold tracking-[0.06em] text-ink-2 uppercase">Conversão</span>
          <span className="text-[20px] leading-snug font-bold text-ink tabular-nums">
            {formatarPercentualIa(mon.kpis.taxa_conversao_pct)}
          </span>
        </div>
      </div>

      {/* Tabela Modelo 1: Consumo por empresa (coluna Situação unificada; sem coluna EXCEÇÃO) */}
      <Panel title={T.tituloPorEmpresa}>
        <TableScroll minWidth={780}>
          <table className="w-full border-collapse text-[13px]" data-testid="ia.tabela.empresas">
            <thead>
              <tr>
                <th className={th}>Empresa</th>
                <th className={th}>Situação</th>
                <th className={thNum}>Orçamentos</th>
                <th className={thNum}>Usuários</th>
                <th className={thNum}>Cota empresa</th>
                <th className={thNum}>Cota/usuário</th>
                <th className={thNum}>Custo</th>
                <th className={thNum}>Conversão</th>
                <th className={th}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {empresasOrdenadas.length === 0 ? (
                <tr>
                  <td colSpan={9} className={cx(td, 'text-ink-2')}>
                    Nenhuma empresa registrada no período.
                  </td>
                </tr>
              ) : (
                empresasOrdenadas.map((emp) => {
                  const sit = formatarSituacaoEmpresaIa(emp, alertaPct);
                  return (
                    <tr key={emp.tenant_id}>
                      <td className={cx(td, 'font-medium text-ink')}>{emp.empresa_nome}</td>
                      <td className={td}>
                        {sit.tom ? <Badge tone={sit.tom}>{sit.rotulo}</Badge> : <span className="text-ink">{sit.rotulo}</span>}
                      </td>
                      <td className={tdNum}>{formatarInteiroIa(emp.orcamentos_gerados)}</td>
                      <td className={tdNum}>{formatarInteiroIa(emp.usuarios_ativos)}</td>
                      <td className={tdNum}>
                        {emp.cota_mensal_empresa !== null ? formatarInteiroIa(emp.cota_mensal_empresa) : 'Livre'}
                      </td>
                      <td className={tdNum}>{formatarInteiroIa(emp.cota_mensal_usuario_padrao)}</td>
                      <td className={tdNum}>{formatarUsdCents(emp.custo_estimado_usd_cents)}</td>
                      <td className={tdNum}>{formatarPercentualIa(emp.taxa_conversao_pct)}</td>
                      <td className={td}>
                        <button
                          type="button"
                          data-testid={`ia.empresa.configurar.${emp.tenant_id}`}
                          onClick={() => onEditarEmpresa(emp)}
                          className={CLASSE_LINK_TABELA}
                        >
                          Configurar
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </TableScroll>
      </Panel>

      {/* Tabela Modelo 1: Consumo por usuário (coluna Situação unificada; selo só na exceção) */}
      <Panel title={T.tituloPorUsuario}>
        <TableScroll minWidth={760}>
          <table className="w-full border-collapse text-[13px]" data-testid="ia.tabela.usuarios">
            <thead>
              <tr>
                <th className={th}>Usuário</th>
                <th className={th}>Empresa</th>
                <th className={th}>Perfil</th>
                <th className={th}>Canal</th>
                <th className={thNum}>Uso / Cota</th>
                <th className={thNum}>Conversão</th>
                <th className={th}>Situação</th>
                <th className={th}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {usuariosOrdenados.length === 0 ? (
                <tr>
                  <td colSpan={8} className={cx(td, 'text-ink-2')}>
                    Nenhum uso registrado no período.
                  </td>
                </tr>
              ) : (
                usuariosOrdenados.map((u) => {
                  const sit = formatarSituacaoUsuarioIa(u, alertaPct);
                  return (
                    <tr key={`${u.tenant_id}:${u.usuario_id}`}>
                      <td className={cx(td, 'font-medium text-ink')}>{u.usuario_nome}</td>
                      <td className={td}>{u.empresa_nome}</td>
                      <td className={td}>{u.perfil_rotulo}</td>
                      <td className={td}>{u.canal_predominante === 'voz' ? 'Voz' : 'Texto'}</td>
                      <td className={tdNum}>
                        {formatarInteiroIa(u.uso_periodo)} / {formatarInteiroIa(u.cota_mensal)}
                      </td>
                      <td className={tdNum}>{formatarPercentualIa(u.taxa_conversao_pct)}</td>
                      <td className={td}>
                        {sit.tom ? <Badge tone={sit.tom}>{sit.rotulo}</Badge> : <span className="text-ink">{sit.rotulo}</span>}
                      </td>
                      <td className={td}>
                        <button
                          type="button"
                          data-testid={`ia.usuario.cota.${u.usuario_id}`}
                          onClick={() => onEditarUsuario(u)}
                          className={CLASSE_LINK_TABELA}
                        >
                          Cota
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </TableScroll>
      </Panel>

      {/* Pesquisas e intenções (3 colunas lado a lado em largura total; sem subtítulos internos) */}
      <Panel title={T.tituloPesquisas}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3" data-testid="ia.pesquisas.grade">
          <div className="flex flex-col gap-2">
            <h3 className="m-0 text-[13px] font-bold text-accent-ink">Intenções</h3>
            {mon.pesquisas_lgpd.intencoes.length === 0 ? (
              <span className="text-[13px] text-ink-2">Sem registros no período.</span>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px]">
                {mon.pesquisas_lgpd.intencoes.map((item) => (
                  <li key={item.codigo} className="flex items-center justify-between gap-2 border-b border-line pb-1">
                    <span className="text-ink">{item.rotulo}</span>
                    <span className="text-ink-2 tabular-nums">
                      {formatarInteiroIa(item.quantidade)} ({formatarPercentualIa(item.participacao_pct)})
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <h3 className="m-0 text-[13px] font-bold text-accent-ink">Termos técnicos</h3>
            {mon.pesquisas_lgpd.termos_tecnicos.length === 0 ? (
              <span className="text-[13px] text-ink-2">Sem registros no período.</span>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px]">
                {mon.pesquisas_lgpd.termos_tecnicos.map((item) => (
                  <li key={item.termo} className="flex items-center justify-between gap-2 border-b border-line pb-1">
                    <span className="font-mono text-[12px] text-ink">{item.termo}</span>
                    <span className="text-ink-2 tabular-nums">{formatarInteiroIa(item.ocorrencias)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <h3 className="m-0 text-[13px] font-bold text-accent-ink">Motivos de atrito</h3>
            {mon.pesquisas_lgpd.motivos_atrito.length === 0 ? (
              <span className="text-[13px] text-ink-2">Sem atritos no período.</span>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px]">
                {mon.pesquisas_lgpd.motivos_atrito.map((item) => (
                  <li key={item.codigo} className="flex items-center justify-between gap-2 border-b border-line pb-1">
                    <span className="text-ink">{item.rotulo}</span>
                    <span className="text-ink-2 tabular-nums">{formatarInteiroIa(item.ocorrencias)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Panel>

      {resumoExibido && (
        <Panel
          title={T.tituloResumo}
          aside={
            <span className="text-[12px] text-ink-2">
              {obterCatalogoProvedor(resumoExibido.provedor).nome} · {resumoExibido.modelo} ·{' '}
              {formatarDataManausIa(resumoExibido.created_at)} (Manaus)
            </span>
          }
        >
          <div data-testid="ia.resumo.conteudo" className="whitespace-pre-line text-[13px] leading-relaxed text-ink">
            {resumoExibido.resumo_markdown}
          </div>
        </Panel>
      )}
    </div>
  );
}

/** Modal de revogação de chave de provedor (exige senha do super-admin). */
export function ModalRevogarChaveIa({
  provedor,
  nomeProvedor,
  onClose,
  onConfirmar,
}: {
  provedor: ProvedorIa;
  nomeProvedor: string;
  onClose: () => void;
  onConfirmar: (senha: string) => Promise<void>;
}) {
  const [senha, setSenha] = useState('');
  const [verSenha, setVerSenha] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const confirmar = async () => {
    setErro(null);
    if (!senha.trim()) {
      setErro('Informe sua senha atual.');
      return;
    }
    setEnviando(true);
    try {
      await onConfirmar(senha);
    } catch (e) {
      setErro(mensagemDoErro(e));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog
      open
      title={`Revogar chave · ${nomeProvedor}`}
      onClose={onClose}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button
            variant="danger"
            data-testid={`ia.modal.revogar.confirmar.${provedor}`}
            disabled={enviando}
            onClick={() => void confirmar()}
            className="max-sm:w-full"
          >
            {enviando ? 'Revogando…' : 'Confirmar revogação'}
          </Button>
          <Button variant="secondary" data-testid="ia.modal.revogar.cancelar" disabled={enviando} onClick={onClose} className="max-sm:w-full">
            Cancelar
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {erro && <Notice tone="danger">{erro}</Notice>}
        <CampoSenha
          id="ia-revogar-senha"
          rotulo="Senha atual"
          required
          visivel={verSenha}
          onAlternar={() => setVerSenha((v) => !v)}
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          testId="ia.modal.revogar.senha"
        />
      </div>
    </Dialog>
  );
}

/** Modal de configuração individual de empresa (habilitar/desligar + cotas + motivo da pausa). */
export function ModalConfigurarEmpresaIa({
  empresa,
  onClose,
  onSalvar,
}: {
  empresa: MonitoramentoIaResposta['por_empresa'][number];
  onClose: () => void;
  onSalvar: (dados: {
    habilitado: boolean;
    cota_mensal_empresa: number | null;
    cota_mensal_usuario_padrao: number | null;
    motivo_pausa: string | null;
  }) => Promise<void>;
}) {
  const [habilitado, setHabilitado] = useState(empresa.habilitado);
  const [cotaEmpresa, setCotaEmpresa] = useState(
    empresa.cota_mensal_empresa !== null ? String(empresa.cota_mensal_empresa) : '',
  );
  const [cotaUsuario, setCotaUsuario] = useState(String(empresa.cota_mensal_usuario_padrao));
  const [motivoPausa, setMotivoPausa] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const salvar = async () => {
    setErro(null);
    const ce = cotaEmpresa.trim() ? Number.parseInt(cotaEmpresa.trim(), 10) : null;
    const cu = cotaUsuario.trim() ? Number.parseInt(cotaUsuario.trim(), 10) : null;
    if (ce !== null && (!Number.isFinite(ce) || ce < 10)) {
      setErro('Cota mensal da empresa deve ser vazia ou no mínimo 10.');
      return;
    }
    if (cu !== null && (!Number.isFinite(cu) || cu < 10)) {
      setErro('Cota por usuário deve ser no mínimo 10.');
      return;
    }
    setEnviando(true);
    try {
      await onSalvar({
        habilitado,
        cota_mensal_empresa: ce,
        cota_mensal_usuario_padrao: cu,
        motivo_pausa: motivoPausa.trim() || null,
      });
    } catch (e) {
      setErro(mensagemDoErro(e));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog
      open
      title={empresa.empresa_nome}
      onClose={onClose}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button variant="primary" data-testid="ia.modal.empresa.salvar" disabled={enviando} onClick={() => void salvar()} className="max-sm:w-full">
            {enviando ? 'Salvando…' : 'Salvar'}
          </Button>
          <Button variant="secondary" data-testid="ia.modal.empresa.cancelar" disabled={enviando} onClick={onClose} className="max-sm:w-full">
            Cancelar
          </Button>
        </div>
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
        {erro && (
          <div className="sm:col-span-12">
            <Notice tone="danger">{erro}</Notice>
          </div>
        )}

        <div className="sm:col-span-12">
          <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-ink">
            <input
              type="checkbox"
              data-testid="ia.modal.empresa.habilitado"
              checked={habilitado}
              onChange={(e) => setHabilitado(e.target.checked)}
              className="h-4 w-4 accent-accent"
            />
            <span>Assistente IA habilitado para esta empresa</span>
          </label>
        </div>

        <CampoFormulario rotulo="Cota mensal da empresa" opcional className="sm:col-span-6">
          <input
            data-testid="ia.modal.empresa.cota-empresa"
            type="number"
            min={10}
            max={500000}
            value={cotaEmpresa}
            onChange={(e) => setCotaEmpresa(e.target.value)}
            placeholder="Livre"
            className={cx(CLASSE_CAMPO, 'tabular-nums')}
          />
        </CampoFormulario>

        <CampoFormulario rotulo="Cota mensal por usuário" className="sm:col-span-6">
          <input
            data-testid="ia.modal.empresa.cota-usuario"
            type="number"
            min={10}
            max={50000}
            value={cotaUsuario}
            onChange={(e) => setCotaUsuario(e.target.value)}
            className={cx(CLASSE_CAMPO, 'tabular-nums')}
          />
        </CampoFormulario>

        <CampoFormulario rotulo="Motivo da pausa" opcional className="sm:col-span-12">
          <input
            data-testid="ia.modal.empresa.motivo"
            type="text"
            maxLength={300}
            value={motivoPausa}
            onChange={(e) => setMotivoPausa(e.target.value)}
            className={CLASSE_CAMPO}
          />
        </CampoFormulario>
      </div>
    </Dialog>
  );
}

/** Modal de exceção individual de cota de usuário. */
export function ModalCotaUsuarioIa({
  usuario,
  onClose,
  onSalvar,
}: {
  usuario: MonitoramentoIaResposta['por_usuario'][number];
  onClose: () => void;
  onSalvar: (dados: { cota_mensal: number; bloqueado: boolean }) => Promise<void>;
}) {
  const [cota, setCota] = useState(String(usuario.cota_mensal));
  const [bloqueado, setBloqueado] = useState(usuario.excecao === 'bloqueado');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const salvar = async () => {
    setErro(null);
    const n = Number.parseInt(cota.trim(), 10);
    if (!Number.isFinite(n) || n < 0 || n > 50_000) {
      setErro('Informe uma cota mensal entre 0 e 50.000.');
      return;
    }
    setEnviando(true);
    try {
      await onSalvar({ cota_mensal: n, bloqueado });
    } catch (e) {
      setErro(mensagemDoErro(e));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog
      open
      title={usuario.usuario_nome}
      subtitle={usuario.empresa_nome}
      onClose={onClose}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button variant="primary" data-testid="ia.modal.usuario.salvar" disabled={enviando} onClick={() => void salvar()} className="max-sm:w-full">
            {enviando ? 'Salvando…' : 'Salvar'}
          </Button>
          <Button variant="secondary" data-testid="ia.modal.usuario.cancelar" disabled={enviando} onClick={onClose} className="max-sm:w-full">
            Cancelar
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {erro && <Notice tone="danger">{erro}</Notice>}
        <CampoFormulario rotulo="Cota mensal do usuário">
          <input
            data-testid="ia.modal.usuario.cota"
            type="number"
            min={0}
            max={50000}
            value={cota}
            onChange={(e) => setCota(e.target.value)}
            className={cx(CLASSE_CAMPO, 'tabular-nums')}
          />
        </CampoFormulario>
        <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-ink">
          <input
            type="checkbox"
            data-testid="ia.modal.usuario.bloqueado"
            checked={bloqueado}
            onChange={(e) => setBloqueado(e.target.checked)}
            className="h-4 w-4 accent-accent"
          />
          <span>Bloquear uso do Assistente IA para este usuário</span>
        </label>
      </div>
    </Dialog>
  );
}
