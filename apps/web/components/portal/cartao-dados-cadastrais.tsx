'use client';

/**
 * Superadmin `Empresa › Dados cadastrais` (T-0236 — paridade 1:1 com o Macuxi ERP e regra MENOS É MAIS):
 * - Formulário editável direto na página em grade de 12 colunas (sem gaveta lateral / Drawer):
 *   1) Cartão `Identificação`: CNPJ (só leitura), Razão social, Nome fantasia (editável para time Macuxi via rota da marca),
 *      Inscrição estadual.
 *   2) Cartão `Endereço`: CEP + botão `Buscar CEP` (`GET /api-proxy/portal/cep?cep=`, BrasilAPI + fallback ViaCEP, preenche
 *      Logradouro, Bairro, Município e UF sem gravar), Logradouro, Número, Complemento, Bairro, Município e UF.
 *   3) Cartão `Contato` (Telefone · E-mail) lado a lado com `Logo` (`marca`, quando fornecido).
 *   4) Cartão `Administradores` (`administradores`) na largura toda abaixo, quando fornecido (`timeMacuxi`).
 * - Barra fixa no rodapé da página (`RodapeFixo`): `Salvar`, `Descartar`, `Atualizar pela Receita` (quando há CNPJ) e
 *   contador discreto de campos alterados (`1 campo alterado` / `N campos alterados`).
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
  type DadosCadastraisEmpresa,
} from '@macuxi/platform-sdk';
import {
  Badge,
  Button,
  CampoFormulario,
  CLASSE_CAMPO,
  cx,
  ErrorBlock,
  LoadingBlock,
  Notice,
  Panel,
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
  formularioDoCadastro,
  formularioMudou,
  preencherVazios,
  ROTULOS_CADASTRO,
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
  cep: 9,
  telefone: 16,
  email: 254,
  inscricao_estadual: 20,
};

type Aviso = { texto: string; tom: NoticeTone } | null;

/** `podeEditarNomeFantasia`: só o time da Macuxi grava o nome fantasia (T-0182, RN-CORE-33); o admin do cliente o vê só leitura. */
export function CartaoDadosCadastrais({
  tenant,
  podeEditarNomeFantasia,
  marca,
  administradores,
}: {
  tenant: string;
  podeEditarNomeFantasia: boolean;
  /** Cartão Logo exibido lado a lado com o cartão Contato. */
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
        <Panel title={T.titulo} label={T.titulo}>
          <LoadingBlock label={T.buscandoDados} />
        </Panel>
      </div>
    );
  }

  if (q.isError) {
    return (
      <div data-testid="empresa-cadastro" className="flex min-w-0 flex-1 flex-col gap-4">
        <Panel title={T.titulo} label={T.titulo}>
          {cadastroIndisponivel(q.error) ? (
            <span data-testid="empresa-cadastro.indisponivel" className="text-[14px] text-ink-2">
              {TEXTO_INDISPONIVEL}
            </span>
          ) : (
            <ErrorBlock message={mensagemDoErro(q.error)} onRetry={() => void q.refetch()} />
          )}
        </Panel>
        {marca}
        {administradores}
      </div>
    );
  }

  return (
    <FormularioDoCadastro
      key={`${tenant}:${q.data.atualizado_em ?? ''}:${q.data.nome_fantasia ?? ''}`}
      tenant={tenant}
      dados={q.data}
      podeEditarNomeFantasia={podeEditarNomeFantasia}
      marca={marca}
      administradores={administradores}
    />
  );
}

