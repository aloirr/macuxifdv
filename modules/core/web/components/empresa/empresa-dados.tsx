'use client';

/**
 * BKO `Empresa › Dados cadastrais` (T-0236 — paridade 1:1 com o Macuxi ERP e regra MENOS É MAIS):
 * - Formulário editável direto na tela em grade de 12 colunas (sem gaveta lateral / Drawer):
 *   1) Cartão `Identificação`: CNPJ (só leitura), Razão social, Nome fantasia (só leitura no BKO), Inscrição estadual.
 *   2) Cartão `Endereço`: CEP + botão `Buscar CEP` (`GET /core/cep?cep=`, BrasilAPI + fallback ViaCEP, preenche Logradouro,
 *      Bairro, Município e UF sem gravar), Logradouro, Número, Complemento, Bairro, Município e UF.
 *   3) Cartão `Contato` (Telefone · E-mail) lado a lado com `Logo` (quando a empresa tem logo cadastrada).
 * - Barra fixa no rodapé da página (`RodapeFixo`): `Salvar`, `Descartar`, `Atualizar pela Receita` (quando há CNPJ)
 *   e contador discreto de campos alterados.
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
  Badge,
  Button,
  CampoFormulario,
  CLASSE_CAMPO,
  cx,
  ErrorBlock,
  LoadingBlock,
  Notice,
  PageHeader,
  Panel,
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
  const [avisoCep, setAvisoCep] = useState<Aviso>(null);
  const [buscandoCep, setBuscandoCep] = useState(false);
  const [porteVeioDaReceita, setPorteVeioDaReceita] = useState(false);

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
      if (atual.porte.trim() === '' && r.porte) {
        setPorteVeioDaReceita(true);
      }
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
      setAvisoCep(null);
      setPorteVeioDaReceita(false);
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
    if (campo === 'cep') setAvisoCep(null);
  };

  const alternarIsentoIe = (marcar: boolean) => {
    const r = alternarIsentoInscricaoEstadual(form.inscricao_estadual, ieAnteriorRef.current, marcar);
    ieAnteriorRef.current = r.ultimoNumerico;
    mudar('inscricao_estadual', r.inscricao_estadual);
  };

  const buscarCep = async () => {
    if (buscandoCep || bloqueado) return;
    setAvisoCep(null);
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
      setAvisoCep({
        tom: 'success',
        texto: 'Endereço preenchido pelo CEP. Confira e salve.',
      });
    } catch (erro) {
      setAvisoCep({ tom: 'warning', texto: errorMessage(erro) });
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
    setAvisoCep(null);
    setPorteVeioDaReceita(false);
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
        className="flex min-w-0 flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          salvar();
        }}
      >
        {/* Cartão Identificação (grade 12 colunas — MENOS É MAIS) */}
        <Panel title="Identificação" label="Identificação">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
            <CampoFormulario rotulo="CNPJ" className="sm:col-span-3">
              <input
                data-testid="empresa-dados.campo-cnpj"
                value={formatarDocumento(dados.cnpj)}
                disabled
                readOnly
                className={CLASSE_CAMPO}
              />
            </CampoFormulario>
            <CampoFormulario rotulo="Razão social" erro={erros.razao_social} className="sm:col-span-5">
              <input
                data-testid="empresa-dados.campo-razao_social"
                value={form.razao_social}
                maxLength={MAXIMO.razao_social}
                required
                disabled={bloqueado}
                aria-invalid={!!erros.razao_social || undefined}
                onChange={(e) => mudar('razao_social', e.target.value)}
                className={CLASSE_CAMPO}
              />
            </CampoFormulario>
            <CampoFormulario rotulo="Nome fantasia" className="sm:col-span-4">
              <input
                data-testid="empresa-dados.campo-nome_fantasia"
                value={dados.nome_fantasia ?? ''}
                disabled
                readOnly
                className={CLASSE_CAMPO}
              />
            </CampoFormulario>
            <div className="flex min-w-0 items-start gap-3 sm:col-span-5">
              <CampoFormulario
                rotulo="Inscrição estadual"
                opcional
                erro={erros.inscricao_estadual}
                className="min-w-0 flex-1"
              >
                <input
                  data-testid="empresa-dados.campo-inscricao_estadual"
                  value={form.inscricao_estadual}
                  maxLength={MAXIMO.inscricao_estadual}
                  disabled={bloqueado || isentoIe}
                  aria-invalid={!!erros.inscricao_estadual || undefined}
                  onChange={(e) => {
                    ieAnteriorRef.current = e.target.value;
                    mudar('inscricao_estadual', e.target.value);
                  }}
                  className={CLASSE_CAMPO}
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
            <div className="flex min-w-0 items-start gap-2 sm:col-span-7">
              <CampoFormulario
                rotulo="Tipo de empresa (Porte)"
                opcional
                erro={erros.porte}
                className="min-w-0 flex-1"
              >
                <select
                  data-testid="empresa-dados.campo-porte"
                  value={form.porte}
                  disabled={bloqueado}
                  aria-invalid={!!erros.porte || undefined}
                  onChange={(e) => {
                    setPorteVeioDaReceita(false);
                    mudar('porte', e.target.value);
                  }}
                  className={CLASSE_CAMPO}
                >
                  {OPCOES_PORTE_EMPRESA.map((op) => (
                    <option key={op.valor} value={op.valor}>
                      {op.rotulo}
                    </option>
                  ))}
                </select>
              </CampoFormulario>
              {porteVeioDaReceita && (
                <div className="mt-[23px] flex h-[42px] shrink-0 items-center" data-testid="empresa-dados.selo-porte-receita">
                  <Badge tone="success">Veio da Receita</Badge>
                </div>
              )}
            </div>
          </div>
        </Panel>

        {/* Cartão Endereço (grade 12 colunas com CEP + botão Buscar CEP) */}
        <Panel title="Endereço" label="Endereço">
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="flex items-end gap-2 sm:col-span-4">
                <CampoFormulario rotulo="CEP" opcional erro={erros.cep} className="min-w-0 flex-1">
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
                    className={CLASSE_CAMPO}
                  />
                </CampoFormulario>
                <Button
                  type="button"
                  data-testid="empresa-dados.buscar-cep"
                  data-salvar="false"
                  className="shrink-0 whitespace-nowrap"
                  disabled={bloqueado || buscandoCep}
                  onClick={() => void buscarCep()}
                >
                  {buscandoCep ? 'Buscando…' : 'Buscar CEP'}
                </Button>
              </div>
              <CampoFormulario rotulo="Logradouro" opcional erro={erros.logradouro} className="sm:col-span-6">
                <input
                  data-testid="empresa-dados.campo-logradouro"
                  value={form.logradouro}
                  maxLength={MAXIMO.logradouro}
                  disabled={bloqueado}
                  aria-invalid={!!erros.logradouro || undefined}
                  onChange={(e) => mudar('logradouro', e.target.value)}
                  className={CLASSE_CAMPO}
                />
              </CampoFormulario>
              <CampoFormulario rotulo="Número" opcional erro={erros.numero} className="sm:col-span-2">
                <input
                  data-testid="empresa-dados.campo-numero"
                  value={form.numero}
                  maxLength={MAXIMO.numero}
                  disabled={bloqueado}
                  aria-invalid={!!erros.numero || undefined}
                  onChange={(e) => mudar('numero', e.target.value)}
                  className={CLASSE_CAMPO}
                />
              </CampoFormulario>
              <CampoFormulario rotulo="Complemento" opcional erro={erros.complemento} className="sm:col-span-3">
                <input
                  data-testid="empresa-dados.campo-complemento"
                  value={form.complemento}
                  maxLength={MAXIMO.complemento}
                  disabled={bloqueado}
                  aria-invalid={!!erros.complemento || undefined}
                  onChange={(e) => mudar('complemento', e.target.value)}
                  className={CLASSE_CAMPO}
                />
              </CampoFormulario>
              <CampoFormulario rotulo="Bairro" opcional erro={erros.bairro} className="sm:col-span-4">
                <input
                  data-testid="empresa-dados.campo-bairro"
                  value={form.bairro}
                  maxLength={MAXIMO.bairro}
                  disabled={bloqueado}
                  aria-invalid={!!erros.bairro || undefined}
                  onChange={(e) => mudar('bairro', e.target.value)}
                  className={CLASSE_CAMPO}
                />
              </CampoFormulario>
              <CampoFormulario rotulo="Município" opcional erro={erros.municipio} className="sm:col-span-3">
                <input
                  data-testid="empresa-dados.campo-municipio"
                  value={form.municipio}
                  maxLength={MAXIMO.municipio}
                  disabled={bloqueado}
                  aria-invalid={!!erros.municipio || undefined}
                  onChange={(e) => mudar('municipio', e.target.value)}
                  className={CLASSE_CAMPO}
                />
              </CampoFormulario>
              <CampoFormulario rotulo="UF" opcional erro={erros.uf} className="sm:col-span-2">
                <select
                  data-testid="empresa-dados.campo-uf"
                  value={form.uf}
                  disabled={bloqueado}
                  aria-invalid={!!erros.uf || undefined}
                  onChange={(e) => mudar('uf', e.target.value)}
                  className={CLASSE_CAMPO}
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
            {avisoCep && (
              <div data-testid="empresa-dados.aviso-cep" aria-live="polite">
                <Notice tone={avisoCep.tom} onClose={() => setAvisoCep(null)}>
                  {avisoCep.texto}
                </Notice>
              </div>
            )}
          </div>
        </Panel>

        {/* Cartão Contato lado a lado com Logo (quando existir; senão Contato preenche 12 colunas) */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className={cx('min-w-0', temLogo ? 'lg:col-span-8' : 'lg:col-span-12')}>
            <Panel title="Contato" label="Contato" className="h-full">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <CampoFormulario rotulo="Telefone" opcional erro={erros.telefone} className="sm:col-span-5">
                  <input
                    data-testid="empresa-dados.campo-telefone"
                    type="tel"
                    inputMode="tel"
                    value={form.telefone}
                    maxLength={MAXIMO.telefone}
                    disabled={bloqueado}
                    aria-invalid={!!erros.telefone || undefined}
                    onChange={(e) => mudar('telefone', e.target.value)}
                    className={CLASSE_CAMPO}
                  />
                </CampoFormulario>
                <CampoFormulario rotulo="E-mail" opcional erro={erros.email} className="sm:col-span-7">
                  <input
                    data-testid="empresa-dados.campo-email"
                    type="email"
                    inputMode="email"
                    value={form.email}
                    maxLength={MAXIMO.email}
                    disabled={bloqueado}
                    aria-invalid={!!erros.email || undefined}
                    onChange={(e) => mudar('email', e.target.value)}
                    className={CLASSE_CAMPO}
                  />
                </CampoFormulario>
              </div>
            </Panel>
          </div>

          {temLogo && (
            <div className="min-w-0 lg:col-span-4">
              {logoErro ? (
                <Panel title="Logo" label="Logo" className="h-full">
                  <ErrorBlock message={logoErro} onRetry={aoTentarLogo} />
                </Panel>
              ) : logoUrl ? (
                <Panel title="Logo" label="Logo" className="h-full">
                  <img
                    src={logoUrl}
                    alt={rotuloDaLogo(dados.razao_social)}
                    className="max-h-20 max-w-full object-contain"
                  />
                </Panel>
              ) : null}
            </div>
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
