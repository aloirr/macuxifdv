'use client';

/**
 * BKO `Empresa › Dados cadastrais` (paridade absoluta FDV = Macuxi ERP `ficha-receita.tsx`, IMG_4381/IMG_4382):
 * - Zero cartão dentro de cartão: títulos de seção em caixa alta fora/acima de cada cartão (`IDENTIFICAÇÃO`,
 *   `ENDEREÇO`, `ATIVIDADES (CNAE)`, `CONTATO`, `LOGO DA EMPRESA`, `DADOS DA RECEITA`).
 * - `IDENTIFICAÇÃO` (grade 12 col):
 *   - Linha 1 (6 + 4 + 2): `Razão social`, `Nome fantasia`, `CNPJ` (texto puro de leitura `tabular-nums`, sem input cinza).
 *   - Linha 2 (4 + 4 + 4): `Inscrição estadual` + caixa `[☐ Isento]` (`border border-field bg-ground rounded-md`), `Porte`
 *     e `Regime tributário` (travado em SIMEI quando `Porte === 'MEI'`).
 * - `ENDEREÇO` (grade 12 col): `CEP` + `Buscar CEP` (3) · `Logradouro` (7) · `Número` (2) /
 *   `Complemento` (3) · `Bairro` (3) · `Município` (3) · `Código IBGE` (2) · `UF` (1).
 * - `ATIVIDADES (CNAE)` + `CONTATO` (+ `LOGO DA EMPRESA` quando houver) lado a lado no desktop.
 * - `DADOS DA RECEITA` em leitura pura `<dl>/<dt>/<dd>`: Situação, Data da situação, Abertura, Natureza jurídica, Última consulta.
 * - `RodapeFixo` na ordem do ERP: `Salvar` · `Atualizar pela Receita` · `Descartar` + status (empilhados `w-full` no mobile).
 */
import { useId, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatarDocumento } from '@macuxi/comum/documento';
import { formatarCep, UFS_BRASIL } from '@macuxi/comum/endereco';
import {
  ConsultaCnpjRespostaSchema,
  ehInscricaoEstadualIsenta,
  formatarCnae,
  OPCOES_PORTE_EMPRESA,
  OPCOES_REGIME_TRIBUTARIO,
  rotuloDaLogo,
} from '@macuxi/platform-sdk';
import { useAmbiente, usePode } from '@macuxi/platform-sdk/react';
import { api, errorMessage, useSession } from '@macuxi/platform-sdk/web';
import {
  Button,
  CampoFormulario,
  CLASSE_CAMPO,
  cx,
  ErrorBlock,
  LoadingBlock,
  Notice,
  PageHeader,
  RodapeFixo,
  useToast,
  type NoticeTone,
} from '@macuxi/ui/web';
import {
  cepTemOitoDigitos,
  EmpresaCadastroGravarRespostaSchema,
  EmpresaCadastroGravarSchema,
  EmpresaDadosSchema,
  ERRO_CEP_INVALIDO,
  type EmpresaCadastroGravar,
  type EmpresaDados,
} from '../../../contracts';

import {
  alternarIsentoInscricaoEstadual,
  aplicarCepNoCadastro,
  CAMPOS_EMPRESA_CADASTRO,
  completarCadastro,
  contarCamposAlteradosCadastro,
  formatarDataCivilBr,
  formatarUltimaConsultaReceita,
  sincronizarPorteERegimeCadastro,
  textoCamposAlteradosCadastro,
  type CampoEmpresaCadastro,
  type FormEmpresaCadastro,
} from '../../lib/empresa-bko';
import { pesquisarCep } from '../../lib/rotas-criar-api';

