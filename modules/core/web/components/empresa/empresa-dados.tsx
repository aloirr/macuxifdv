'use client';

/**
 * BKO `Empresa › Dados cadastrais` (Simulação Enxuta v4 — paridade 100% com o Macuxi ERP e regra MENOS É MAIS):
 * - Zero cartão dentro de cartão: títulos de seção em caixa alta fora/acima de cada cartão (`IDENTIFICAÇÃO`,
 *   `ENDEREÇO`, `CONTATO`, `LOGO DA EMPRESA`).
 * - `IDENTIFICAÇÃO` (grade 12 col):
 *   - Linha 1: `Razão social` (6 col) · `Nome fantasia` (4 col) · `CNPJ` (2 col, leitura com `tabular-nums`, sem `font-mono`).
 *   - Linha 2: `Inscrição estadual` + checkbox `Isento` (exibe `—` no input desabilitado quando `Isento` marcado,
 *     preservando `'ISENTO'` no envio à API) (6 col) · `Porte` (sem selo verde `Veio da Receita`) (6 col).
 * - `ENDEREÇO` (grade 12 col): `CEP` + `Buscar CEP` (3 col) · `Logradouro` (7 col) · `Número` (2 col) /
 *   `Complemento` (3 col) · `Bairro` (3 col) · `Município` (4 col) · `UF` (2 col). Feedback do CEP só por toast/erro.
 * - Rótulos limpos (sem `(opcional)` repetido), bordas retangulares limpas (`rounded-md`) e `RodapeFixo` estático no mobile.
 */
import { useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatarDocumento } from '@macuxi/comum/documento';
import { formatarCep, UFS_BRASIL } from '@macuxi/comum/endereco';
import {
  ConsultaCnpjRespostaSchema,
  ehInscricaoEstadualIsenta,
  OPCOES_PORTE_EMPRESA,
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
  cep: 9,
  telefone: 16,
  email: 254,
  inscricao_estadual: 20,
};

const CLASSE_TITULO_SECAO = 'm-0 text-[12px] font-bold tracking-[0.05em] uppercase text-accent-ink';
const CLASSE_CARTAO_SECAO = 'rounded-lg border border-line bg-surface p-4 sm:p-5';
const CLASSE_CAMPO_ENXUTO = cx(CLASSE_CAMPO, 'rounded-md');

function formInicial(dados: EmpresaDados): FormEmpresaCadastro {
  return {
    razao_social: dados.razao_social ?? '',
    logradouro: dados.logradouro ?? '',
    numero: dados.numero ?? '',
    complemento: dados.complemento ?? '',
    bairro: dados.bairro ?? '',
    municipio: dados.municipio ?? '',
    uf: dados.uf ?? '',
    cep: dados.cep ? (dados.cep.replace(/\D/g, '').length === 8 ? formatarCep(dados.cep) : dados.cep) : '',
    telefone: dados.telefone ?? '',
    email: dados.email ?? '',
    inscricao_estadual: dados.inscricao_estadual ?? '',
    porte: dados.porte ?? '',
  };
}

type Aviso = { tom: NoticeTone; texto: string } | null;

