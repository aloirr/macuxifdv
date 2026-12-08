'use client';

/**
 * LEGADO (spec docs/design/telas/portal-config-enxuto.md §8 e §11: o "Acrescentar módulos" sai da aba Empresa). Fica enquanto
 * o servidor estiver sem planos (passo antigo da Nova empresa e `semPlano` da `tela-empresa`); sai inteiro, com os testes do
 * "passo Empresa" em `lib/portal-telas.test.ts`, quando nenhum dos dois o usar. A "Nova empresa" é a `NovaEmpresa` de `passo-empresa.tsx`.
 * Passo Empresa do portal (T-0087 §2; desenho §5.1): `POST /v1/plataforma/empresas` com `CriarEmpresaSchema` — por baixo, o
 * `tenant:criar` da T-0083 (RN-CORE-31, idempotente pelo código). Core e Integração entram sempre e não aparecem na
 * lista; o Catálogo é opcional (RD-2617, `lib/portal-modulos`). A API revalida tudo (dependências entre módulos, RN-CORE-03). testIDs: empresa.*.
 * - Empresa nova (servidor sem planos): Empresa, Administrador (`AdminInicial`, RN-CORE-34), Módulos e licenças, Parâmetros
 *   iniciais, "Conferir sem gravar" (`simular: true`) e "Criar empresa". A senha só vive no estado da tela e é limpa depois de gravar.
 * - Empresa existente sem plano (RD-2613): só as caixas dos módulos ainda não licenciados e "Acrescentar módulos", dentro do cartão
 *   "Módulos licenciados" (o cabeçalho já mostra a empresa e o cartão "Administradores", os administradores). Tudo licenciado: nada. Com "Escolher plano"
 *   no cartão (`secundario`), "Acrescentar módulos" vira secundário: um principal por cartão.
 */
import { useRouter } from 'next/navigation';
import { useId, useRef, useState, type FormEvent } from 'react';
import { CODIGO_EMPRESA_REGEX, CODIGO_EMPRESA_TAMANHO, faltasNaSenha } from '@macuxi/core/contracts';
import { CriarEmpresaRespostaSchema, CriarEmpresaSchema, MODULOS, type ModuloId } from '@macuxi/platform-sdk';
import { Button, CLASSE_CAMPO_BASE, cx, nomeDoModulo, Notice, Panel, parseDecimalInput, SelectField } from '@macuxi/ui/web';

import { chamarPortal, mensagemDoErro } from '@/lib/portal-api';
import { FUSOS_BRASIL, mascararCnpj, rotuloCurtoDoFuso } from '@/lib/portal-formato';
import { ehModuloSempre, modulosDoPortal } from '@/lib/portal-modulos';
import {
  erroDoAdminNaApi,
  errosDoAdmin,
  semChaves,
  TEXTOS_ASSISTENTE_EMPRESA,
  TEXTOS_NOVA_EMPRESA,
  type AdminDoForm,
  type EmpresaCriadaNoPortal,
  type EtapaNovaEmpresa,
} from '@/lib/portal-nova-empresa';
import { ROTAS_PORTAL } from '@/lib/portal-rotas';
import { caminhoDaEmpresa } from '@/lib/portal-sessao';
import { Campo } from '@/components/campo-acesso';

import { AdminInicial } from './admin-inicial';
import { IndicadorEtapasNovaEmpresa, MolduraPopupNovaEmpresa } from './janela-nova-empresa';

type Resposta = ReturnType<typeof CriarEmpresaRespostaSchema.parse>;
interface EmpresaExistente {
  id: string;
  codigo: string;
  razao_social: string;
  cnpj: string | null;
  fuso: string;
  modulos: { modulo: ModuloId; licencas: number | null }[];
}

/** Os módulos que aparecem para escolher: todos menos Core e Integração (RD-2617), com o nome do kit, em ordem alfabética. */
const ESCOLHIVEIS = modulosDoPortal(MODULOS);

interface Form {
  codigo: string;
  razao_social: string;
  cnpj: string;
  fuso: string;
  modulos: Partial<Record<ModuloId, { marcado: boolean; licencas: string }>>;
  alcada_vendedor_pct: string;
  alcada_supervisor_pct: string;
  alcada_gerente_pct: string;
  validade_orcamento_dias: string;
  aplicacao_no_orcamento_padrao: boolean;
  /** Administrador inicial (só na empresa nova; RN-CORE-34). */
  admin?: AdminDoForm;
}

