'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, JanelaCadastro, Notice, td, tdNum, th, thNum, TableScroll, rotuloDoPerfil } from '@macuxi/ui/web';
import { formatBRL } from '@macuxi/comum';
import type { PlanoRvPut } from '../../../contracts';
import { INDICADORES_RV } from '../../../contracts';
import type { IndicadorRv } from '../../../domain';
import {
  corpoDoFormulario,
  formularioAlterado,
  ROTULO_INDICADOR_RV,
  ROTULO_MODO,
  simularRv,
  somaDosPesos,
  textoDasFaixas,
  textoDoGatilho,
  textoDosPesos,
  type FormFaixa,
  type FormPlano,
  type FormRegra,
} from '../../lib/plano-rv';
import { CLASSE_CAMPO_BKO } from '../../lib/classes';
const CAMPO_CURTO = `${CLASSE_CAMPO_BKO} w-[96px] text-right`;

function Rotulado({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-[15px] font-semibold text-ink">
      {rotulo}
      {children}
    </label>
  );
}

function RegraEditor({ regra, onChange }: { regra: FormRegra; onChange: (r: FormRegra) => void }) {
  const id = regra.indicador;
  const mudarFaixa = (i: number, patch: Partial<FormFaixa>) => onChange({ ...regra, faixas: regra.faixas.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-3 rounded-xl border border-line p-3" data-testid={`plano-rv.regra.${id}`}>
      <legend className="px-1 text-[15px] font-semibold text-ink">{ROTULO_INDICADOR_RV[id]}</legend>
      <label className="flex min-h-[44px] items-center gap-2 text-[15px] font-semibold text-ink">
        <input type="checkbox" className="h-5 w-5" checked={regra.ativo} onChange={(e) => onChange({ ...regra, ativo: e.target.checked })} data-testid={`plano-rv.${id}.ativo`} />
        Usar {ROTULO_INDICADOR_RV[id]} no plano
      </label>
      {regra.ativo && (
        <>
          <div className="flex flex-wrap items-end gap-4">
            <label className="flex min-h-[44px] items-center gap-2 text-[15px] text-ink">
              <input type="checkbox" className="h-5 w-5" checked={regra.gatilho} onChange={(e) => onChange({ ...regra, gatilho: e.target.checked })} data-testid={`plano-rv.${id}.gatilho`} />
              É gatilho: abaixo da meta, a RV do mês zera
            </label>
            {!regra.gatilho && (
              <Rotulado rotulo="Peso (%)">
                <input className={CAMPO_CURTO} inputMode="numeric" value={regra.peso} onChange={(e) => onChange({ ...regra, peso: e.target.value.replace(/\D/g, '') })} data-testid={`plano-rv.${id}.peso`} />
              </Rotulado>
            )}
          </div>
          {!regra.gatilho && (
            <>
              <div className="flex flex-col gap-2">
                {regra.faixas.map((f, i) => (
                  <div key={i} className="flex flex-wrap items-end gap-3" data-testid={`plano-rv.${id}.faixa.${i}`}>
                    <Rotulado rotulo={`Faixa ${i + 1}: a partir de (%)`}>
                      <input className={CAMPO_CURTO} inputMode="numeric" value={f.de} onChange={(e) => mudarFaixa(i, { de: e.target.value.replace(/\D/g, '') })} />
                    </Rotulado>
                    <Rotulado rotulo={`Faixa ${i + 1}: paga`}>
                      <select className={`${CLASSE_CAMPO_BKO} w-[240px]`} value={f.modo} onChange={(e) => mudarFaixa(i, { modo: e.target.value as FormFaixa['modo'] })}>
                        {(Object.keys(ROTULO_MODO) as Array<FormFaixa['modo']>).map((m) => (
                          <option key={m} value={m}>
                            {ROTULO_MODO[m]}
                          </option>
                        ))}
                      </select>
                    </Rotulado>
                    {f.modo === 'fixo' && (
                      <Rotulado rotulo={`Faixa ${i + 1}: percentual do peso pago (%)`}>
                        <input className={CAMPO_CURTO} inputMode="numeric" value={f.pagamento} onChange={(e) => mudarFaixa(i, { pagamento: e.target.value.replace(/\D/g, '') })} />
                      </Rotulado>
                    )}
                    <Button onClick={() => onChange({ ...regra, faixas: regra.faixas.filter((_, j) => j !== i) })} disabled={regra.faixas.length <= 1} aria-label={`Excluir a faixa ${i + 1} de ${ROTULO_INDICADOR_RV[id]}`} style={{ minHeight: 44 }}>
                      Excluir
                    </Button>
                  </div>
                ))}
                <div>
                  <Button onClick={() => onChange({ ...regra, faixas: [...regra.faixas, { de: '', modo: 'fixo', pagamento: '100' }] })} disabled={regra.faixas.length >= 10} style={{ minHeight: 44 }}>
                    Adicionar faixa
                  </Button>
                </div>
              </div>
              <p className="m-0 text-[13px] text-ink-2" data-testid={`plano-rv.${id}.descricao`}>
                {textoDasFaixas(regra.faixas)}
              </p>
            </>
          )}
        </>
      )}
    </fieldset>
  );
}

/** Simulador: atingimento digitado por indicador -> RV pelo mesmo domain da API (sem chamada). */
type Ating = Partial<Record<IndicadorRv, string>>;
function Simulador({ corpo, motivo, ating, setAting }: { corpo: PlanoRvPut | null; motivo: string | null; ating: Ating; setAting: (a: Ating) => void }) {
  const plano = useMemo(() => (corpo ? { id: 'simulado', ...corpo } : null), [corpo]);
  if (!plano) {
    return (
      <section className="flex flex-col gap-3">
        <h3 className="m-0 text-[15px] font-semibold text-ink">Simulador</h3>
        <Notice tone="info">{`Complete o plano para simular${motivo ? `: ${motivo}` : '.'}`}</Notice>
      </section>
    );
  }
  const r = simularRv(plano, ating);
  return (
    <section className="flex flex-col gap-3" data-testid="plano-rv.simulador">
      <h3 className="m-0 text-[15px] font-semibold text-ink">Simulador</h3>
      <div className="flex flex-col gap-3">
        <TableScroll minWidth={560}>
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr>
                <th className={th}>Indicador</th>
                <th className={thNum}>Atingimento (%)</th>
                <th className={thNum}>Paga (%)</th>
                <th className={thNum}>Valor</th>
              </tr>
            </thead>
            <tbody>
              {plano.regras.map((reg) => {
                const linha = r.linhas.find((l) => l.indicador === reg.indicador);
                return (
                  <tr key={reg.indicador}>
                    <td className={td}>
                      {ROTULO_INDICADOR_RV[reg.indicador]} {reg.gatilho && <Badge tone="neutral">Gatilho</Badge>}
                    </td>
                    <td className={tdNum}>
                      <input
                        className={CAMPO_CURTO}
                        inputMode="decimal"
                        value={ating[reg.indicador] ?? ''}
                        onChange={(e) => setAting({ ...ating, [reg.indicador]: e.target.value.replace(/[^\d,.]/g, '') })}
                        aria-label={`Atingimento de ${ROTULO_INDICADOR_RV[reg.indicador]} em porcentagem`}
                        data-testid={`plano-rv.simulador.${reg.indicador}`}
                      />
                    </td>
                    <td className={tdNum}>{reg.gatilho ? textoDoGatilho(linha?.gatilho_ok ?? null, r.bloqueada) : `${linha?.pagamento_pct ?? 0}%`}</td>
                    <td className={tdNum}>{reg.gatilho ? '—' : formatBRL(linha?.valor_cents ?? 0)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
        <p className="m-0 text-[15px] font-semibold text-ink" data-testid="plano-rv.simulador.total">
          RV simulada: {formatBRL(r.rv_cents)}
          {r.bloqueada && ' (gatilho não atingido: a RV zera)'}
        </p>
      </div>
    </section>
  );
}

/**
 * Janela do plano e da vigência (RN-CORE-30; T-0213): `JanelaCadastro` grande, sem abas (os dados do plano juntam-se à lista de
 * indicadores). A validação é a do domain (a API repete). Sem escrita aqui: `aoSalvar` recebe o corpo pronto do PUT.
 * `motivoLeitura` abre o plano só para consulta (mês fechado: a mudança vira plano novo por Duplicar).
 * testIDs: `plano-rv.editor` · `plano-rv.nome` · `plano-rv.vigencia` · `plano-rv.valor` · `plano-rv.<indicador>.*` · `plano-rv.salvar` · `plano-rv.cancelar`.
 */
export function PlanoRvEditor({
  inicial,
  titulo,
  aoSalvar,
  aoCancelar,
  salvando,
  erroApi,
  motivoLeitura,
  aoMudarSujo,
}: {
  inicial: FormPlano;
  titulo: string;
  aoSalvar: (c: PlanoRvPut) => void;
  /** Cancelar, X, Esc e "Descartar": a página fecha a janela (a janela já perguntou se havia alteração). */
  aoCancelar: () => void;
  salvando: boolean;
  erroApi: string | null;
  /** plano só para consulta: 'fechado' = já valeu para mês fechado; 'permissao' = o perfil não altera planos */
  motivoLeitura?: 'fechado' | 'permissao';
  /** avisa a página quando o formulário passa a diferir do que foi aberto (e quando volta): a página pede confirmação ao sair */
  aoMudarSujo?: (sujo: boolean) => void;
}) {
  const [form, setForm] = useState<FormPlano>(inicial);
  const [erros, setErros] = useState<string[]>([]);
  const [ating, setAting] = useState<Ating>({});
  const corpo = useRef<HTMLDivElement>(null);
  const aviso = useRef<HTMLDivElement>(null);
  const lock = Boolean(motivoLeitura);
  const validacao = corpoDoFormulario(form);
  const mudar = (patch: Partial<FormPlano>) => setForm((f) => ({ ...f, ...patch }));
  const salvar = () => {
    const v = corpoDoFormulario(form);
    if (!v.ok) return setErros(v.erros);
    setErros([]);
    aoSalvar(v.corpo);
  };
  const sujo = !motivoLeitura && formularioAlterado(inicial, form);
  useEffect(() => {
    aoMudarSujo?.(sujo);
    return () => aoMudarSujo?.(false);
  }, [sujo]);
  // somente leitura: os campos estão desligados, o foco inicial vai para o X da janela
  useEffect(() => {
    if (lock) corpo.current?.closest('[role="dialog"]')?.querySelector<HTMLElement>('[data-fechar]')?.focus({ preventScroll: true });
  }, [lock]);
  // ao falhar (digitação ou API), o foco vai para o aviso
  const mensagens = erros.length > 0 ? erros : erroApi ? erroApi.split('\n').filter(Boolean) : [];
  useEffect(() => {
    if (mensagens.length > 0) aviso.current?.focus();
  }, [erros, erroApi]);
  return (
    <JanelaCadastro
      open
      titulo={titulo}
      tamanho="grande"
      aoSalvar={salvar}
      onClose={aoCancelar}
      alterado={sujo}
      salvando={salvando}
      somenteLeitura={lock}
      testId="plano-rv"
    >
      <div ref={corpo} className="flex flex-col gap-5" data-testid="plano-rv.editor">
        <fieldset disabled={lock} className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0">
          {motivoLeitura === 'fechado' && <Notice tone="info">Plano em uso: só leitura. Para mudar, use Duplicar.</Notice>}
          {motivoLeitura === 'permissao' && <Notice tone="info">Seu perfil só consulta planos.</Notice>}
          <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
            <Rotulado rotulo="Nome do plano">
              <input className={`${CLASSE_CAMPO_BKO} w-full`} maxLength={80} value={form.nome} onChange={(e) => mudar({ nome: e.target.value })} data-testid="plano-rv.nome" />
            </Rotulado>
            <Rotulado rotulo="Vale a partir de">
              <input type="month" className={`${CLASSE_CAMPO_BKO} w-full`} value={form.vigencia_inicio} onChange={(e) => mudar({ vigencia_inicio: e.target.value })} data-testid="plano-rv.vigencia" />
            </Rotulado>
            <div className="flex flex-col gap-1">
              <span className="text-[15px] font-semibold text-ink">Vale para</span>
              <div className="flex flex-wrap items-center gap-5">
                {(['vendedor', 'promotor'] as const).map((p) => (
                  <label key={p} className="flex min-h-[44px] items-center gap-2 text-[15px] text-ink">
                    <input type="checkbox" className="h-5 w-5" checked={form.perfis[p]} onChange={(e) => mudar({ perfis: { ...form.perfis, [p]: e.target.checked } })} data-testid={`plano-rv.perfil.${p}`} />
                    {rotuloDoPerfil(p)}
                  </label>
                ))}
              </div>
            </div>
            <Rotulado rotulo="Valor da RV com 100% (R$)">
              <input className={`${CLASSE_CAMPO_BKO} w-full text-right`} inputMode="decimal" placeholder="2.000,00" value={form.valor_maximo} onChange={(e) => mudar({ valor_maximo: e.target.value.replace(/[^\d,.]/g, '') })} data-testid="plano-rv.valor" />
            </Rotulado>
          </div>
          <h3 className="m-0 text-[15px] font-semibold text-ink">Indicadores</h3>
          <div className="flex flex-col gap-3">
            {INDICADORES_RV.map((ind) => {
              const regra = form.regras.find((r) => r.indicador === ind)!;
              return <RegraEditor key={ind} regra={regra} onChange={(r) => mudar({ regras: form.regras.map((x) => (x.indicador === ind ? r : x)) })} />;
            })}
          </div>
          <p className={`m-0 text-[15px] font-semibold ${somaDosPesos(form) === 100 ? 'text-ink' : 'text-danger'}`} data-testid="plano-rv.pesos" role="status">
            {textoDosPesos(form)}
          </p>
          {mensagens.length > 0 && (
            <div ref={aviso} tabIndex={-1} className="outline-none" data-testid="plano-rv.erros">
              <Notice tone="danger">
                {mensagens.length === 1 ? (
                  mensagens[0]
                ) : (
                  <ul className="m-0 list-disc pl-4">
                    {mensagens.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                )}
              </Notice>
            </div>
          )}
        </fieldset>
        <Simulador corpo={validacao.ok ? validacao.corpo : null} motivo={validacao.ok ? null : (validacao.erros[0] ?? null)} ating={ating} setAting={setAting} />
      </div>
    </JanelaCadastro>
  );
}
