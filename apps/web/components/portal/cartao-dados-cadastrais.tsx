'use client';

/**
 * Superadmin `Empresa › Dados cadastrais` (paridade absoluta FDV = Macuxi ERP `ficha-receita.tsx`, IMG_4381/IMG_4382):
 * - Zero cartão dentro de cartão: títulos de seção em caixa alta fora/acima de cada cartão (`IDENTIFICAÇÃO`,
 *   `ENDEREÇO`, `ATIVIDADES (CNAE)`, `CONTATO`, `DADOS DA RECEITA`).
 * - `IDENTIFICAÇÃO` (grade 12 col):
 *   - Linha 1 (6 + 4 + 2): `Razão social`, `Nome fantasia`, `CNPJ` (texto puro de leitura `tabular-nums`, sem input cinza).
 *   - Linha 2 (4 + 4 + 4): `Inscrição estadual` + caixa `[☐ Isento]` (`border border-field bg-ground rounded-md`), `Porte`
 *     e `Regime tributário` (travado em SIMEI quando `Porte === 'MEI'`).
 * - `ENDEREÇO` (grade 12 col): `CEP` + `Buscar CEP` (3) · `Logradouro` (7) · `Número` (2) /
 *   `Complemento` (3) · `Bairro` (3) · `Município` (3) · `Código IBGE` (2) · `UF` (1).
 * - `ATIVIDADES (CNAE)` + `CONTATO` (+ `Logo` quando fornecido) lado a lado no desktop.
 * - `DADOS DA RECEITA` em leitura pura `<dl>/<dt>/<dd>`: Situação, Data da situação, Abertura, Natureza jurídica, Última consulta.
 * - `RodapeFixo` na ordem do ERP: `Salvar` · `Atualizar pela Receita` · `Descartar` + status (empilhados `w-full` no mobile).
 * Regras puras em `lib/portal-cadastro.ts`. testIDs: empresa-cadastro.*.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatarCep, normalizarCep, UFS_BRASIL } from '@macuxi/comum/endereco';
import { CepEncontradoSchema, cepTemOitoDigitos, ERRO_CEP_INVALIDO } from '@macuxi/core/contracts';
import {
  ConsultaCnpjRespostaSchema,
  DadosCadastraisEmpresaSchema,
  ehInscricaoEstadualIsenta,
  MarcaEmpresaSchema,
  MAX_NOME_FANTASIA,
  OPCOES_PORTE_EMPRESA,
  OPCOES_REGIME_TRIBUTARIO,
  type DadosCadastraisEmpresa,
} from '@macuxi/platform-sdk';
import {
  Button,
  CampoFormulario,
  CLASSE_CAMPO,
  cx,
  ErrorBlock,
  IconAlert,
  LoadingBlock,
  Notice,
  RodapeFixo,
  useToast,
  type NoticeTone,
} from '@macuxi/ui/web';

import { chamarPortal, mensagemDoErro, TEXTO_INDISPONIVEL } from '@/lib/portal-api';
import {
  alternarIsentoInscricaoEstadualPortal,
  aplicarCepNoFormulario,
  cadastroIndisponivel,
  contarCamposAlterados,
  corpoDoCadastro,
  errosDaApi,
  formatarDataCivilBrPortal,
  formatarUltimaConsultaPortal,
  formularioDoCadastro,
  formularioMudou,
  preencherVazios,
  ROTULOS_CADASTRO,
  sincronizarPorteERegimePortal,
  textoCamposAlterados,
  TEXTOS_CADASTRO as T,
  type CampoCadastro,
  type ErrosDoCadastro,
  type FormularioCadastro,
} from '@/lib/portal-cadastro';
import { estadoDoErroCnpj, textoDoEstadoCnpj } from '@/lib/portal-cnpj';
import { mascararCnpj } from '@/lib/portal-formato';
import { erroDaGravacao, nomeMudou } from '@/lib/portal-logo';
import { ROTAS_PORTAL } from '@/lib/portal-rotas';

import { chaveMarca } from './cartao-logo';
import { CHAVE_EMPRESAS } from './tela-empresas';

export const chaveDoCadastro = (tenant: string) => ['portal', tenant, 'cadastro'] as const;

/** Limite de caracteres por campo de texto (o schema do SDK confere; aqui só segura a digitação). */
const MAXIMO: Partial<Record<CampoCadastro, number>> = {
  razao_social: 200,
  logradouro: 200,
  numero: 20,
  complemento: 100,
  bairro: 100,
  municipio: 100,
  municipio_ibge: 7,
  cep: 9,
  telefone: 16,
  email: 254,
  inscricao_estadual: 20,
  cnae_principal: 10,
  cnae_secundarios: 2000,
};

