'use client';

/**
 * Bloco de endereço com cascata oficial IBGE (UF → Município → Bairro) — Frente B, paridade 1:1 FDV = Macuxi ERP:
 * - Exibe Código UF (2 dígitos) e Código Município IBGE (7 dígitos);
 * - Quando `tem_malha_bairros === true`, oferece seleção dos bairros oficiais do IBGE;
 * - Quando `tem_malha_bairros === false` (ou sem município IBGE selecionado), libera digitação livre do bairro;
 * - Para Cobrança e Entrega: checkbox `Mesmo endereço principal` + botão `Copiar do endereço principal`.
 * Grade de 12 colunas (`MENOS É MAIS`): totalmente preenchida na horizontal no desktop, empilhada no mobile.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@macuxi/platform-sdk/web';
import { somenteDigitos } from '@macuxi/comum';
import { UFS_BRASIL } from '@macuxi/comum/endereco';
import { aplicarMascara, Button, CampoFormulario, CLASSE_CAMPO, propsDoInputComMascara } from '@macuxi/ui/web';
import {
  ListaBairrosIbgeSchema,
  ListaMunicipiosIbgeSchema,
  ListaUfsIbgeSchema,
} from '../../../contracts';
import type { EnderecoFormularioIbge, TipoTresEnderecos } from '../../../domain';

export interface PropsBlocoEnderecoIbge {
  tipo: TipoTresEnderecos;
  titulo: string;
  valor: EnderecoFormularioIbge;
  aoMudar: (proximo: EnderecoFormularioIbge) => void;
  /** TestIDs opcionais para manter compatibilidade com os testes do endereço principal. */
  testIdPrefixo: string;
  /** Para campos do endereço principal que já têm testId específico (ex.: `core.pre_cadastros.form.campo.<c>`). */
  testIdCampo?: (campo: 'cep' | 'logradouro' | 'numero' | 'complemento' | 'uf' | 'cidade' | 'bairro' | 'codigo_uf' | 'codigo_municipio') => string;
  /** Erros por campo (opcional, usado no principal). */
  erros?: Partial<Record<'cep' | 'logradouro' | 'numero' | 'bairro' | 'cidade' | 'uf', string>>;
  aoSairCampo?: (campo: 'cep' | 'logradouro' | 'numero' | 'bairro' | 'cidade' | 'uf') => void;
  opcional?: boolean;
  /** Controle "Mesmo endereço principal" + botão "Copiar do endereço principal" (Cobrança e Entrega). */
  mesmoQuePrincipal?: boolean;
  aoAlternarMesmoQuePrincipal?: (marcado: boolean) => void;
  aoCopiarDoPrincipal?: () => void;
}