/** Ajuda e erro do código da empresa nova: o formato do login (UF + 4 dígitos, `CODIGO_EMPRESA_REGEX` do Core). */
export const TEXTOS_CODIGO_EMPRESA = Object.freeze({
  ajuda: 'Sigla da UF e quatro números, como AM4821. Não muda depois.',
  invalido: 'Use a sigla da UF e quatro números, como AM4821.',
});

/** O que o campo aceita ao digitar: maiúsculas, só letras e números, até 6 (o login usa o mesmo formato). */
export function mascararCodigoEmpresa(v: string): string {
  return v
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, CODIGO_EMPRESA_TAMANHO);
}

/** Erro do código da empresa NOVA no formato do login (UF + 4 dígitos); `null` se vale. A existente mantém o código que tem. */
export function erroDoCodigoNovo(codigo: string): string | null {
  return CODIGO_EMPRESA_REGEX.test(codigo.trim()) ? null : TEXTOS_CODIGO_EMPRESA.invalido;
}

const num = (s: string): number | undefined => {
  const n = parseDecimalInput(s);
  return n === null ? undefined : n;
};

/** Monta o corpo do `POST /plataforma/empresas` a partir do formulário (vazio = padrão do schema). */
export function corpoDaEmpresa(f: Form, simular: boolean): unknown {
  const modulos = MODULOS.filter((m) => ehModuloSempre(m) || f.modulos[m]?.marcado).map((m) => {
    const l = f.modulos[m]?.licencas.trim() ?? '';
    return { modulo: m, licencas: l === '' ? null : Number(l) };
  });
  const parametros = Object.fromEntries(
    Object.entries({
      alcada_vendedor_pct: num(f.alcada_vendedor_pct),
      alcada_supervisor_pct: num(f.alcada_supervisor_pct),
      alcada_gerente_pct: num(f.alcada_gerente_pct),
      validade_orcamento_dias: f.validade_orcamento_dias.trim() === '' ? undefined : Number(f.validade_orcamento_dias),
      aplicacao_no_orcamento_padrao: f.aplicacao_no_orcamento_padrao,
    }).filter(([, v]) => v !== undefined),
  );
  // sem `trim` na senha (RN-CORE-32); o e-mail o contrato normaliza
  const admin = f.admin ? { admin: { nome: f.admin.nome.trim(), email: f.admin.email.trim(), senha: f.admin.senha } } : {};
  return { codigo: f.codigo.trim(), razao_social: f.razao_social.trim(), cnpj: f.cnpj, fuso: f.fuso, modulos, parametros, ...admin, simular };
}

/**
 * Mensagens em pt-BR por campo para as falhas genéricas do Zod (tamanho, faixa, tipo), que viriam em inglês
 * ("Number must be less than or equal to 100"). Regex e refine do schema já trazem a mensagem em português e ficam.
 */
const MENSAGEM_DO_CAMPO: Record<string, string> = {
  codigo: TEXTOS_CODIGO_EMPRESA.invalido,
  razao_social: 'Informe a razão social, de 2 a 200 caracteres.',
  cnpj: 'O CNPJ tem 14 dígitos.',
  fuso: 'Escolha o fuso da empresa.',
  'modulos.modulos': 'Escolha ao menos um módulo.',
  'modulos.licencas': 'Licenças: número inteiro, 0 ou mais (vazio = sem limite).',
  'parametros.alcada_vendedor_pct': 'Informe um percentual de 0 a 100.',
  'parametros.alcada_supervisor_pct': 'Informe um percentual de 0 a 100.',
  'parametros.alcada_gerente_pct': 'Informe um percentual de 0 a 100.',
  'parametros.validade_orcamento_dias': 'Informe de 1 a 90 dias.',
};
const CODIGOS_GENERICOS = new Set(['too_small', 'too_big', 'invalid_type', 'not_finite', 'not_multiple_of']);

/** Erros do schema por campo do formulário (mensagens em pt-BR). */
export function errosDaEmpresa(corpo: unknown): Record<string, string> {
  const p = CriarEmpresaSchema.safeParse(corpo);
  if (p.success) return {};
  const e: Record<string, string> = {};
  for (const i of p.error.issues) {
    // o administrador tem mensagens próprias (`errosDoAdmin`)
    if (i.path[0] === 'admin') continue;
    const k = i.path[0] === 'parametros' || i.path[0] === 'modulos' ? `${String(i.path[0])}.${String(i.path.at(-1) ?? '')}` : String(i.path[0]);
    const pt = CODIGOS_GENERICOS.has(i.code) ? MENSAGEM_DO_CAMPO[k] : undefined;
    e[k] ??= pt ?? i.message;
  }
  return e;
}