const CLASSE_TITULO_SECAO = 'm-0 text-[12px] font-bold tracking-[0.05em] uppercase text-accent-ink';
const CLASSE_CARTAO_SECAO = 'rounded-lg border border-line bg-surface p-4 sm:p-5';
const CLASSE_CAMPO_ENXUTO = cx(CLASSE_CAMPO, 'rounded-md');
const CLASSE_ROTULO_LEITURA = 'text-[12px] font-semibold leading-4 text-accent-ink';
const CLASSE_CAIXA_ISENTO =
  'inline-flex h-[34px] max-sm:min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-field bg-ground px-2.5 text-[13px] font-semibold text-ink select-none whitespace-nowrap';

function CampoOpcional({
  rotulo,
  erro,
  children,
  className,
}: {
  rotulo: string;
  erro?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cx('flex min-w-0 flex-col gap-1 text-[12px] font-semibold text-accent-ink', className)}>
      <span>{rotulo}</span>
      {children}
      {erro && (
        <span className="flex items-start gap-1 text-[12px] font-normal text-danger">
          <IconAlert size={13} className="mt-[2px] shrink-0" />
          {erro}
        </span>
      )}
    </label>
  );
}

type Aviso = { texto: string; tom: NoticeTone } | null;

/** `podeEditarNomeFantasia`: só o time da Macuxi grava o nome fantasia (T-0182, RN-CORE-33); o admin do cliente o vê só leitura. */
export function CartaoDadosCadastrais({
  tenant,
  fuso = 'America/Manaus',
  podeEditarNomeFantasia,
  marca,
  administradores,
}: {
  tenant: string;
  fuso?: string;
  podeEditarNomeFantasia: boolean;
  /** Cartão Logo exibido lado a lado com Atividades e Contato. */
  marca?: ReactNode;
  /** Cartão Administradores exibido na largura toda abaixo (quando `timeMacuxi`). */
  administradores?: ReactNode;
}) {
  const q = useQuery({
    queryKey: chaveDoCadastro(tenant),
    queryFn: () => chamarPortal(ROTAS_PORTAL.cadastroDaEmpresa(tenant), { schema: DadosCadastraisEmpresaSchema }),
    retry: (n, e) => !cadastroIndisponivel(e) && n < 2,
  });

  if (q.isPending) {
    return (
      <div data-testid="empresa-cadastro" className="flex min-w-0 flex-1 flex-col gap-4">
        <div className={CLASSE_CARTAO_SECAO}>
          <LoadingBlock label={T.buscandoDados} />
        </div>
      </div>
    );
  }

  if (q.isError) {
    return (
      <div data-testid="empresa-cadastro" className="flex min-w-0 flex-1 flex-col gap-4">
        <div className={CLASSE_CARTAO_SECAO}>
          {cadastroIndisponivel(q.error) ? (
            <span data-testid="empresa-cadastro.indisponivel" className="text-[14px] text-ink-2">
              {TEXTO_INDISPONIVEL}
            </span>
          ) : (
            <ErrorBlock message={mensagemDoErro(q.error)} onRetry={() => void q.refetch()} />
          )}
        </div>
        {marca}
        {administradores}
      </div>
    );
  }

  return (
    <FormularioDoCadastro
      key={`${tenant}:${q.data.atualizado_em ?? ''}:${q.data.nome_fantasia ?? ''}`}
      tenant={tenant}
      fuso={fuso}
      dados={q.data}
      podeEditarNomeFantasia={podeEditarNomeFantasia}
      marca={marca}
      administradores={administradores}
    />
  );
}