export function BlocoEnderecoIbge({
  tipo,
  titulo,
  valor,
  aoMudar,
  testIdPrefixo,
  testIdCampo,
  erros = {},
  aoSairCampo,
  opcional = true,
  mesmoQuePrincipal = false,
  aoAlternarMesmoQuePrincipal,
  aoCopiarDoPrincipal,
}: PropsBlocoEnderecoIbge) {
  const tid = (c: 'cep' | 'logradouro' | 'numero' | 'complemento' | 'uf' | 'cidade' | 'bairro' | 'codigo_uf' | 'codigo_municipio') =>
    testIdCampo ? testIdCampo(c) : `${testIdPrefixo}.${c}`;

  const ufsQuery = useQuery({
    queryKey: ['core', 'ibge', 'ufs'],
    queryFn: async () => ListaUfsIbgeSchema.parse(await api<unknown>('/core/ibge/ufs')).itens,
    staleTime: 24 * 60 * 60 * 1000,
    retry: false,
  });

  const ufSelecionada = valor.uf.trim().toUpperCase();
  const municipiosQuery = useQuery({
    queryKey: ['core', 'ibge', 'municipios', ufSelecionada],
    enabled: /^[A-Z]{2}$/.test(ufSelecionada) && !mesmoQuePrincipal,
    queryFn: async () => ListaMunicipiosIbgeSchema.parse(await api<unknown>(`/core/ibge/ufs/${ufSelecionada}/municipios`)),
    staleTime: 24 * 60 * 60 * 1000,
    retry: false,
  });

  const municipios = municipiosQuery.data?.itens ?? [];
  const municipioAtual = useMemo(
    () =>
      municipios.find((m) => m.codigo === valor.codigo_municipio) ??
      municipios.find((m) => m.nome.toLowerCase() === valor.municipio.trim().toLowerCase()) ??
      null,
    [municipios, valor.codigo_municipio, valor.municipio],
  );
  const codigoMunicipioAtivo = valor.codigo_municipio || municipioAtual?.codigo || '';

  const bairrosQuery = useQuery({
    queryKey: ['core', 'ibge', 'bairros', codigoMunicipioAtivo],
    enabled: /^[0-9]{7}$/.test(codigoMunicipioAtivo) && !mesmoQuePrincipal,
    queryFn: async () => ListaBairrosIbgeSchema.parse(await api<unknown>(`/core/ibge/municipios/${codigoMunicipioAtivo}/bairros`)),
    staleTime: 24 * 60 * 60 * 1000,
    retry: false,
  });

  const temMalhaBairros = Boolean(bairrosQuery.data?.tem_malha_bairros && bairrosQuery.data.itens.length > 0);
  const bairros = bairrosQuery.data?.itens ?? [];
  const bloqueado = tipo !== 'principal' && mesmoQuePrincipal;

  const mudarCampo = <K extends keyof EnderecoFormularioIbge>(k: K, v: EnderecoFormularioIbge[K]) => {
    aoMudar({ ...valor, [k]: v });
  };

  const aoEscolherUf = (novaUf: string) => {
    const sigla = novaUf.trim().toUpperCase();
    const ufObj = ufsQuery.data?.find((u) => u.sigla === sigla);
    aoMudar({
      ...valor,
      uf: sigla,
      codigo_uf: ufObj?.codigo ?? '',
      codigo_municipio: '',
      municipio: '',
      bairro: '',
    });
  };

  const aoEscolherMunicipio = (codigo: string) => {
    const m = municipios.find((x) => x.codigo === codigo);
    if (!m) {
      aoMudar({ ...valor, codigo_municipio: '', municipio: '', bairro: '' });
      return;
    }
    aoMudar({
      ...valor,
      codigo_uf: m.codigo_uf,
      uf: m.uf,
      codigo_municipio: m.codigo,
      municipio: m.nome,
      bairro: '',
    });
  };

  const codigoUfExibido = valor.codigo_uf || municipiosQuery.data?.codigo_uf || ufsQuery.data?.find((u) => u.sigla === ufSelecionada)?.codigo || '';
  const codigoMunicipioExibido = codigoMunicipioAtivo;

  return (
    <fieldset
      className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4"
      data-testid={testIdPrefixo}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <legend className="text-[14px] font-semibold text-ink">{titulo}</legend>
        {tipo !== 'principal' && (
          <div className="flex flex-wrap items-center gap-3">
            {aoAlternarMesmoQuePrincipal && (
              <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] font-medium text-ink select-none">
                <input
                  type="checkbox"
                  checked={mesmoQuePrincipal}
                  onChange={(e) => aoAlternarMesmoQuePrincipal(e.target.checked)}
                  className="h-4 w-4 cursor-pointer rounded border-field accent-accent"
                  data-testid={`${testIdPrefixo}.mesmo-principal`}
                />
                Mesmo endereço principal
              </label>
            )}
            {aoCopiarDoPrincipal && (
              <Button
                type="button"
                size="sm"
                onClick={aoCopiarDoPrincipal}
                disabled={mesmoQuePrincipal}
                data-testid={`${testIdPrefixo}.copiar-principal`}
              >
                Copiar do endereço principal
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-12 gap-x-4 gap-y-3 max-sm:grid-cols-1">
        {/* Linha 1: CEP (3) + Logradouro (6) + Número (3) = 12 cols */}
        <div className="col-span-3 max-sm:col-span-1">
          <CampoFormulario rotulo="CEP" opcional={opcional} erro={erros.cep}>
            <input
              className={CLASSE_CAMPO}
              {...propsDoInputComMascara('cep')}
              disabled={bloqueado}
              value={aplicarMascara('cep', valor.cep)}
              aria-invalid={Boolean(erros.cep)}
              onChange={(e) => mudarCampo('cep', somenteDigitos(aplicarMascara('cep', e.target.value)))}
              onBlur={() => aoSairCampo?.('cep')}
              data-testid={tid('cep')}
            />
          </CampoFormulario>
        </div>

        <div className="col-span-6 max-sm:col-span-1">
          <CampoFormulario rotulo="Logradouro" opcional={opcional} erro={erros.logradouro}>
            <input
              className={CLASSE_CAMPO}
              maxLength={200}
              disabled={bloqueado}
              value={valor.logradouro}
              aria-invalid={Boolean(erros.logradouro)}
              onChange={(e) => mudarCampo('logradouro', e.target.value)}
              onBlur={() => aoSairCampo?.('logradouro')}
              data-testid={tid('logradouro')}
            />
          </CampoFormulario>
        </div>

        <div className="col-span-3 max-sm:col-span-1">
          <CampoFormulario rotulo="Número" opcional={opcional} erro={erros.numero}>
            <input
              className={CLASSE_CAMPO}
              maxLength={30}
              disabled={bloqueado}
              value={valor.numero}
              aria-invalid={Boolean(erros.numero)}
              onChange={(e) => mudarCampo('numero', e.target.value)}
              onBlur={() => aoSairCampo?.('numero')}
              data-testid={tid('numero')}
            />
          </CampoFormulario>
        </div>

        {/* Linha 2: Complemento (4) + UF (2) + Cód. UF IBGE (2) + Cidade IBGE (4) = 12 cols */}
        <div className="col-span-4 max-sm:col-span-1">
          <CampoFormulario rotulo="Complemento" opcional>
            <input
              className={CLASSE_CAMPO}
              maxLength={120}
              disabled={bloqueado}
              value={valor.complemento}
              onChange={(e) => mudarCampo('complemento', e.target.value)}
              data-testid={tid('complemento')}
            />
          </CampoFormulario>
        </div>

        <div className="col-span-2 max-sm:col-span-1">
          <CampoFormulario rotulo="UF" opcional={opcional} erro={erros.uf}>
            <select
              className={CLASSE_CAMPO}
              disabled={bloqueado}
              value={ufSelecionada}
              aria-invalid={Boolean(erros.uf)}
              onChange={(e) => aoEscolherUf(e.target.value)}
              onBlur={() => aoSairCampo?.('uf')}
              data-testid={tid('uf')}
            >
              <option value="">Escolher</option>
              {(ufsQuery.data ? ufsQuery.data.map((u) => ({ sigla: u.sigla, rotulo: `${u.sigla} · ${u.codigo}` })) : UFS_BRASIL.map((s) => ({ sigla: s, rotulo: s }))).map((u) => (
                <option key={u.sigla} value={u.sigla}>
                  {u.rotulo}
                </option>
              ))}
            </select>
          </CampoFormulario>
        </div>

        <div className="col-span-2 max-sm:col-span-1">
          <CampoFormulario rotulo="Cód. UF (IBGE)" opcional>
            <input
              className={`${CLASSE_CAMPO} font-mono`}
              readOnly
              value={codigoUfExibido}
              placeholder="—"
              data-testid={tid('codigo_uf')}
            />
          </CampoFormulario>
        </div>

        <div className="col-span-4 max-sm:col-span-1">
          <CampoFormulario rotulo="Cidade (IBGE)" opcional={opcional} erro={erros.cidade}>
            {municipios.length > 0 ? (
              <select
                className={CLASSE_CAMPO}
                disabled={bloqueado}
                value={codigoMunicipioExibido}
                aria-invalid={Boolean(erros.cidade)}
                onChange={(e) => aoEscolherMunicipio(e.target.value)}
                onBlur={() => aoSairCampo?.('cidade')}
                data-testid={tid('cidade')}
              >
                <option value="">Escolher cidade</option>
                {municipios.map((m) => (
                  <option key={m.codigo} value={m.codigo}>
                    {m.nome}
                  </option>
                ))}
              </select>
            ) : (
              <input
                className={CLASSE_CAMPO}
                maxLength={200}
                disabled={bloqueado}
                value={valor.municipio}
                aria-invalid={Boolean(erros.cidade)}
                onChange={(e) => mudarCampo('municipio', e.target.value)}
                onBlur={() => aoSairCampo?.('cidade')}
                data-testid={tid('cidade')}
              />
            )}
          </CampoFormulario>
        </div>

        {/* Linha 3: Cód. Município IBGE (4) + Bairro (IBGE ou livre) (8) = 12 cols */}
        <div className="col-span-4 max-sm:col-span-1">
          <CampoFormulario rotulo="Cód. Município (IBGE)" opcional>
            <input
              className={`${CLASSE_CAMPO} font-mono`}
              readOnly
              value={codigoMunicipioExibido}
              placeholder="—"
              data-testid={tid('codigo_municipio')}
            />
          </CampoFormulario>
        </div>

        <div className="col-span-8 max-sm:col-span-1">
          <CampoFormulario
            rotulo={temMalhaBairros ? 'Bairro (IBGE)' : 'Bairro'}
            opcional={opcional}
            erro={erros.bairro}
          >
            {temMalhaBairros ? (
              <select
                className={CLASSE_CAMPO}
                disabled={bloqueado}
                value={valor.bairro}
                aria-invalid={Boolean(erros.bairro)}
                onChange={(e) => mudarCampo('bairro', e.target.value)}
                onBlur={() => aoSairCampo?.('bairro')}
                data-testid={tid('bairro')}
              >
                <option value="">Escolher bairro</option>
                {valor.bairro && !bairros.some((b) => b.nome === valor.bairro) && (
                  <option value={valor.bairro}>{valor.bairro}</option>
                )}
                {bairros.map((b) => (
                  <option key={b.codigo} value={b.nome}>
                    {b.nome}
                  </option>
                ))}
              </select>
            ) : (
              <input
                className={CLASSE_CAMPO}
                maxLength={200}
                disabled={bloqueado}
                value={valor.bairro}
                placeholder={codigoMunicipioExibido ? 'Município sem malha oficial de bairros — digite livremente' : undefined}
                aria-invalid={Boolean(erros.bairro)}
                onChange={(e) => mudarCampo('bairro', e.target.value)}
                onBlur={() => aoSairCampo?.('bairro')}
                data-testid={tid('bairro')}
              />
            )}
          </CampoFormulario>
        </div>
      </div>
    </fieldset>
  );
}