const ROTULO_RESULTADO: Record<Resposta['resultado'], string> = { criado: 'Empresa criada', atualizado: 'Empresa atualizada', sem_mudanca: 'Nada mudou' };

/** Módulos da lista do resultado: sem Core e Integração, que entram em toda empresa (RD-2617). */
const modulosNaLista = (ids: readonly string[]): string[] => ids.filter((m) => !ehModuloSempre(m));

/**
 * Linha única do "Conferir sem gravar" (RD-0284): a empresa nova, os módulos que entram ou nada. Os `avisos` vêm embaixo.
 */
export function textoDaConferencia(r: Pick<Resposta, 'resultado' | 'modulos_adicionados'>): string {
  if (r.resultado === 'criado') return 'Conferido: a empresa será criada.';
  const entram = modulosNaLista(r.modulos_adicionados);
  return entram.length > 0 ? `Conferido: entram ${entram.map(nomeDoModulo).join(', ')}.` : 'Conferido: nada muda.';
}

export type { AdminDoForm };

function formLegadoAlterado(f: Form): boolean {
  if (f.codigo.trim() !== '' || f.razao_social.trim() !== '' || f.cnpj.trim() !== '' || f.fuso !== 'America/Manaus') return true;
  if (f.admin && (f.admin.nome.trim() !== '' || f.admin.email.trim() !== '' || f.admin.senha !== '')) return true;
  if (ESCOLHIVEIS.some(({ id }) => f.modulos[id]?.marcado || (f.modulos[id]?.licencas.trim() ?? '') !== '')) return true;
  return false;
}