const MAXIMO: Partial<Record<CampoEmpresaCadastro, number>> = {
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

function formInicial(dados: EmpresaDados): FormEmpresaCadastro {
  return {
    razao_social: dados.razao_social ?? '',
    logradouro: dados.logradouro ?? '',
    numero: dados.numero ?? '',
    complemento: dados.complemento ?? '',
    bairro: dados.bairro ?? '',
    municipio: dados.municipio ?? '',
    municipio_ibge: dados.municipio_ibge ?? '',
    uf: dados.uf ?? '',
    cep: dados.cep ? (dados.cep.replace(/\D/g, '').length === 8 ? formatarCep(dados.cep) : dados.cep) : '',
    telefone: dados.telefone ?? '',
    email: dados.email ?? '',
    inscricao_estadual: dados.inscricao_estadual ?? '',
    porte: dados.porte ?? '',
    regime_tributario: dados.porte === 'MEI' ? 'mei' : (dados.regime_tributario ?? ''),
    cnae_principal: dados.cnae_principal ? formatarCnae(dados.cnae_principal) : '',
    cnae_principal_descricao: dados.cnae_principal_descricao ?? '',
    cnae_secundarios: dados.cnae_secundarios ?? '',
    situacao_cadastral: dados.situacao_cadastral ?? '',
    situacao_cadastral_data: dados.situacao_cadastral_data ?? '',
    data_abertura: dados.data_abertura ?? '',
    natureza_juridica: dados.natureza_juridica ?? '',
    receita_consultada_em: dados.receita_consultada_em ?? '',
  };
}

type Aviso = { tom: NoticeTone; texto: string } | null;

function FormularioEmpresaDados({
  dados,
  logoUrl,
  logoErro,
  aoTentarLogo,
  aoSalvarSucesso,
  slotPlataformaTopo,
  slotPlataformaMarca,
  slotPlataformaExtras,
}: {
  dados: EmpresaDados;
  logoUrl: string | null;
  logoErro: string | null;
  aoTentarLogo: () => void;
  aoSalvarSucesso: () => void;
  slotPlataformaTopo?: ReactNode;
  slotPlataformaMarca?: ReactNode;
  slotPlataformaExtras?: ReactNode;
}) {
  const idForm = useId();
  const toast = useToast();
  const [salvo, setSalvo] = useState<FormEmpresaCadastro>(() => formInicial(dados));
  const [form, setForm] = useState<FormEmpresaCadastro>(salvo);
  const [erros, setErros] = useState<Partial<Record<CampoEmpresaCadastro, string>>>({});
  const [aviso, setAviso] = useState<Aviso>(null);
  const [buscandoCep, setBuscandoCep] = useState(false);

  const ieAnteriorRef = useRef(ehInscricaoEstadualIsenta(dados.inscricao_estadual) ? '' : (dados.inscricao_estadual ?? ''));
  const formAtualRef = useRef(form);
  formAtualRef.current = form;

  const receita = useMutation({
    mutationFn: async () =>
      ConsultaCnpjRespostaSchema.parse(await api('/core/empresa/cadastro/receita', { method: 'POST' })),
    onSuccess: (r) => {
      const atual = formAtualRef.current;
      const proximo = completarCadastro(atual, r);
      const preenchidos = CAMPOS_EMPRESA_CADASTRO.filter(
        (c) => c !== 'cnae_principal_descricao' && c !== 'receita_consultada_em' && atual[c].trim() === '' && proximo[c].trim() !== '',
      ).length;
      setForm(proximo);
      setErros({});
      setAviso(
        preenchidos > 0
          ? {
              tom: 'success',
              texto: `${preenchidos === 1 ? '1 campo preenchido' : `${preenchidos} campos preenchidos`} com os dados da Receita. Confira e salve.`,
            }
          : { tom: 'info', texto: 'A Receita não tem dado para os campos vazios.' },
      );
    },
    onError: (erro) => {
      setAviso({ tom: 'warning', texto: errorMessage(erro) });
    },
  });

  const gravar = useMutation({
    mutationFn: async (corpo: EmpresaCadastroGravar) =>
      EmpresaCadastroGravarRespostaSchema.parse(
        await api('/core/empresa/cadastro', { method: 'PUT', body: corpo }),
      ),
    onSuccess: (_resp, corpo) => {
      const normalizado: FormEmpresaCadastro = {
        razao_social: corpo.razao_social,
        logradouro: corpo.logradouro ?? '',
        numero: corpo.numero ?? '',
        complemento: corpo.complemento ?? '',
        bairro: corpo.bairro ?? '',
        municipio: corpo.municipio ?? '',
        municipio_ibge: corpo.municipio_ibge ?? '',
        uf: corpo.uf ?? '',
        cep: corpo.cep ? (corpo.cep.replace(/\D/g, '').length === 8 ? formatarCep(corpo.cep) : corpo.cep) : '',
        telefone: corpo.telefone ?? '',
        email: corpo.email ?? '',
        inscricao_estadual: corpo.inscricao_estadual ?? '',
        porte: corpo.porte ?? '',
        regime_tributario: corpo.porte === 'MEI' ? 'mei' : (corpo.regime_tributario ?? ''),
        cnae_principal: corpo.cnae_principal ? formatarCnae(corpo.cnae_principal) : '',
        cnae_principal_descricao: corpo.cnae_principal_descricao ?? '',
        cnae_secundarios: corpo.cnae_secundarios ?? '',
        situacao_cadastral: corpo.situacao_cadastral ?? '',
        situacao_cadastral_data: corpo.situacao_cadastral_data ?? '',
        data_abertura: corpo.data_abertura ?? '',
        natureza_juridica: corpo.natureza_juridica ?? '',
        receita_consultada_em: corpo.receita_consultada_em ?? '',
      };
      ieAnteriorRef.current = ehInscricaoEstadualIsenta(normalizado.inscricao_estadual) ? '' : normalizado.inscricao_estadual;
      setSalvo(normalizado);
      setForm(normalizado);
      setErros({});
      setAviso(null);
      toast('success', 'Dados da empresa salvos.');
      aoSalvarSucesso();
    },
    onError: (erro) => {
      setAviso({ tom: 'danger', texto: errorMessage(erro) });
    },
  });

  const alterados = contarCamposAlteradosCadastro(form, salvo);
  const bloqueado = gravar.isPending || receita.isPending;
  const isentoIe = ehInscricaoEstadualIsenta(form.inscricao_estadual);
  const ehMei = form.porte === 'MEI';
  const opcoesRegimeVisiveis = ehMei
    ? OPCOES_REGIME_TRIBUTARIO
    : OPCOES_REGIME_TRIBUTARIO.filter((o) => o.valor !== 'mei' || form.regime_tributario === 'mei');

  const mudar = (campo: CampoEmpresaCadastro, valor: string) => {
    if (campo === 'porte') {
      setForm((atual) => sincronizarPorteERegimeCadastro(atual, valor));
      if (erros.porte || erros.regime_tributario) {
        setErros((atual) => ({ ...atual, porte: undefined, regime_tributario: undefined }));
      }
      return;
    }
    const proximoValor =
      campo === 'cep' && valor.replace(/\D/g, '').length === 8 ? formatarCep(valor) : valor;
    setForm((atual) => ({ ...atual, [campo]: proximoValor }));
    if (erros[campo]) setErros((atual) => ({ ...atual, [campo]: undefined }));
  };

  const alternarIsentoIe = (marcar: boolean) => {
    const r = alternarIsentoInscricaoEstadual(form.inscricao_estadual, ieAnteriorRef.current, marcar);
    ieAnteriorRef.current = r.ultimoNumerico;
    mudar('inscricao_estadual', r.inscricao_estadual);
  };

  const buscarCep = async () => {
    if (buscandoCep || bloqueado) return;
    if (!cepTemOitoDigitos(form.cep)) {
      setErros((atual) => ({ ...atual, cep: ERRO_CEP_INVALIDO }));
      return;
    }
    setErros((atual) => ({ ...atual, cep: undefined }));
    setBuscandoCep(true);
    try {
      const encontrado = await pesquisarCep(form.cep);
      setForm((atual) => aplicarCepNoCadastro(atual, encontrado));
      setErros((atual) => ({
        ...atual,
        cep: undefined,
        logradouro: undefined,
        bairro: undefined,
        municipio: undefined,
        uf: undefined,
      }));
      toast('success', 'Endereço preenchido pelo CEP. Confira e salve.');
    } catch (erro) {
      toast('warning', errorMessage(erro));
    } finally {
      setBuscandoCep(false);
    }
  };

  const salvar = () => {
    if (bloqueado || alterados === 0) return;
    setAviso(null);
    const corpo = EmpresaCadastroGravarSchema.safeParse({
      ...form,
      regime_tributario: ehMei ? 'mei' : form.regime_tributario,
    });
    if (!corpo.success) {
      const mapa: Partial<Record<CampoEmpresaCadastro, string>> = {};
      for (const issue of corpo.error.issues) {
        const campo = issue.path[0] as CampoEmpresaCadastro | undefined;
        if (campo && !mapa[campo]) mapa[campo] = issue.message;
      }
      setErros(mapa);
      setAviso({ tom: 'danger', texto: 'Confira os campos destacados antes de salvar.' });
      return;
    }
    gravar.mutate(corpo.data);
  };

  const descartar = () => {
    ieAnteriorRef.current = ehInscricaoEstadualIsenta(salvo.inscricao_estadual) ? '' : salvo.inscricao_estadual;
    setForm(salvo);
    setErros({});
    setAviso(null);
  };

  const temLogo = Boolean(slotPlataformaMarca || logoErro || logoUrl);
  const cnpjFormatado = dados.cnpj ? formatarDocumento(dados.cnpj) : '—';
  const ultimaConsultaTexto =
    formatarUltimaConsultaReceita(form.receita_consultada_em, dados.fuso) || 'Ainda não consultada na Receita';
  const cnaeDescricaoVisivel =
    form.cnae_principal_descricao.trim() &&
    form.cnae_principal.replace(/\D/g, '').length === 7
      ? form.cnae_principal_descricao.trim()
      : null;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-5">
      <PageHeader title="Dados cadastrais" />

      {slotPlataformaTopo && (
        <div data-testid="empresa-dados.plataforma-topo" className="flex min-w-0 flex-col gap-3">
          {slotPlataformaTopo}
        </div>
      )}

      {aviso && (
        <div data-testid="empresa-dados.aviso" aria-live="polite">
          <Notice tone={aviso.tom} onClose={() => setAviso(null)}>
            {aviso.texto}
          </Notice>
        </div>
      )}

      <form
        id={idForm}
        data-testid="empresa-dados.formulario"
        noValidate
        className="flex min-w-0 flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          salvar();
        }}
      >
        {/* IDENTIFICAÇÃO — 6+4+2 e 4+4+4 idêntico ao Macuxi ERP */}
        <section aria-labelledby={`${idForm}-identificacao`} className="flex min-w-0 flex-col gap-2">
          <h2 id={`${idForm}-identificacao`} className={CLASSE_TITULO_SECAO}>
            Identificação
          </h2>
          <div className={CLASSE_CARTAO_SECAO}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
              <CampoFormulario rotulo="Razão social" erro={erros.razao_social} className="sm:col-span-6">
                <input
                  data-testid="empresa-dados.campo-razao_social"
                  value={form.razao_social}
                  maxLength={MAXIMO.razao_social}
                  required
                  disabled={bloqueado}
                  aria-invalid={!!erros.razao_social || undefined}
                  onChange={(e) => mudar('razao_social', e.target.value)}
                  className={CLASSE_CAMPO_ENXUTO}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="Nome fantasia" className="sm:col-span-4">
                <input
                  data-testid="empresa-dados.campo-nome_fantasia"
                  value={dados.nome_fantasia ?? ''}
                  disabled
                  readOnly
                  className={CLASSE_CAMPO_ENXUTO}
                />
              </CampoFormulario>

              <div className="flex min-w-0 flex-col gap-1 sm:col-span-2">
                <span id={`${idForm}-rotulo-cnpj`} className={CLASSE_ROTULO_LEITURA}>
                  CNPJ
                </span>
                <p
                  data-testid="empresa-dados.campo-cnpj"
                  aria-labelledby={`${idForm}-rotulo-cnpj`}
                  className="m-0 flex min-h-[34px] items-center text-[14px] font-medium text-ink tabular-nums"
                >
                  {cnpjFormatado}
                </p>
              </div>

              <div className="flex min-w-0 items-end gap-2 sm:col-span-4">
                <CampoFormulario
                  rotulo="Inscrição estadual"
                  erro={erros.inscricao_estadual}
                  className="min-w-0 flex-1"
                >
                  <input
                    data-testid="empresa-dados.campo-inscricao_estadual"
                    value={isentoIe ? '' : form.inscricao_estadual}
                    placeholder={isentoIe ? '—' : undefined}
                    maxLength={MAXIMO.inscricao_estadual}
                    disabled={bloqueado || isentoIe}
                    aria-invalid={!!erros.inscricao_estadual || undefined}
                    onChange={(e) => {
                      ieAnteriorRef.current = e.target.value;
                      mudar('inscricao_estadual', e.target.value);
                    }}
                    className={CLASSE_CAMPO_ENXUTO}
                  />
                </CampoFormulario>
                <label className={CLASSE_CAIXA_ISENTO}>
                  <input
                    type="checkbox"
                    data-testid="empresa-dados.campo-inscricao_estadual_isento"
                    checked={isentoIe}
                    disabled={bloqueado}
                    onChange={(e) => alternarIsentoIe(e.target.checked)}
                    className="h-4 w-4 cursor-pointer rounded border-field accent-accent disabled:cursor-not-allowed"
                  />
                  <span>Isento</span>
                </label>
              </div>

              <CampoFormulario rotulo="Porte" erro={erros.porte} className="sm:col-span-4">
                <select
                  data-testid="empresa-dados.campo-porte"
                  value={form.porte}
                  disabled={bloqueado}
                  aria-invalid={!!erros.porte || undefined}
                  onChange={(e) => mudar('porte', e.target.value)}
                  className={CLASSE_CAMPO_ENXUTO}
                >
                  {OPCOES_PORTE_EMPRESA.map((op) => (
                    <option key={op.valor} value={op.valor}>
                      {op.rotulo}
                    </option>
                  ))}
                </select>
              </CampoFormulario>

              <CampoFormulario rotulo="Regime tributário" erro={erros.regime_tributario} className="sm:col-span-4">
                <select
                  data-testid="empresa-dados.campo-regime_tributario"
                  value={ehMei ? 'mei' : form.regime_tributario}
                  disabled={bloqueado || ehMei}
                  aria-invalid={!!erros.regime_tributario || undefined}
                  onChange={(e) => mudar('regime_tributario', e.target.value)}
                  className={CLASSE_CAMPO_ENXUTO}
                >
                  {opcoesRegimeVisiveis.map((op) => (
                    <option key={op.valor} value={op.valor}>
                      {op.rotulo}
                    </option>
                  ))}
                </select>
              </CampoFormulario>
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
                <CampoFormulario rotulo="CEP" erro={erros.cep} className="min-w-0 flex-1">
                  <input
                    data-testid="empresa-dados.campo-cep"
                    value={form.cep}
                    inputMode="numeric"
                    maxLength={MAXIMO.cep}
                    disabled={bloqueado || buscandoCep}
                    aria-invalid={!!erros.cep || undefined}
                    onChange={(e) => mudar('cep', e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      e.preventDefault();
                      void buscarCep();
                    }}
                    className={cx(CLASSE_CAMPO_ENXUTO, 'tabular-nums')}
                  />
                </CampoFormulario>
                <Button
                  type="button"
                  data-testid="empresa-dados.buscar-cep"
                  data-salvar="false"
                  className="shrink-0 rounded-md px-2.5 text-[13px] whitespace-nowrap"
                  disabled={bloqueado || buscandoCep}
                  onClick={() => void buscarCep()}
                >
                  {buscandoCep ? 'Buscando…' : 'Buscar CEP'}
                </Button>
              </div>

              <CampoFormulario rotulo="Logradouro" erro={erros.logradouro} className="sm:col-span-7">
                <input
                  data-testid="empresa-dados.campo-logradouro"
                  value={form.logradouro}
                  maxLength={MAXIMO.logradouro}
                  disabled={bloqueado}
                  aria-invalid={!!erros.logradouro || undefined}
                  onChange={(e) => mudar('logradouro', e.target.value)}
                  className={CLASSE_CAMPO_ENXUTO}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="Número" erro={erros.numero} className="sm:col-span-2">
                <input
                  data-testid="empresa-dados.campo-numero"
                  value={form.numero}
                  maxLength={MAXIMO.numero}
                  disabled={bloqueado}
                  aria-invalid={!!erros.numero || undefined}
                  onChange={(e) => mudar('numero', e.target.value)}
                  className={CLASSE_CAMPO_ENXUTO}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="Complemento" erro={erros.complemento} className="sm:col-span-3">
                <input
                  data-testid="empresa-dados.campo-complemento"
                  value={form.complemento}
                  maxLength={MAXIMO.complemento}
                  disabled={bloqueado}
                  aria-invalid={!!erros.complemento || undefined}
                  onChange={(e) => mudar('complemento', e.target.value)}
                  className={CLASSE_CAMPO_ENXUTO}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="Bairro" erro={erros.bairro} className="sm:col-span-3">
                <input
                  data-testid="empresa-dados.campo-bairro"
                  value={form.bairro}
                  maxLength={MAXIMO.bairro}
                  disabled={bloqueado}
                  aria-invalid={!!erros.bairro || undefined}
                  onChange={(e) => mudar('bairro', e.target.value)}
                  className={CLASSE_CAMPO_ENXUTO}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="Município" erro={erros.municipio} className="sm:col-span-3">
                <input
                  data-testid="empresa-dados.campo-municipio"
                  value={form.municipio}
                  maxLength={MAXIMO.municipio}
                  disabled={bloqueado}
                  aria-invalid={!!erros.municipio || undefined}
                  onChange={(e) => mudar('municipio', e.target.value)}
                  className={CLASSE_CAMPO_ENXUTO}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="Código IBGE" erro={erros.municipio_ibge} className="sm:col-span-2">
                <input
                  data-testid="empresa-dados.campo-municipio_ibge"
                  value={form.municipio_ibge}
                  inputMode="numeric"
                  maxLength={MAXIMO.municipio_ibge}
                  disabled={bloqueado}
                  aria-invalid={!!erros.municipio_ibge || undefined}
                  onChange={(e) => mudar('municipio_ibge', e.target.value)}
                  className={cx(CLASSE_CAMPO_ENXUTO, 'tabular-nums')}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="UF" erro={erros.uf} className="sm:col-span-1">
                <select
                  data-testid="empresa-dados.campo-uf"
                  value={form.uf}
                  disabled={bloqueado}
                  aria-invalid={!!erros.uf || undefined}
                  onChange={(e) => mudar('uf', e.target.value)}
                  className={CLASSE_CAMPO_ENXUTO}
                >
                  <option value="" />
                  {UFS_BRASIL.map((uf) => (
                    <option key={uf} value={uf}>
                      {uf}
                    </option>
                  ))}
                </select>
              </CampoFormulario>
            </div>
          </div>
        </section>

        {/* ATIVIDADES (CNAE) + CONTATO (+ LOGO quando existir) lado a lado no desktop */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <section
            aria-labelledby={`${idForm}-atividades`}
            className={cx('flex min-w-0 flex-col gap-2', temLogo ? 'lg:col-span-5' : 'lg:col-span-6')}
          >
            <h2 id={`${idForm}-atividades`} className={CLASSE_TITULO_SECAO}>
              Atividades (CNAE)
            </h2>
            <div className={cx(CLASSE_CARTAO_SECAO, 'flex flex-1 flex-col gap-4')}>
              <CampoFormulario rotulo="Principal" erro={erros.cnae_principal}>
                <input
                  data-testid="empresa-dados.campo-cnae_principal"
                  value={form.cnae_principal}
                  maxLength={MAXIMO.cnae_principal}
                  disabled={bloqueado}
                  aria-invalid={!!erros.cnae_principal || undefined}
                  onChange={(e) => mudar('cnae_principal', e.target.value)}
                  className={cx(CLASSE_CAMPO_ENXUTO, 'tabular-nums')}
                />
                {cnaeDescricaoVisivel && (
                  <span className="mt-1 text-[12px] leading-4 text-ink-2">{cnaeDescricaoVisivel}</span>
                )}
              </CampoFormulario>

              <CampoFormulario rotulo="Secundários" erro={erros.cnae_secundarios}>
                <textarea
                  data-testid="empresa-dados.campo-cnae_secundarios"
                  rows={3}
                  value={form.cnae_secundarios}
                  maxLength={MAXIMO.cnae_secundarios}
                  disabled={bloqueado}
                  aria-invalid={!!erros.cnae_secundarios || undefined}
                  onChange={(e) => mudar('cnae_secundarios', e.target.value)}
                  className={cx(CLASSE_CAMPO_ENXUTO, 'min-h-[84px] py-2')}
                />
              </CampoFormulario>
            </div>
          </section>

          <section
            aria-labelledby={`${idForm}-contato`}
            className={cx('flex min-w-0 flex-col gap-2', temLogo ? 'lg:col-span-4' : 'lg:col-span-6')}
          >
            <h2 id={`${idForm}-contato`} className={CLASSE_TITULO_SECAO}>
              Contato
            </h2>
            <div className={cx(CLASSE_CARTAO_SECAO, 'flex flex-1 flex-col gap-4')}>
              <CampoFormulario rotulo="E-mail" erro={erros.email}>
                <input
                  data-testid="empresa-dados.campo-email"
                  type="email"
                  inputMode="email"
                  value={form.email}
                  maxLength={MAXIMO.email}
                  disabled={bloqueado}
                  aria-invalid={!!erros.email || undefined}
                  onChange={(e) => mudar('email', e.target.value)}
                  className={CLASSE_CAMPO_ENXUTO}
                />
              </CampoFormulario>

              <CampoFormulario rotulo="Telefone" erro={erros.telefone}>
                <input
                  data-testid="empresa-dados.campo-telefone"
                  type="tel"
                  inputMode="tel"
                  value={form.telefone}
                  maxLength={MAXIMO.telefone}
                  disabled={bloqueado}
                  aria-invalid={!!erros.telefone || undefined}
                  onChange={(e) => mudar('telefone', e.target.value)}
                  className={cx(CLASSE_CAMPO_ENXUTO, 'tabular-nums')}
                />
              </CampoFormulario>
            </div>
          </section>

          {temLogo && (
            slotPlataformaMarca ? (
              <div data-testid="empresa-dados.plataforma-marca" className="flex min-w-0 flex-col lg:col-span-3">
                {slotPlataformaMarca}
              </div>
            ) : (
              <section aria-labelledby={`${idForm}-logo`} className="flex min-w-0 flex-col gap-2 lg:col-span-3">
                <h2 id={`${idForm}-logo`} className={CLASSE_TITULO_SECAO}>
                  Logo da empresa
                </h2>
                <div className={cx(CLASSE_CARTAO_SECAO, 'flex flex-1 items-center')}>
                  {logoErro ? (
                    <ErrorBlock message={logoErro} onRetry={aoTentarLogo} />
                  ) : logoUrl ? (
                    <img
                      src={logoUrl}
                      alt={rotuloDaLogo(dados.razao_social)}
                      className="max-h-20 max-w-full object-contain"
                    />
                  ) : null}
                </div>
              </section>
            )
          )}
        </div>

        {/* DADOS DA RECEITA — leitura pura dt/dd idêntica ao Macuxi ERP (IMG_4382) */}
        <section aria-labelledby={`${idForm}-receita`} className="flex min-w-0 flex-col gap-2">
          <h2 id={`${idForm}-receita`} className={CLASSE_TITULO_SECAO}>
            Dados da Receita
          </h2>
          <div className={CLASSE_CARTAO_SECAO}>
            <dl
              data-testid="empresa-dados.receita-leitura"
              className="m-0 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-5"
            >
              <div>
                <dt className="text-[11px] font-bold tracking-[0.04em] uppercase text-ink-2">Situação</dt>
                <dd className="m-0 mt-0.5 text-[14px] text-ink">{form.situacao_cadastral || '—'}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold tracking-[0.04em] uppercase text-ink-2">Data da situação</dt>
                <dd className="m-0 mt-0.5 text-[14px] text-ink tabular-nums">
                  {formatarDataCivilBr(form.situacao_cadastral_data) || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold tracking-[0.04em] uppercase text-ink-2">Abertura</dt>
                <dd className="m-0 mt-0.5 text-[14px] text-ink tabular-nums">
                  {formatarDataCivilBr(form.data_abertura) || '—'}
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

      {slotPlataformaExtras && (
        <div data-testid="empresa-dados.plataforma-extras" className="flex min-w-0 flex-col gap-5">
          {slotPlataformaExtras}
        </div>
      )}

      <RodapeFixo testId="empresa-dados.rodape">
        <Button
          type="submit"
          form={idForm}
          variant={alterados > 0 ? 'primary' : 'secondary'}
          data-testid="empresa-dados.salvar"
          disabled={bloqueado || alterados === 0}
        >
          {gravar.isPending ? 'Salvando…' : 'Salvar'}
        </Button>
        {dados.cnpj && (
          <Button
            type="button"
            data-testid="empresa-dados.receita"
            data-salvar="false"
            disabled={bloqueado}
            onClick={() => receita.mutate()}
          >
            {receita.isPending ? 'Consultando a Receita…' : 'Atualizar pela Receita'}
          </Button>
        )}
        <Button
          type="button"
          data-testid="empresa-dados.descartar"
          disabled={bloqueado || alterados === 0}
          onClick={descartar}
        >
          Descartar
        </Button>
        <span data-testid="empresa-dados.alterados" role="status" className="text-[13px] text-ink-2">
          {textoCamposAlteradosCadastro(alterados)}
        </span>
      </RodapeFixo>
    </div>
  );
}