/** Formulário editável direto na tela (paridade absoluta FDV = Macuxi ERP: Identificação, Endereço + IBGE, Atividades + Contato + Logo, Dados da Receita, Administradores + RodapeFixo). */
export function FormularioDoCadastro({
  tenant,
  fuso = 'America/Manaus',
  dados,
  podeEditarNomeFantasia,
  marca,
  administradores,
}: {
  tenant: string;
  fuso?: string;
  dados: DadosCadastraisEmpresa;
  podeEditarNomeFantasia: boolean;
  marca?: ReactNode;
  administradores?: ReactNode;
}) {
  const idForm = useId();
  const qc = useQueryClient();
  const toast = useToast();

  const [lido, setLido] = useState<FormularioCadastro>(() => formularioDoCadastro(dados));
  const [form, setForm] = useState<FormularioCadastro>(lido);
  const [erros, setErros] = useState<ErrosDoCadastro>({});
  const [nomeSalvo, setNomeSalvo] = useState(dados.nome_fantasia ?? '');
  const [nome, setNome] = useState(dados.nome_fantasia ?? '');
  const [erroNome, setErroNome] = useState<string | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [buscandoReceita, setBuscandoReceita] = useState(false);
  const [buscandoCep, setBuscandoCep] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const ieAnteriorRef = useRef(ehInscricaoEstadualIsenta(dados.inscricao_estadual) ? '' : (dados.inscricao_estadual ?? ''));
  const refAviso = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (aviso?.tom !== 'danger') return;
    refAviso.current?.scrollIntoView({ block: 'nearest' });
    refAviso.current?.focus({ preventScroll: true });
  }, [aviso]);

  const mudar = (c: CampoCadastro, v: string) => {
    if (c === 'porte') {
      setForm((f) => sincronizarPorteERegimePortal(f, v));
      setErros((x) => ({ ...x, porte: undefined, regime_tributario: undefined }));
      return;
    }
    const proximo = c === 'cep' && v.replace(/\D/g, '').length === 8 ? formatarCep(v) : v;
    setForm((f) => ({ ...f, [c]: proximo }));
    setErros((x) => ({ ...x, [c]: undefined }));
  };

  const alternarIsentoIe = (marcar: boolean) => {
    const r = alternarIsentoInscricaoEstadualPortal(form.inscricao_estadual, ieAnteriorRef.current, marcar);
    ieAnteriorRef.current = r.ultimoNumerico;
    mudar('inscricao_estadual', r.inscricao_estadual);
  };

  const buscarCep = async () => {
    if (buscandoCep || salvando || buscandoReceita) return;
    if (!cepTemOitoDigitos(form.cep)) {
      setErros((x) => ({ ...x, cep: ERRO_CEP_INVALIDO }));
      return;
    }
    setErros((x) => ({ ...x, cep: undefined }));
    setBuscandoCep(true);
    try {
      const encontrado = await chamarPortal(ROTAS_PORTAL.cep, {
        query: { cep: normalizarCep(form.cep) },
        schema: CepEncontradoSchema,
      });
      setForm((atual) => aplicarCepNoFormulario(atual, encontrado));
      setErros((x) => ({
        ...x,
        cep: undefined,
        logradouro: undefined,
        bairro: undefined,
        municipio: undefined,
        uf: undefined,
      }));
      toast('success', T.cepPreenchido);
    } catch (x) {
      toast('warning', mensagemDoErro(x));
    } finally {
      setBuscandoCep(false);
    }
  };

  const atualizarPelaReceita = async () => {
    if (buscandoReceita || salvando || !dados.cnpj) return;
    setBuscandoReceita(true);
    setAviso(null);
    try {
      const r = await chamarPortal(ROTAS_PORTAL.cnpj, {
        metodo: 'POST',
        corpo: { cnpj: dados.cnpj },
        schema: ConsultaCnpjRespostaSchema,
      });
      const p = preencherVazios(form, r);
      setForm(p.formulario);
      setErros({});
      setAviso(
        p.preenchidos.length > 0
          ? { texto: T.preenchidos(p.preenchidos.length, p.peloCep), tom: 'success' }
          : { texto: T.nadaVazio, tom: 'info' },
      );
    } catch (x) {
      const estado = estadoDoErroCnpj(x);
      setAviso({ texto: (estado && textoDoEstadoCnpj(estado, null)) || mensagemDoErro(x), tom: 'warning' });
    } finally {
      setBuscandoReceita(false);
    }
  };

  const mudouNome = podeEditarNomeFantasia && nomeMudou(nome, nomeSalvo);
  const totalAlterados = contarCamposAlterados(form, lido, mudouNome);
  const bloqueado = salvando || buscandoReceita;
  const isentoIe = ehInscricaoEstadualIsenta(form.inscricao_estadual);
  const ehMei = form.porte === 'MEI';
  const opcoesRegimeVisiveis = ehMei
    ? OPCOES_REGIME_TRIBUTARIO
    : OPCOES_REGIME_TRIBUTARIO.filter((o) => o.valor !== 'mei' || form.regime_tributario === 'mei');

  const descartar = () => {
    ieAnteriorRef.current = ehInscricaoEstadualIsenta(lido.inscricao_estadual) ? '' : lido.inscricao_estadual;
    setForm(lido);
    setNome(nomeSalvo);
    setErros({});
    setErroNome(null);
    setAviso(null);
  };

  const salvar = async () => {
    if (bloqueado || totalAlterados === 0) return;
    setAviso(null);
    const c = corpoDoCadastro({
      ...form,
      regime_tributario: ehMei ? 'mei' : form.regime_tributario,
    });
    if (!c.ok) {
      setErros(c.erros);
      return;
    }
    setSalvando(true);
    let etapa: 'cadastro' | 'nome' = 'cadastro';
    try {
      let proximoLido = lido;
      let proximoNome = nomeSalvo;
      if (formularioMudou(form, lido)) {
        const novo = await chamarPortal(ROTAS_PORTAL.cadastroDaEmpresa(tenant), {
          metodo: 'PUT',
          corpo: c.corpo,
          schema: DadosCadastraisEmpresaSchema,
        });
        qc.setQueryData(chaveDoCadastro(tenant), novo);
        proximoLido = formularioDoCadastro(novo);
        if (novo.razao_social !== dados.razao_social) {
          void qc.invalidateQueries({ queryKey: CHAVE_EMPRESAS });
        }
      }
      if (mudouNome) {
        etapa = 'nome';
        const m = await chamarPortal(ROTAS_PORTAL.marcaDaEmpresa(tenant), {
          metodo: 'PUT',
          corpo: { nome_fantasia: nome },
          schema: MarcaEmpresaSchema,
        });
        qc.setQueryData(chaveMarca(tenant), m);
        qc.setQueryData<DadosCadastraisEmpresa>(chaveDoCadastro(tenant), (d) =>
          d ? { ...d, nome_fantasia: m.nome_fantasia } : d,
        );
        proximoNome = m.nome_fantasia ?? '';
      }
      ieAnteriorRef.current = ehInscricaoEstadualIsenta(proximoLido.inscricao_estadual) ? '' : proximoLido.inscricao_estadual;
      setLido(proximoLido);
      setForm(proximoLido);
      setNomeSalvo(proximoNome);
      setNome(proximoNome);
      setErros({});
      setErroNome(null);
      toast('success', T.salvos);
    } catch (x) {
      if (etapa === 'nome') {
        setErroNome(erroDaGravacao(x).mensagem);
        return;
      }
      const porCampo = errosDaApi(x);
      if (porCampo) setErros(porCampo);
      else setAviso({ texto: mensagemDoErro(x), tom: 'danger' });
    } finally {
      setSalvando(false);
    }
  };

  const cnpjFormatado = dados.cnpj ? mascararCnpj(dados.cnpj) : '—';
  const ultimaConsultaTexto =
    formatarUltimaConsultaPortal(form.receita_consultada_em, fuso) || 'Ainda não consultada na Receita';
  const cnaeDescricaoVisivel =
    form.cnae_principal_descricao.trim() && form.cnae_principal.replace(/\D/g, '').length === 7
      ? form.cnae_principal_descricao.trim()
      : null;

  return (
    <div data-testid="empresa-cadastro" className="flex min-w-0 flex-1 flex-col gap-5">
      {aviso && (
        <div ref={refAviso} tabIndex={-1} data-testid="empresa-cadastro.aviso" aria-live="polite">
          <Notice tone={aviso.tom} onClose={() => setAviso(null)}>
            {aviso.texto}
          </Notice>
        </div>
      )}

      <form
        id={idForm}
        data-testid="empresa-cadastro.formulario"
        noValidate
        className="flex min-w-0 flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          void salvar();
        }}
      >
        {/* IDENTIFICAÇÃO — 6+4+2 e 4+4+4 idêntico ao Macuxi ERP */}
        <section aria-labelledby={`${idForm}-identificacao`} className="flex min-w-0 flex-col gap-2">
          <h2 id={`${idForm}-identificacao`} className={CLASSE_TITULO_SECAO}>
            Identificação
          </h2>
          <div className={CLASSE_CARTAO_SECAO}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
              <CampoFormulario rotulo={ROTULOS_CADASTRO.razao_social} erro={erros.razao_social} className="sm:col-span-6">
                <input
                  data-testid="empresa-cadastro.campo-razao_social"
                  className={CLASSE_CAMPO_ENXUTO}
                  maxLength={MAXIMO.razao_social}
                  required
                  disabled={bloqueado}
                  aria-invalid={erros.razao_social ? true : undefined}
                  value={form.razao_social}
                  onChange={(e) => mudar('razao_social', e.target.value)}
                />
              </CampoFormulario>

              {podeEditarNomeFantasia ? (
                <CampoOpcional
                  rotulo={ROTULOS_CADASTRO.nome_fantasia}
                  erro={erroNome ?? undefined}
                  className="sm:col-span-4"
                >
                  <input
                    data-testid="empresa-cadastro.campo-nome_fantasia"
                    className={CLASSE_CAMPO_ENXUTO}
                    maxLength={MAX_NOME_FANTASIA}
                    disabled={bloqueado}
                    aria-invalid={erroNome ? true : undefined}
                    value={nome}
                    onChange={(e) => {
                      setNome(e.target.value);
                      setErroNome(null);
                    }}
                  />
                </CampoOpcional>
              ) : (
                <CampoOpcional rotulo={ROTULOS_CADASTRO.nome_fantasia} className="sm:col-span-4">
                  <input
                    data-testid="empresa-cadastro.campo-nome_fantasia"
                    className={CLASSE_CAMPO_ENXUTO}
                    value={dados.nome_fantasia ?? ''}
                    disabled
                    readOnly
                  />
                </CampoOpcional>
              )}

              <div className="flex min-w-0 flex-col gap-1 sm:col-span-2">
                <span id={`${idForm}-rotulo-cnpj`} className={CLASSE_ROTULO_LEITURA}>
                  {ROTULOS_CADASTRO.cnpj}
                </span>
                <p
                  data-testid="empresa-cadastro.campo-cnpj"
                  aria-labelledby={`${idForm}-rotulo-cnpj`}
                  className="m-0 flex min-h-[34px] items-center text-[14px] font-medium text-ink tabular-nums"
                >
                  {cnpjFormatado}
                </p>
              </div>

              <div className="flex min-w-0 items-end gap-2 sm:col-span-4">
                <CampoOpcional
                  rotulo={ROTULOS_CADASTRO.inscricao_estadual}
                  erro={erros.inscricao_estadual}
                  className="min-w-0 flex-1"
                >
                  <input
                    data-testid="empresa-cadastro.campo-inscricao_estadual"
                    className={CLASSE_CAMPO_ENXUTO}
                    maxLength={MAXIMO.inscricao_estadual}
                    disabled={bloqueado || isentoIe}
                    aria-invalid={erros.inscricao_estadual ? true : undefined}
                    value={isentoIe ? '' : form.inscricao_estadual}
                    placeholder={isentoIe ? '—' : undefined}
                    onChange={(e) => {
                      ieAnteriorRef.current = e.target.value;
                      mudar('inscricao_estadual', e.target.value);
                    }}
                  />
                </CampoOpcional>
                <label className={CLASSE_CAIXA_ISENTO}>
                  <input
                    type="checkbox"
                    data-testid="empresa-cadastro.campo-inscricao_estadual_isento"
                    checked={isentoIe}
                    disabled={bloqueado}
                    onChange={(e) => alternarIsentoIe(e.target.checked)}
                    className="h-4 w-4 cursor-pointer rounded border-field accent-accent disabled:cursor-not-allowed"
                  />
                  <span>Isento</span>
                </label>
              </div>

              <CampoOpcional rotulo={ROTULOS_CADASTRO.porte} erro={erros.porte} className="sm:col-span-4">
                <select
                  data-testid="empresa-cadastro.campo-porte"
                  className={CLASSE_CAMPO_ENXUTO}
                  disabled={bloqueado}
                  aria-invalid={erros.porte ? true : undefined}
                  value={form.porte}
                  onChange={(e) => mudar('porte', e.target.value)}
                >
                  {OPCOES_PORTE_EMPRESA.map((op) => (
                    <option key={op.valor} value={op.valor}>
                      {op.rotulo}
                    </option>
                  ))}
                </select>
              </CampoOpcional>

              <CampoOpcional
                rotulo={ROTULOS_CADASTRO.regime_tributario}
                erro={erros.regime_tributario}
                className="sm:col-span-4"
              >
                <select
                  data-testid="empresa-cadastro.campo-regime_tributario"
                  className={CLASSE_CAMPO_ENXUTO}
                  disabled={bloqueado || ehMei}
                  aria-invalid={erros.regime_tributario ? true : undefined}
                  value={ehMei ? 'mei' : form.regime_tributario}
                  onChange={(e) => mudar('regime_tributario', e.target.value)}
                >
                  {opcoesRegimeVisiveis.map((op) => (
                    <option key={op.valor} value={op.valor}>
                      {op.rotulo}
                    </option>
                  ))}
                </select>
              </CampoOpcional>
            </div>
          </div>
        </section>

        {/* ENDEREÇO — 3+7+2 e 3+3+3+2+1 idêntico ao Macuxi ERP */}
        <section aria-labelledby={`${idForm}-endereco`} className="flex min-w-0 flex-col gap-2">
          <h2 id={`${idForm}-endereco`} className={CLASSE_TITULO_SECAO}>
            Endereço
          </h2>
          <div className={CLASSE_CARTAO_SECAO}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="flex items-end gap-2 sm:col-span-3">
                <CampoOpcional rotulo={ROTULOS_CADASTRO.cep} erro={erros.cep} className="min-w-0 flex-1">
                  <input
                    data-testid="empresa-cadastro.campo-cep"
                    className={cx(CLASSE_CAMPO_ENXUTO, 'tabular-nums')}
                    inputMode="numeric"
                    maxLength={MAXIMO.cep}
                    disabled={bloqueado || buscandoCep}
                    aria-invalid={erros.cep ? true : undefined}
                    value={form.cep}
                    onChange={(e) => mudar('cep', e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      e.preventDefault();
                      void buscarCep();
                    }}
                  />
                </CampoOpcional>
                <Button
                  type="button"
                  data-testid="empresa-cadastro.buscar-cep"
                  data-salvar="false"
                  className="shrink-0 rounded-md px-2.5 text-[13px] whitespace-nowrap"
                  disabled={bloqueado || buscandoCep}
                  onClick={() => void buscarCep()}
                >
                  {buscandoCep ? T.buscandoCep : T.buscarCep}
                </Button>
              </div>

              <CampoOpcional
                rotulo={ROTULOS_CADASTRO.logradouro}
                erro={erros.logradouro}
                className="sm:col-span-7"
              >
                <input
                  data-testid="empresa-cadastro.campo-logradouro"
                  className={CLASSE_CAMPO_ENXUTO}
                  maxLength={MAXIMO.logradouro}
                  disabled={bloqueado}
                  aria-invalid={erros.logradouro ? true : undefined}
                  value={form.logradouro}
                  onChange={(e) => mudar('logradouro', e.target.value)}
                />
              </CampoOpcional>

              <CampoFormulario rotulo={ROTULOS_CADASTRO.numero} erro={erros.numero} className="sm:col-span-2">
                <input
                  data-testid="empresa-cadastro.campo-numero"
                  className={CLASSE_CAMPO_ENXUTO}
                  maxLength={MAXIMO.numero}
                  required
                  disabled={bloqueado}
                  aria-invalid={erros.numero ? true : undefined}
                  value={form.numero}
                  onChange={(e) => mudar('numero', e.target.value)}
                />
              </CampoFormulario>

              <CampoOpcional
                rotulo={ROTULOS_CADASTRO.complemento}
                erro={erros.complemento}
                className="sm:col-span-3"
              >
                <input
                  data-testid="empresa-cadastro.campo-complemento"
                  className={CLASSE_CAMPO_ENXUTO}
                  maxLength={MAXIMO.complemento}
                  disabled={bloqueado}
                  aria-invalid={erros.complemento ? true : undefined}
                  value={form.complemento}
                  onChange={(e) => mudar('complemento', e.target.value)}
                />
              </CampoOpcional>

              <CampoOpcional rotulo={ROTULOS_CADASTRO.bairro} erro={erros.bairro} className="sm:col-span-3">
                <input
                  data-testid="empresa-cadastro.campo-bairro"
                  className={CLASSE_CAMPO_ENXUTO}
                  maxLength={MAXIMO.bairro}
                  disabled={bloqueado}
                  aria-invalid={erros.bairro ? true : undefined}
                  value={form.bairro}
                  onChange={(e) => mudar('bairro', e.target.value)}
                />
              </CampoOpcional>

              <CampoOpcional
                rotulo={ROTULOS_CADASTRO.municipio}
                erro={erros.municipio}
                className="sm:col-span-3"
              >
                <input
                  data-testid="empresa-cadastro.campo-municipio"
                  className={CLASSE_CAMPO_ENXUTO}
                  maxLength={MAXIMO.municipio}
                  disabled={bloqueado}
                  aria-invalid={erros.municipio ? true : undefined}
                  value={form.municipio}
                  onChange={(e) => mudar('municipio', e.target.value)}
                />
              </CampoOpcional>

              <CampoOpcional
                rotulo={ROTULOS_CADASTRO.municipio_ibge}
                erro={erros.municipio_ibge}
                className="sm:col-span-2"
              >
                <input
                  data-testid="empresa-cadastro.campo-municipio_ibge"
                  className={cx(CLASSE_CAMPO_ENXUTO, 'tabular-nums')}
                  inputMode="numeric"
                  maxLength={MAXIMO.municipio_ibge}
                  disabled={bloqueado}
                  aria-invalid={erros.municipio_ibge ? true : undefined}
                  value={form.municipio_ibge}
                  onChange={(e) => mudar('municipio_ibge', e.target.value)}
                />
              </CampoOpcional>

              <CampoOpcional rotulo={ROTULOS_CADASTRO.uf} erro={erros.uf} className="sm:col-span-1">
                <select
                  data-testid="empresa-cadastro.campo-uf"
                  className={CLASSE_CAMPO_ENXUTO}
                  disabled={bloqueado}
                  aria-invalid={erros.uf ? true : undefined}
                  value={form.uf}
                  onChange={(e) => mudar('uf', e.target.value)}
                >
                  <option value="" />
                  {UFS_BRASIL.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </CampoOpcional>
            </div>
          </div>
        </section>

        {/* ATIVIDADES (CNAE) + CONTATO (+ Logo quando fornecido) lado a lado no desktop */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <section
            aria-labelledby={`${idForm}-atividades`}
            className={cx('flex min-w-0 flex-col gap-2', marca ? 'lg:col-span-5' : 'lg:col-span-6')}
          >
            <h2 id={`${idForm}-atividades`} className={CLASSE_TITULO_SECAO}>
              Atividades (CNAE)
            </h2>
            <div className={cx(CLASSE_CARTAO_SECAO, 'flex flex-1 flex-col gap-4')}>
              <CampoOpcional rotulo={ROTULOS_CADASTRO.cnae_principal} erro={erros.cnae_principal}>
                <input
                  data-testid="empresa-cadastro.campo-cnae_principal"
                  className={cx(CLASSE_CAMPO_ENXUTO, 'tabular-nums')}
                  maxLength={MAXIMO.cnae_principal}
                  disabled={bloqueado}
                  aria-invalid={erros.cnae_principal ? true : undefined}
                  value={form.cnae_principal}
                  onChange={(e) => mudar('cnae_principal', e.target.value)}
                />
                {cnaeDescricaoVisivel && (
                  <span className="mt-1 text-[12px] leading-4 text-ink-2">{cnaeDescricaoVisivel}</span>
                )}
              </CampoOpcional>

              <CampoOpcional rotulo={ROTULOS_CADASTRO.cnae_secundarios} erro={erros.cnae_secundarios}>
                <textarea
                  data-testid="empresa-cadastro.campo-cnae_secundarios"
                  rows={3}
                  className={cx(CLASSE_CAMPO_ENXUTO, 'min-h-[84px] py-2')}
                  maxLength={MAXIMO.cnae_secundarios}
                  disabled={bloqueado}
                  aria-invalid={erros.cnae_secundarios ? true : undefined}
                  value={form.cnae_secundarios}
                  onChange={(e) => mudar('cnae_secundarios', e.target.value)}
                />
              </CampoOpcional>
            </div>
          </section>

          <section
            aria-labelledby={`${idForm}-contato`}
            className={cx('flex min-w-0 flex-col gap-2', marca ? 'lg:col-span-4' : 'lg:col-span-6')}
          >
            <h2 id={`${idForm}-contato`} className={CLASSE_TITULO_SECAO}>
              Contato
            </h2>
            <div className={cx(CLASSE_CARTAO_SECAO, 'flex flex-1 flex-col gap-4')}>
              <CampoOpcional rotulo={ROTULOS_CADASTRO.email} erro={erros.email}>
                <input
                  data-testid="empresa-cadastro.campo-email"
                  className={CLASSE_CAMPO_ENXUTO}
                  type="email"
                  inputMode="email"
                  maxLength={MAXIMO.email}
                  disabled={bloqueado}
                  aria-invalid={erros.email ? true : undefined}
                  value={form.email}
                  onChange={(e) => mudar('email', e.target.value)}
                />
              </CampoOpcional>

              <CampoOpcional rotulo={ROTULOS_CADASTRO.telefone} erro={erros.telefone}>
                <input
                  data-testid="empresa-cadastro.campo-telefone"
                  className={cx(CLASSE_CAMPO_ENXUTO, 'tabular-nums')}
                  type="tel"
                  inputMode="tel"
                  maxLength={MAXIMO.telefone}
                  disabled={bloqueado}
                  aria-invalid={erros.telefone ? true : undefined}
                  value={form.telefone}
                  onChange={(e) => mudar('telefone', e.target.value)}
                />
              </CampoOpcional>
            </div>
          </section>

          {marca && <div className="min-w-0 lg:col-span-3">{marca}</div>}
        </div>

        {/* DADOS DA RECEITA — leitura pura dt/dd idêntica ao Macuxi ERP (IMG_4382) */}
        <section aria-labelledby={`${idForm}-receita`} className="flex min-w-0 flex-col gap-2">
          <h2 id={`${idForm}-receita`} className={CLASSE_TITULO_SECAO}>
            Dados da Receita
          </h2>
          <div className={CLASSE_CARTAO_SECAO}>
            <dl
              data-testid="empresa-cadastro.receita-leitura"
              className="m-0 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-5"
            >
              <div>
                <dt className="text-[11px] font-bold tracking-[0.04em] uppercase text-ink-2">Situação</dt>
                <dd className="m-0 mt-0.5 text-[14px] text-ink">{form.situacao_cadastral || '—'}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold tracking-[0.04em] uppercase text-ink-2">Data da situação</dt>
                <dd className="m-0 mt-0.5 text-[14px] text-ink tabular-nums">
                  {formatarDataCivilBrPortal(form.situacao_cadastral_data) || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold tracking-[0.04em] uppercase text-ink-2">Abertura</dt>
                <dd className="m-0 mt-0.5 text-[14px] text-ink tabular-nums">
                  {formatarDataCivilBrPortal(form.data_abertura) || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold tracking-[0.04em] uppercase text-ink-2">Natureza jurídica</dt>
                <dd className="m-0 mt-0.5 text-[14px] text-ink">{form.natureza_juridica || '—'}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold tracking-[0.04em] uppercase text-ink-2">Última consulta</dt>
                <dd className="m-0 mt-0.5 text-[14px] text-ink tabular-nums">{ultimaConsultaTexto}</dd>
              </div>
            </dl>
          </div>
        </section>
      </form>

      {/* Cartão Administradores na largura toda abaixo (quando timeMacuxi) */}
      {administradores}

      {/* Barra de ações no rodapé da página na ordem do ERP: Salvar · Atualizar pela Receita · Descartar */}
      <RodapeFixo testId="empresa-cadastro.rodape">
        <Button
          type="submit"
          form={idForm}
          variant={totalAlterados > 0 ? 'primary' : 'secondary'}
          data-testid="empresa-cadastro.salvar"
          disabled={bloqueado || totalAlterados === 0}
        >
          {salvando ? T.salvando : T.salvar}
        </Button>
        {dados.cnpj && (
          <Button
            type="button"
            data-testid="empresa-cadastro.receita"
            data-salvar="false"
            disabled={bloqueado}
            onClick={() => void atualizarPelaReceita()}
          >
            {buscandoReceita ? T.buscando : T.receita}
          </Button>
        )}
        <Button
          type="button"
          data-testid="empresa-cadastro.descartar"
          disabled={bloqueado || totalAlterados === 0}
          onClick={descartar}
        >
          {T.descartar}
        </Button>
        <span data-testid="empresa-cadastro.alterados" role="status" className="text-[13px] text-ink-2">
          {textoCamposAlterados(totalAlterados)}
        </span>
      </RodapeFixo>
    </div>
  );
}
