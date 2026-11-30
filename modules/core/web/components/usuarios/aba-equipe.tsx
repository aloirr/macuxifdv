'use client';

import type { HorarioAlmoco } from '../../../contracts';
import { CampoFormulario, CLASSE_CAMPO } from '@macuxi/ui/web';
import type { RegrasDoCargo } from '../../../domain/cargos';
import { rotuloDoAlmoco } from '../../../domain/jornada';
import { alternarVenda, descricaoParaLeitor, ROTULO_FILIAL_DE_CADASTRO, vendaTravada, type FilialOpcao } from '../../lib/filial-usuario';
import { ROTULO_SEM_SUPERIOR, type OpcaoDeSuperior } from '../../lib/hierarquia-usuario';
import type { FormularioUsuario } from '../../lib/usuarios';

export interface PropsAbaEquipe {
  form: FormularioUsuario;
  upd: (patch: Partial<FormularioUsuario>) => void;
  erroDe: (campo: string) => string | undefined;
  /** Cargo do perfil escolhido (RN-CORE-55): só o nome da equipe (Supervisor) depende dele. */
  regras: RegrasDoCargo;
  /** RN-CORE-83: candidatos a superior ("Nome · Perfil"), já sem o próprio e sem quem está abaixo (sem ciclo). */
  superiores: readonly OpcaoDeSuperior[];
  /** RN-CORE-84: o gerente herdado do superior escolhido (só leitura). */
  gerente: string;
  podeFilial: boolean;
  filiais: readonly FilialOpcao[];
  padraoAlmoco: HorarioAlmoco;
}

/** Aba "Equipe e expediente": Superior imediato, Gerente (herdado, só leitura), Nome da equipe (Supervisor), Filiais de venda e Horário de almoço (RN-CORE-44, 83, 84; T-0176, T-0214). */
export function AbaEquipe({ form, upd, erroDe, regras, superiores, gerente, podeFilial, filiais, padraoAlmoco }: PropsAbaEquipe) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
        <CampoFormulario rotulo="Superior imediato" erro={erroDe('superior_id')}>
          <select value={form.superior_id} onChange={(ev) => upd({ superior_id: ev.target.value })} className={CLASSE_CAMPO} aria-invalid={!!erroDe('superior_id') || undefined} data-testid="usuarios.campo-superior">
            <option value="">{ROTULO_SEM_SUPERIOR}</option>
            {superiores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.texto}
              </option>
            ))}
          </select>
        </CampoFormulario>
        <CampoFormulario rotulo="Gerente" opcional={false}>
          <input value={gerente} readOnly tabIndex={-1} className={`${CLASSE_CAMPO} !bg-neutral-soft`} aria-readonly="true" data-testid="usuarios.campo-gerente" />
        </CampoFormulario>
        {regras.nomeEquipe !== 'nao' && (
          <CampoFormulario rotulo="Nome da equipe" opcional={regras.nomeEquipe !== 'obrigatorio'} erro={erroDe('equipe_nome')}>
            <input value={form.equipe_nome} maxLength={80} onChange={(e) => upd({ equipe_nome: e.target.value })} className={CLASSE_CAMPO} aria-invalid={!!erroDe('equipe_nome') || undefined} data-testid="usuarios.campo-equipe-nome" />
          </CampoFormulario>
        )}
      </div>
      {podeFilial && (
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0" data-testid="usuarios.filiais-venda">
          <legend className="mb-1 p-0 text-[13px] font-semibold text-ink">Filiais de venda</legend>
          <div className="grid grid-cols-2 gap-2 max-sm:grid-cols-1">
            {filiais.map((f) => {
              const travada = vendaTravada(form, f.id);
              return (
                <label key={f.id} className={`flex min-h-[48px] items-center gap-3 rounded-xl border border-line px-3 text-[15px] font-semibold text-ink ${travada ? 'bg-ground' : 'bg-surface'}`}>
                  <input
                    type="checkbox"
                    className="h-5 w-5 accent-accent"
                    checked={form.filial_venda_ids.includes(f.id)}
                    aria-disabled={travada || undefined}
                    aria-label={descricaoParaLeitor(f.nome, form, f.id)}
                    onChange={() => !travada && upd(alternarVenda(form, f.id))}
                    data-testid={`usuarios.filial-venda.${f.id}`}
                  />
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    {f.nome}
                    {travada && <span className="text-[12px] font-normal text-ink-2">{ROTULO_FILIAL_DE_CADASTRO}</span>}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0" data-testid="usuarios.jornada">
        <legend className="mb-1 p-0 text-[13px] font-semibold text-ink">Horário de almoço</legend>
        <label className="flex min-h-[48px] items-center gap-3 rounded-xl border border-line bg-surface px-3 text-[15px] font-semibold text-ink">
          <input type="checkbox" className="h-5 w-5 accent-accent" checked={form.almoco_padrao} onChange={(e) => upd({ almoco_padrao: e.target.checked })} data-testid="usuarios.campo-almoco-padrao" />
          Padrão da empresa ({rotuloDoAlmoco(padraoAlmoco)})
        </label>
        {!form.almoco_padrao && (
          <div className="flex flex-wrap items-start gap-3">
            <CampoFormulario rotulo="Início" erro={erroDe('almoco_inicio')}>
              <input value={form.almoco_inicio} inputMode="numeric" aria-invalid={erroDe('almoco_inicio') ? true : undefined} onChange={(e) => upd({ almoco_inicio: e.target.value })} className={`${CLASSE_CAMPO} w-[120px]`} data-testid="usuarios.campo-almoco-inicio" />
            </CampoFormulario>
            <CampoFormulario rotulo="Fim" erro={erroDe('almoco_fim')}>
              <input value={form.almoco_fim} inputMode="numeric" aria-invalid={erroDe('almoco_fim') ? true : undefined} onChange={(e) => upd({ almoco_fim: e.target.value })} className={`${CLASSE_CAMPO} w-[120px]`} data-testid="usuarios.campo-almoco-fim" />
            </CampoFormulario>
          </div>
        )}
      </fieldset>
    </div>
  );
}