/** Formulário editável direto na tela (grade 12 colunas: Identificação, Endereço + CEP, Contato + Logo, Administradores + RodapeFixo). */
export function FormularioDoCadastro({
  tenant,
  dados,
  podeEditarNomeFantasia,
  marca,
  administradores,
}: {
  tenant: string;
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
  const [avisoCep, setAvisoCep] = useState<Aviso>(null);
  const [buscandoReceita, setBuscandoReceita] = useState(false);
  const [buscandoCep, setBuscandoCep] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [porteVeioDaReceita, setPorteVeioDaReceita] = useState(false);

  const ieAnteriorRef = useRef(ehInscricaoEstadualIsenta(dados.inscricao_estadual) ? '' : (dados.inscricao_estadual ?? ''));
  const refAviso = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (aviso?.tom !== 'danger') return;
    refAviso.current?.scrollIntoView({ block: 'nearest' });
    refAviso.current?.focus({ preventScroll: true });
  }, [aviso]);

  const mudar = (c: CampoCadastro, v: string) => {
    const proximo = c === 'cep' && v.replace(/\D/g, '').length === 8 ? formatarCep(v) : v;
    setForm((f) => ({ ...f, [c]: proximo }));
    setErros((x) => ({ ...x, [c]: undefined }));
    if (c === 'cep') setAvisoCep(null);
  };

  const alternarIsentoIe = (marcar: boolean) => {
    const r = alternarIsentoInscricaoEstadualPortal(form.inscricao_estadual, ieAnteriorRef.current, marcar);
    ieAnteriorRef.current = r.ultimoNumerico;
    mudar('inscricao_estadual', r.inscricao_estadual);
  };

  const buscarCep = async () => {
    if (buscandoCep || salvando || buscandoReceita) return;
    setAvisoCep(null);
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
      setAvisoCep({ texto: T.cepPreenchido, tom: 'success' });
    } catch (x) {
      setAvisoCep({ texto: mensagemDoErro(x), tom: 'warning' });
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
      if (form.porte.trim() === '' && r.porte) {
        setPorteVeioDaReceita(true);
      }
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

  const descartar = () => {
    ieAnteriorRef.current = ehInscricaoEstadualIsenta(lido.inscricao_estadual) ? '' : lido.inscricao_estadual;
    setForm(lido);
    setNome(nomeSalvo);
    setErros({});
    setErroNome(null);
    setAviso(null);
    setAvisoCep(null);
    setPorteVeioDaReceita(false);
  };

  const salvar = async () => {
    if (bloqueado || totalAlterados === 0) return;
    setAviso(null);
    const c = corpoDoCadastro(form);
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
      setAvisoCep(null);
      setPorteVeioDaReceita(false);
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

  const cnpjFormatado = dados.cnpj ? mascararCnpj(dados.cnpj) : '';

  return (
    <div data-testid="empresa-cadastro" className="flex min-w-0 flex-1 flex-col gap-4">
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
        className="flex min-w-0 flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void salvar();
        }}
      >
        {/* Cartão Identificação (grade 12 colunas — MENOS É MAIS) */}
        <Panel title="Identificação" label="Identificação">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
            <CampoFormulario rotulo={ROTULOS_CADASTRO.cnpj} className="sm:col-span-3">
              <input
                data-testid="empresa-cadastro.campo-cnpj"
                className={CLASSE_CAMPO}
                value={cnpjFormatado}
                disabled
                readOnly
              />
            </CampoFormulario>

            <CampoFormulario rotulo={ROTULOS_CADASTRO.razao_social} erro={erros.razao_social} className="sm:col-span-5">
              <input
                data-testid="empresa-cadastro.campo-razao_social"
                className={CLASSE_CAMPO}
                maxLength={MAXIMO.razao_social}
                required
                disabled={bloqueado}
                aria-invalid={erros.razao_social ? true : undefined}
                value={form.razao_social}
                onChange={(e) => mudar('razao_social', e.target.value)}
              />
            </CampoFormulario>

            {podeEditarNomeFantasia ? (
              <CampoFormulario
                rotulo={ROTULOS_CADASTRO.nome_fantasia}
                opcional
                erro={erroNome ?? undefined}
                className="sm:col-span-4"
              >
                <input
                  data-testid="empresa-cadastro.campo-nome_fantasia"
                  className={CLASSE_CAMPO}
                  maxLength={MAX_NOME_FANTASIA}
                  disabled={bloqueado}
                  aria-invalid={erroNome ? true : undefined}
                  value={nome}
                  onChange={(e) => {
                    setNome(e.target.value);
                    setErroNome(null);
                  }}
                />
              </CampoFormulario>
            ) : (
              <CampoFormulario rotulo={ROTULOS_CADASTRO.nome_fantasia} className="sm:col-span-4">
                <input
                  data-testid="empresa-cadastro.campo-nome_fantasia"
                  className={CLASSE_CAMPO}
                  value={dados.nome_fantasia ?? ''}
                  disabled
                  readOnly
                />
              </CampoFormulario>
            )}

            <div className="flex min-w-0 items-start gap-3 sm:col-span-5">
              <CampoFormulario
                rotulo={ROTULOS_CADASTRO.inscricao_estadual}
                opcional
                erro={erros.inscricao_estadual}
                className="min-w-0 flex-1"
              >
                <input
                  data-testid="empresa-cadastro.campo-inscricao_estadual"
                  className={CLASSE_CAMPO}
                  maxLength={MAXIMO.inscricao_estadual}
                  disabled={bloqueado || isentoIe}
                  aria-invalid={erros.inscricao_estadual ? true : undefined}
                  value={form.inscricao_estadual}
                  onChange={(e) => {
                    ieAnteriorRef.current = e.target.value;
                    mudar('inscricao_estadual', e.target.value);
                  }}
                />
              </CampoFormulario>
              <label className="mt-[23px] inline-flex h-[42px] shrink-0 cursor-pointer items-center gap-2 text-[13px] font-medium text-ink select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  data-testid="empresa-cadastro.campo-inscricao_estadual_isento"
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
                rotulo={ROTULOS_CADASTRO.porte}
                opcional
                erro={erros.porte}
                className="min-w-0 flex-1"
              >
                <select
                  data-testid="empresa-cadastro.campo-porte"
                  className={CLASSE_CAMPO}
                  disabled={bloqueado}
                  aria-invalid={erros.porte ? true : undefined}
                  value={form.porte}
                  onChange={(e) => {
                    setPorteVeioDaReceita(false);
                    mudar('porte', e.target.value);
                  }}
                >
                  {OPCOES_PORTE_EMPRESA.map((op) => (
                    <option key={op.valor} value={op.valor}>
                      {op.rotulo}
                    </option>
                  ))}
                </select>
              </CampoFormulario>
              {porteVeioDaReceita && (
                <div className="mt-[23px] flex h-[42px] shrink-0 items-center" data-testid="empresa-cadastro.selo-porte-receita">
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
                <CampoFormulario rotulo={ROTULOS_CADASTRO.cep} opcional erro={erros.cep} className="min-w-0 flex-1">
                  <input
                    data-testid="empresa-cadastro.campo-cep"
                    className={CLASSE_CAMPO}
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
                </CampoFormulario>
                <Button
                  type="button"
                  data-testid="empresa-cadastro.buscar-cep"
                  data-salvar="false"
                  className="shrink-0 whitespace-nowrap"
                  disabled={bloqueado || buscandoCep}
                  onClick={() => void buscarCep()}
                >
                  {buscandoCep ? T.buscandoCep : T.buscarCep}
                </Button>
              </div>

              <CampoFormulario
                rotulo={ROTULOS_CADASTRO.logradouro}
                opcional
                erro={erros.logradouro}
                className="sm:col-span-6"
              >
                <input
                  data-testid="empresa-cadastro.campo-logradouro"
                  className={CLASSE_CAMPO}
                  maxLength={MAXIMO.logradouro}
                  disabled={bloqueado}
                  aria-invalid={erros.logradouro ? true : undefined}
                  value={form.logradouro}
                  onChange={(e) => mudar('logradouro', e.target.value)}
                />
              </CampoFormulario>

              <CampoFormulario
                rotulo={ROTULOS_CADASTRO.numero}
                opcional
                erro={erros.numero}
                className="sm:col-span-2"
              >
                <input
                  data-testid="empresa-cadastro.campo-numero"
                  className={CLASSE_CAMPO}
                  maxLength={MAXIMO.numero}
                  disabled={bloqueado}
                  aria-invalid={erros.numero ? true : undefined}
                  value={form.numero}
                  onChange={(e) => mudar('numero', e.target.value)}
                />
              </CampoFormulario>

              <CampoFormulario
                rotulo={ROTULOS_CADASTRO.complemento}
                opcional
                erro={erros.complemento}
                className="sm:col-span-3"
              >
                <input
                  data-testid="empresa-cadastro.campo-complemento"
                  className={CLASSE_CAMPO}
                  maxLength={MAXIMO.complemento}
                  disabled={bloqueado}
                  aria-invalid={erros.complemento ? true : undefined}
                  value={form.complemento}
                  onChange={(e) => mudar('complemento', e.target.value)}
                />
              </CampoFormulario>

              <CampoFormulario
                rotulo={ROTULOS_CADASTRO.bairro}
                opcional
                erro={erros.bairro}
                className="sm:col-span-4"
              >
                <input
                  data-testid="empresa-cadastro.campo-bairro"
                  className={CLASSE_CAMPO}
                  maxLength={MAXIMO.bairro}
                  disabled={bloqueado}
                  aria-invalid={erros.bairro ? true : undefined}
                  value={form.bairro}
                  onChange={(e) => mudar('bairro', e.target.value)}
                />
              </CampoFormulario>

              <CampoFormulario
                rotulo={ROTULOS_CADASTRO.municipio}
                opcional
                erro={erros.municipio}
                className="sm:col-span-3"
              >
                <input
                  data-testid="empresa-cadastro.campo-municipio"
                  className={CLASSE_CAMPO}
                  maxLength={MAXIMO.municipio}
                  disabled={bloqueado}
                  aria-invalid={erros.municipio ? true : undefined}
                  value={form.municipio}
                  onChange={(e) => mudar('municipio', e.target.value)}
                />
              </CampoFormulario>

              <CampoFormulario rotulo={ROTULOS_CADASTRO.uf} opcional erro={erros.uf} className="sm:col-span-2">
                <select
                  data-testid="empresa-cadastro.campo-uf"
                  className={CLASSE_CAMPO}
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
              </CampoFormulario>
            </div>

            {avisoCep && (
              <div data-testid="empresa-cadastro.aviso-cep" aria-live="polite">
                <Notice tone={avisoCep.tom} onClose={() => setAvisoCep(null)}>
                  {avisoCep.texto}
                </Notice>
              </div>
            )}
          </div>
        </Panel>

        {/* Cartão Contato lado a lado com o cartão Logo (quando fornecido; senão Contato preenche 12 colunas) */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className={cx('min-w-0', marca ? 'lg:col-span-7' : 'lg:col-span-12')}>
            <Panel title="Contato" label="Contato" className="h-full">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <CampoFormulario
                  rotulo={ROTULOS_CADASTRO.telefone}
                  opcional
                  erro={erros.telefone}
                  className="sm:col-span-5"
                >
                  <input
                    data-testid="empresa-cadastro.campo-telefone"
                    className={CLASSE_CAMPO}
                    type="tel"
                    inputMode="tel"
                    maxLength={MAXIMO.telefone}
                    disabled={bloqueado}
                    aria-invalid={erros.telefone ? true : undefined}
                    value={form.telefone}
                    onChange={(e) => mudar('telefone', e.target.value)}
                  />
                </CampoFormulario>

                <CampoFormulario
                  rotulo={ROTULOS_CADASTRO.email}
                  opcional
                  erro={erros.email}
                  className="sm:col-span-7"
                >
                  <input
                    data-testid="empresa-cadastro.campo-email"
                    className={CLASSE_CAMPO}
                    type="email"
                    inputMode="email"
                    maxLength={MAXIMO.email}
                    disabled={bloqueado}
                    aria-invalid={erros.email ? true : undefined}
                    value={form.email}
                    onChange={(e) => mudar('email', e.target.value)}
                  />
                </CampoFormulario>
              </div>
            </Panel>
          </div>
          {marca && <div className="min-w-0 lg:col-span-5">{marca}</div>}
        </div>
      </form>

      {/* Cartão Administradores na largura toda abaixo (quando timeMacuxi) */}
      {administradores}

      {/* Barra de ações fixa no rodapé da página (paridade 1:1 com o ERP) */}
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
        {totalAlterados > 0 && (
          <Button
            type="button"
            data-testid="empresa-cadastro.descartar"
            disabled={bloqueado}
            onClick={descartar}
          >
            {T.descartar}
          </Button>
        )}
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
        <span data-testid="empresa-cadastro.alterados" role="status" className="text-[13px] text-ink-2">
          {textoCamposAlterados(totalAlterados)}
        </span>
      </RodapeFixo>
    </div>
  );
}