export function PassoEmpresa({
  existente,
  secundario = false,
  aoGravar,
  aoCriar,
  emPopup = false,
  open = true,
  onClose,
  etapaInicial = 1,
  confirmandoDescarteInicial = false,
}: {
  existente?: EmpresaExistente;
  secundario?: boolean;
  aoGravar?: (r: Resposta) => void;
  aoCriar?: (criada: EmpresaCriadaNoPortal) => void;
  emPopup?: boolean;
  open?: boolean;
  onClose?: () => void;
  etapaInicial?: EtapaNovaEmpresa;
  confirmandoDescarteInicial?: boolean;
}) {
  const router = useRouter();
  const idForm = useId();
  const [etapa, setEtapa] = useState<EtapaNovaEmpresa>(etapaInicial);
  const [f, setF] = useState<Form>(() => ({
    codigo: existente?.codigo ?? '',
    razao_social: existente?.razao_social ?? '',
    cnpj: existente?.cnpj ? mascararCnpj(existente.cnpj) : '',
    fuso: existente?.fuso ?? 'America/Manaus',
    modulos: Object.fromEntries(
      MODULOS.map((m) => {
        const atual = existente?.modulos.find((x) => x.modulo === m);
        return [m, { marcado: ehModuloSempre(m) || !!atual, licencas: atual?.licencas != null ? String(atual.licencas) : '' }];
      }),
    ),
    alcada_vendedor_pct: '5',
    alcada_supervisor_pct: '10',
    alcada_gerente_pct: '15',
    validade_orcamento_dias: '7',
    aplicacao_no_orcamento_padrao: true,
    ...(existente ? {} : { admin: { nome: '', email: '', senha: '' } }),
  }));
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<Resposta | null>(null);
  const [enviando, setEnviando] = useState<'conferir' | 'gravar' | null>(null);
  const enviandoRef = useRef(false);
  // tentou conferir ou gravar com a senha fora da RN-CORE-32: a lista pinta as faltas de vermelho
  const [destacarSenha, setDestacarSenha] = useState(false);
  const [erroAdmin, setErroAdmin] = useState<string | null>(null);
  const faltasDaSenha = f.admin ? faltasNaSenha(f.admin.senha) : [];

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setResultado(null);
  };
  const setAdmin = (k: keyof AdminDoForm, v: string) => {
    setF((x) => (x.admin ? { ...x, admin: { ...x.admin, [k]: v } } : x));
    // o erro antigo do campo some ao digitar: a lista das regras segue ao vivo (spec §6; R-20261107-174216 🟡 5)
    setErros((e) => (`admin.${k}` in e ? semChaves(e, `admin.${k}`) : e));
    setResultado(null);
  };
  const setModulo = (m: ModuloId, v: Partial<{ marcado: boolean; licencas: string }>) => {
    setF((x) => ({ ...x, modulos: { ...x.modulos, [m]: { marcado: x.modulos[m]?.marcado ?? false, licencas: x.modulos[m]?.licencas ?? '', ...v } } }));
    setResultado(null);
  };

  const avancarEtapa = () => {
    const corpo = corpoDaEmpresa(f, true);
    const todosErros = errosDaEmpresa(corpo);
    if (etapa === 1) {
      const erroCodigo = erroDoCodigoNovo(f.codigo);
      const e1: Record<string, string> = {};
      if (erroCodigo) e1.codigo = erroCodigo;
      for (const k of ['razao_social', 'cnpj', 'fuso'] as const) if (todosErros[k]) e1[k] = todosErros[k];
      setErros(e1);
      if (Object.keys(e1).length > 0) return setErro('Confira os campos marcados.');
      setErro(null);
      setEtapa(2);
      return;
    }
    if (etapa === 2) {
      const e2 = Object.fromEntries(Object.entries(todosErros).filter(([k]) => k.startsWith('modulos.') || k.startsWith('parametros.')));
      setErros(e2);
      if (Object.keys(e2).length > 0) return setErro('Confira os campos marcados.');
      setErro(null);
      setEtapa(3);
      return;
    }
    if (etapa === 3) {
      const e3 = f.admin ? errosDoAdmin(f.admin) : {};
      setErros(e3);
      setDestacarSenha(faltasDaSenha.length > 0);
      if (Object.keys(e3).length > 0) return setErro('Confira os campos marcados.');
      setErro(null);
      setEtapa(4);
    }
  };

  const voltarEtapa = (destino?: EtapaNovaEmpresa) => {
    setErro(null);
    setEtapa((atual) => (destino && destino < atual ? destino : ((Math.max(1, atual - 1) as EtapaNovaEmpresa))));
  };

  const enviar = async (simular: boolean) => {
    if (enviandoRef.current || enviando) return;
    const corpo = corpoDaEmpresa(f, simular);
    const erroCodigo = existente ? null : erroDoCodigoNovo(f.codigo);
    const e = { ...errosDaEmpresa(corpo), ...(erroCodigo ? { codigo: erroCodigo } : {}), ...(f.admin ? errosDoAdmin(f.admin) : {}) };
    setErros(e);
    setErro(null);
    setErroAdmin(null);
    setDestacarSenha(faltasDaSenha.length > 0);
    if (Object.keys(e).length > 0) return setErro('Confira os campos marcados.');
    enviandoRef.current = true;
    setEnviando(simular ? 'conferir' : 'gravar');
    try {
      const r = await chamarPortal(ROTAS_PORTAL.empresas, { metodo: 'POST', corpo, schema: CriarEmpresaRespostaSchema });
      setResultado(r);
      if (!simular) {
        // a senha master não fica na tela depois de gravar
        setF((x) => (x.admin ? { ...x, admin: { ...x.admin, senha: '' } } : x));
        aoGravar?.(r);
        if (!existente && r.tenant_id) {
          if (aoCriar) aoCriar({ tenant_id: r.tenant_id, codigo: r.codigo, razao_social: f.razao_social.trim() });
          else router.push(caminhoDaEmpresa(r.tenant_id));
        }
      }
    } catch (x) {
      const doAdmin = erroDoAdminNaApi(x, f.admin?.senha ?? '');
      if (doAdmin && 'bloco' in doAdmin) {
        setErroAdmin(doAdmin.bloco);
        if (emPopup) setEtapa(3);
        setErro('Confira os campos marcados.');
      } else if (doAdmin) {
        setErros((atuais) => ({ ...atuais, 'admin.senha': doAdmin.senha }));
        setDestacarSenha(true);
        if (emPopup) setEtapa(3);
        setErro('Confira os campos marcados.');
      } else setErro(mensagemDoErro(x));
    } finally {
      enviandoRef.current = false;
      setEnviando(null);
    }
  };

  const submeter = (ev: FormEvent) => {
    ev.preventDefault();
    void enviar(false);
  };

  const caixas = (lista: typeof ESCOLHIVEIS) => (
    <div className="flex flex-col divide-y divide-line-2">
      {lista.map(({ id: m, nome, valor }) => {
        const v = f.modulos[m];
        return (
          <div key={m} className="flex flex-wrap items-center gap-3 py-2.5">
            <label className="flex min-w-[240px] flex-1 items-start gap-2.5">
              <input type="checkbox" data-testid={`empresa.modulo-${m}`} className="mt-1 h-4 w-4 accent-accent" checked={!!v?.marcado} onChange={(e) => setModulo(m, { marcado: e.target.checked })} />
              <span className="flex flex-col">
                <span className="text-[15px] font-semibold">{nome}</span>
                {valor && <span className="text-[12px] text-ink-2">{valor}</span>}
              </span>
            </label>
            {v?.marcado && (
              <label className="flex items-center gap-2 text-[13px] text-ink-2">
                Licenças
                <input
                  data-testid={`empresa.licencas-${m}`}
                  inputMode="numeric"
                  className={cx(CLASSE_CAMPO_BASE, 'h-9 w-24 px-2.5 aria-[invalid=true]:border-danger')}
                  placeholder="sem limite"
                  value={v.licencas}
                  onChange={(e) => setModulo(m, { licencas: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                />
              </label>
            )}
          </div>
        );
      })}
      {erros['modulos.modulos'] && <span className="pt-2 text-[12px] text-danger">{erros['modulos.modulos']}</span>}
    </div>
  );
  const avisos = (
    <>
      {erro && (
        <div data-testid="empresa.erro">
          <Notice tone="danger">{erro}</Notice>
        </div>
      )}
      {resultado && <ResultadoEmpresa r={resultado} />}
    </>
  );

  if (existente) {
    // RD-2613: dentro do cartão "Módulos licenciados", só o que ainda falta licenciar e o "Acrescentar módulos"
    const faltam = ESCOLHIVEIS.filter((m) => !existente.modulos.some((x) => x.modulo === m.id));
    if (faltam.length === 0 && !resultado) return null;
    return (
      <form data-testid="empresa.form" onSubmit={submeter} noValidate className="flex flex-col gap-3 border-t border-line-2 pt-3">
        {faltam.length > 0 && caixas(faltam)}
        {avisos}
        {faltam.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button data-testid="empresa.gravar" type="submit" variant={secundario ? 'secondary' : 'primary'} disabled={enviando !== null}>
              {enviando === 'gravar' ? 'Gravando…' : 'Acrescentar módulos'}
            </Button>
          </div>
        )}
      </form>
    );
  }

  const blocoEmpresa = (
    <Panel title="Empresa">
      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12 sm:col-span-7">
          <Campo
            rotulo="Razão social"
            testId="empresa.razao-social"
            maxLength={200}
            value={f.razao_social}
            erro={erros.razao_social}
            onChange={(e) => {
              const v = e.target.value;
              setF((x) => ({ ...x, razao_social: v }));
              setResultado(null);
            }}
          />
        </div>
        <div className="col-span-12 sm:col-span-5">
          <Campo rotulo="CNPJ" testId="empresa.cnpj" inputMode="numeric" value={f.cnpj} erro={erros.cnpj} onChange={(e) => set('cnpj', mascararCnpj(e.target.value))} placeholder="00.000.000/0000-00" />
        </div>
        <div className="col-span-12 sm:col-span-6">
          <Campo
            rotulo="Código da empresa"
            testId="empresa.codigo"
            value={f.codigo}
            erro={erros.codigo}
            ajuda={TEXTOS_CODIGO_EMPRESA.ajuda}
            maxLength={CODIGO_EMPRESA_TAMANHO}
            autoCapitalize="characters"
            spellCheck={false}
            onChange={(e) => set('codigo', mascararCodigoEmpresa(e.target.value))}
          />
        </div>
        <div className="col-span-12 flex flex-col gap-1 sm:col-span-6">
          <SelectField label="Fuso" data-testid="empresa.fuso" value={f.fuso} onChange={(e) => set('fuso', e.target.value)}>
            {FUSOS_BRASIL.map(([v, r]) => (
              <option key={v} value={v}>
                {r}
              </option>
            ))}
          </SelectField>
        </div>
      </div>
    </Panel>
  );

  const blocoModulosEParametros = (
    <>
      <Panel title="Módulos e licenças">{caixas(ESCOLHIVEIS)}</Panel>
      <Panel title="Parâmetros iniciais">
        <div className="grid grid-cols-12 gap-4">
          <div className="col-span-12 sm:col-span-4">
            <Campo rotulo="Alçada do vendedor (%)" testId="empresa.alcada-vendedor" inputMode="decimal" value={f.alcada_vendedor_pct} onChange={(e) => set('alcada_vendedor_pct', e.target.value)} erro={erros['parametros.alcada_vendedor_pct']} ajuda="Desconto que o vendedor dá sem aprovação." />
          </div>
          <div className="col-span-12 sm:col-span-4">
            <Campo rotulo="Alçada do supervisor (%)" testId="empresa.alcada-supervisor" inputMode="decimal" value={f.alcada_supervisor_pct} onChange={(e) => set('alcada_supervisor_pct', e.target.value)} erro={erros['parametros.alcada_supervisor_pct']} />
          </div>
          <div className="col-span-12 sm:col-span-4">
            <Campo rotulo="Alçada do gerente (%)" testId="empresa.alcada-gerente" inputMode="decimal" value={f.alcada_gerente_pct} onChange={(e) => set('alcada_gerente_pct', e.target.value)} erro={erros['parametros.alcada_gerente_pct']} />
          </div>
          <div className="col-span-12 sm:col-span-4">
            <Campo rotulo="Validade do orçamento (dias)" testId="empresa.validade-orcamento" inputMode="numeric" value={f.validade_orcamento_dias} onChange={(e) => set('validade_orcamento_dias', e.target.value.replace(/\D/g, '').slice(0, 2))} erro={erros['parametros.validade_orcamento_dias']} />
          </div>
          <label className="col-span-12 flex items-center gap-2.5 self-end pb-2.5 text-[15px] sm:col-span-8">
            <input type="checkbox" data-testid="empresa.aplicacao-orcamento" className="h-4 w-4 accent-accent" checked={f.aplicacao_no_orcamento_padrao} onChange={(e) => set('aplicacao_no_orcamento_padrao', e.target.checked)} />
            Mostrar a aplicação do produto no orçamento (padrão)
          </label>
        </div>
      </Panel>
    </>
  );

  if (emPopup && onClose) {
    const modulosSelecionados = ESCOLHIVEIS.filter(({ id }) => f.modulos[id]?.marcado);
    return (
      <MolduraPopupNovaEmpresa
        open={open}
        titulo={TEXTOS_NOVA_EMPRESA.titulo}
        subtitulo={TEXTOS_ASSISTENTE_EMPRESA.subtituloEtapa(etapa)}
        alterado={formLegadoAlterado(f)}
        onClose={onClose}
        confirmandoDescarteInicial={confirmandoDescarteInicial}
        rodape={(pedirFechar) => (
          <div data-botoes-rodape className="flex shrink-0 flex-wrap items-center gap-2 max-sm:w-full">
            {etapa < 4 ? (
              <Button type="button" variant="primary" data-testid="empresa.continuar" onClick={avancarEtapa} className="min-w-[120px] max-sm:h-11 max-sm:flex-1">
                {TEXTOS_ASSISTENTE_EMPRESA.continuar}
              </Button>
            ) : (
              <Button type="submit" form={idForm} variant="primary" data-testid="empresa.gravar" disabled={enviando !== null} className="min-w-[132px] max-sm:h-11 max-sm:flex-1">
                {enviando === 'gravar' ? TEXTOS_NOVA_EMPRESA.criando : TEXTOS_NOVA_EMPRESA.criar}
              </Button>
            )}
            {etapa > 1 && (
              <Button type="button" data-testid="empresa.voltar" onClick={() => voltarEtapa()} disabled={enviando !== null} className="max-sm:h-11 max-sm:flex-1">
                {TEXTOS_ASSISTENTE_EMPRESA.voltarEtapa}
              </Button>
            )}
            <Button type="button" data-salvar="false" data-testid="empresas.nova-janela.cancelar" onClick={pedirFechar} disabled={enviando !== null} className="max-sm:h-11 max-sm:flex-1">
              {TEXTOS_ASSISTENTE_EMPRESA.cancelar}
            </Button>
          </div>
        )}
      >
        <form id={idForm} data-testid="empresa.form" onSubmit={submeter} noValidate className="flex flex-col gap-4">
          <IndicadorEtapasNovaEmpresa etapaAtual={etapa} aoIrParaEtapa={voltarEtapa} desabilitado={enviando !== null} />
          {etapa === 1 && blocoEmpresa}
          {etapa === 2 && blocoModulosEParametros}
          {etapa === 3 && f.admin && <AdminInicial admin={f.admin} erros={erros} erroAdmin={erroAdmin} destacarSenha={destacarSenha} aoMudar={setAdmin} />}
          {etapa === 4 && (
            <div data-testid="empresa.conferencia" className="grid grid-cols-12 gap-4">
              <div className="col-span-12 md:col-span-6">
                <Panel title="Empresa e CNPJ">
                  <dl className="m-0 flex flex-col gap-2 text-[14px]">
                    <div>
                      <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">Razão social</dt>
                      <dd className="m-0 font-semibold break-words text-ink">{f.razao_social || '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">CNPJ</dt>
                      <dd className="m-0 tabular-nums text-ink">{f.cnpj || '—'}</dd>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">Código</dt>
                        <dd className="m-0 font-mono text-ink">{f.codigo || '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">Fuso</dt>
                        <dd className="m-0 text-ink">{rotuloCurtoDoFuso(f.fuso)}</dd>
                      </div>
                    </div>
                  </dl>
                </Panel>
              </div>
              <div className="col-span-12 md:col-span-6">
                <Panel title="Módulos e licenças">
                  <dl className="m-0 flex flex-col gap-2 text-[14px]">
                    <div>
                      <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">Selecionados</dt>
                      <dd className="m-0 text-ink">
                        {modulosSelecionados.length > 0
                          ? modulosSelecionados.map((m) => `${m.nome}${f.modulos[m.id]?.licencas ? ` (${f.modulos[m.id]?.licencas})` : ''}`).join(' · ')
                          : 'Core e Integração'}
                      </dd>
                    </div>
                  </dl>
                </Panel>
              </div>
              {f.admin && (
                <div className="col-span-12">
                  <Panel title="Administrador inicial">
                    <dl className="m-0 grid grid-cols-1 gap-3 text-[14px] sm:grid-cols-3">
                      <div>
                        <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">Nome</dt>
                        <dd className="m-0 font-semibold text-ink">{f.admin.nome || '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">E-mail</dt>
                        <dd className="m-0 break-all text-ink">{f.admin.email || '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">Senha inicial</dt>
                        <dd className="m-0 text-ink-2">Definida (oculta)</dd>
                      </div>
                    </dl>
                  </Panel>
                </div>
              )}
            </div>
          )}
          {avisos}
        </form>
      </MolduraPopupNovaEmpresa>
    );
  }

  return (
    <form data-testid="empresa.form" onSubmit={submeter} noValidate className="flex flex-col gap-4">
      {blocoEmpresa}
      {f.admin && <AdminInicial admin={f.admin} erros={erros} erroAdmin={erroAdmin} destacarSenha={destacarSenha} aoMudar={setAdmin} />}
      {blocoModulosEParametros}
      {avisos}
      <div className="flex flex-wrap gap-2">
        <Button data-testid="empresa.gravar" type="submit" variant="primary" disabled={enviando !== null}>
          {enviando === 'gravar' ? 'Gravando…' : 'Criar empresa'}
        </Button>
        <Button data-testid="empresa.conferir" onClick={() => void enviar(true)} disabled={enviando !== null}>
          {enviando === 'conferir' ? 'Conferindo…' : 'Conferir sem gravar'}
        </Button>
      </div>
    </form>
  );
}

function ResultadoEmpresa({ r }: { r: Resposta }) {
  const entram = modulosNaLista(r.modulos_adicionados);
  return (
    <div data-testid="empresa.resultado">
      <Notice tone={r.simulado ? 'info' : 'success'}>
        <span className="flex flex-col gap-1">
          <strong>{r.simulado ? textoDaConferencia(r) : `${ROTULO_RESULTADO[r.resultado]}.`}</strong>
          {!r.simulado && entram.length > 0 && <span>Módulos que entraram: {entram.map(nomeDoModulo).join(', ')}.</span>}
          {r.avisos.map((a) => (
            <span key={a}>{a}</span>
          ))}
        </span>
      </Notice>
    </div>
  );
}