function FormularioEmpresaDados({
  dados,
  logoUrl,
  logoErro,
  aoTentarLogo,
  aoSalvarSucesso,
}: {
  dados: EmpresaDados;
  logoUrl: string | null;
  logoErro: string | null;
  aoTentarLogo: () => void;
  aoSalvarSucesso: () => void;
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
        (c) => atual[c].trim() === '' && proximo[c].trim() !== '',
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
        uf: corpo.uf ?? '',
        cep: corpo.cep ? (corpo.cep.replace(/\D/g, '').length === 8 ? formatarCep(corpo.cep) : corpo.cep) : '',
        telefone: corpo.telefone ?? '',
        email: corpo.email ?? '',
        inscricao_estadual: corpo.inscricao_estadual ?? '',
        porte: corpo.porte ?? '',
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

  const mudar = (campo: CampoEmpresaCadastro, valor: string) => {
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
    const corpo = EmpresaCadastroGravarSchema.safeParse(form);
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

  const temLogo = Boolean(logoErro || logoUrl);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-5">
      <PageHeader title="Dados cadastrais" />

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
        {/* IDENTIFICAÇÃO — título em caixa alta fora/acima do cartão (zero cartão aninhado) */}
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

              <CampoFormulario rotulo="CNPJ" className="sm:col-span-2">
                <input
                  data-testid="empresa-dados.campo-cnpj"
                  value={dados.cnpj ? formatarDocumento(dados.cnpj) : '—'}
                  disabled
                  readOnly
                  className={cx(CLASSE_CAMPO_ENXUTO, 'px-2.5 text-[14px] tabular-nums')}
                />
              </CampoFormulario>

              <div className="flex min-w-0 items-start gap-3 sm:col-span-6">
                <CampoFormulario
                  rotulo="Inscrição estadual"
                  erro={erros.inscricao_estadual}
                  className="min-w-0 flex-1"
                >
                  <input
                    data-testid="empresa-dados.campo-inscricao_estadual"
                    value={isentoIe ? '—' : form.inscricao_estadual}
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
                <label className="mt-[23px] inline-flex h-[42px] shrink-0 cursor-pointer items-center gap-2 text-[13px] font-medium text-ink select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    data-testid="empresa-dados.campo-inscricao_estadual_isento"
                    checked={isentoIe}
                    disabled={bloqueado}
                    onChange={(e) => alternarIsentoIe(e.target.checked)}
                    className="h-4 w-4 cursor-pointer rounded border-field accent-accent disabled:cursor-not-allowed"
                  />
                  Isento
                </label>
              </div>

              <CampoFormulario rotulo="Porte" erro={erros.porte} className="sm:col-span-6">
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
            </div>
          </div>
        </section>

        {/* ENDEREÇO — grade 12 colunas em 2 linhas cheias */}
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

              <CampoFormulario rotulo="Município" erro={erros.municipio} className="sm:col-span-4">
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

              <CampoFormulario rotulo="UF" erro={erros.uf} className="sm:col-span-2">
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

        {/* CONTATO lado a lado com LOGO DA EMPRESA (quando existir; senão CONTATO ocupa 12 colunas) */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <section
            aria-labelledby={`${idForm}-contato`}
            className={cx('flex min-w-0 flex-col gap-2', temLogo ? 'lg:col-span-8' : 'lg:col-span-12')}
          >
            <h2 id={`${idForm}-contato`} className={CLASSE_TITULO_SECAO}>
              Contato
            </h2>
            <div className={cx(CLASSE_CARTAO_SECAO, 'flex-1')}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <CampoFormulario rotulo="Telefone" erro={erros.telefone} className="sm:col-span-5">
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
                <CampoFormulario rotulo="E-mail" erro={erros.email} className="sm:col-span-7">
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
              </div>
            </div>
          </section>

          {temLogo && (
            <section aria-labelledby={`${idForm}-logo`} className="flex min-w-0 flex-col gap-2 lg:col-span-4">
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
          )}
        </div>
      </form>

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
        {alterados > 0 && (
          <Button
            type="button"
            data-testid="empresa-dados.descartar"
            disabled={bloqueado}
            onClick={descartar}
          >
            Descartar
          </Button>
        )}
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
        <span data-testid="empresa-dados.alterados" role="status" className="text-[13px] text-ink-2">
          {textoCamposAlteradosCadastro(alterados)}
        </span>
      </RodapeFixo>
    </div>
  );
}

function DadosDaSessao({ usuario }: { usuario: string }) {
  const qc = useQueryClient();
  const ambiente = useAmbiente();
  const q = useQuery({
    queryKey: ['core', 'empresa-dados', usuario],
    queryFn: async () => EmpresaDadosSchema.parse(await api('/core/empresa/dados')),
  });
  const logo = useQuery({
    queryKey: ['core', 'empresa-logo', usuario],
    queryFn: async () => (await ambiente.logoDaEmpresa?.()) ?? null,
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
    />
  );
}

export function EmpresaDadosPage() {
  const { user } = useSession<{ id: string }>();
  const pode = usePode('acesso.portal');
  return user && pode ? <DadosDaSessao key={user.id} usuario={user.id} /> : null;
}