export interface EmpresaDadosPageProps {
  /** Verdadeiro quando composta pela casca unificada para `super_admin` (dispensa `useSession` do BKO comum). */
  ehSuperAdmin?: boolean;
  /** Identificador da empresa/sessão ativa (renova a `queryKey` e o estado ao trocar de empresa no seletor). */
  chaveEmpresa?: string;
  /** Bloco opcional exibido logo abaixo do cabeçalho da página (ex.: `AvisoEmpresaCriada`). */
  slotPlataformaTopo?: ReactNode;
  /** Bloco opcional que substitui o cartão de logo somente leitura pelo editor de marca/logo da plataforma (ex.: `CartaoMarca`). */
  slotPlataformaMarca?: ReactNode;
  /** Blocos extras exclusivos da plataforma exibidos abaixo de Dados da Receita e acima do rodapé (ex.: `CartaoAdmins`, `CartaoMarca`). */
  slotPlataformaExtras?: ReactNode;
}

function DadosDaSessao({
  usuario,
  slotPlataformaTopo,
  slotPlataformaMarca,
  slotPlataformaExtras,
}: {
  usuario: string;
  slotPlataformaTopo?: ReactNode;
  slotPlataformaMarca?: ReactNode;
  slotPlataformaExtras?: ReactNode;
}) {
  const qc = useQueryClient();
  const ambiente = useAmbiente();
  const q = useQuery({
    queryKey: ['core', 'empresa-dados', usuario],
    queryFn: async () => EmpresaDadosSchema.parse(await api('/core/empresa/dados')),
  });
  const logo = useQuery({
    queryKey: ['core', 'empresa-logo', usuario],
    queryFn: async () => (await ambiente.logoDaEmpresa?.()) ?? null,
    enabled: !slotPlataformaMarca,
  });
  if (q.isError) return <ErrorBlock message={errorMessage(q.error)} onRetry={() => void q.refetch()} />;
  if (!q.data) return <LoadingBlock label="Carregando a empresa…" />;
  return (
    <FormularioEmpresaDados
      key={q.data.codigo}
      dados={q.data}
      logoUrl={logo.data ?? null}
      logoErro={logo.isError ? errorMessage(logo.error) : null}
      aoTentarLogo={() => void logo.refetch()}
      aoSalvarSucesso={() => void qc.invalidateQueries({ queryKey: ['core', 'empresa-dados', usuario] })}
      slotPlataformaTopo={slotPlataformaTopo}
      slotPlataformaMarca={slotPlataformaMarca}
      slotPlataformaExtras={slotPlataformaExtras}
    />
  );
}

export function EmpresaDadosPage({
  ehSuperAdmin = false,
  chaveEmpresa,
  slotPlataformaTopo,
  slotPlataformaMarca,
  slotPlataformaExtras,
}: EmpresaDadosPageProps = {}) {
  const { user } = useSession<{ id: string }>();
  const pode = usePode('acesso.portal');
  const chave = chaveEmpresa ?? user?.id ?? (ehSuperAdmin ? 'super-admin' : null);
  const autorizado = ehSuperAdmin || Boolean(user && pode);
  return autorizado && chave ? (
    <DadosDaSessao
      key={chave}
      usuario={chave}
      slotPlataformaTopo={slotPlataformaTopo}
      slotPlataformaMarca={slotPlataformaMarca}
      slotPlataformaExtras={slotPlataformaExtras}
    />
  ) : null;
}
