'use client';

import type { HorarioAlmoco, UsuarioItem } from '../../../contracts';
import { CampoFormulario, CLASSE_CAMPO } from '@macuxi/ui/web';
import type { Cargo } from '@macuxi/platform-sdk';
import type { RegrasDoCargo } from '../../../domain/cargos';
import { rotuloDoAlmoco } from '../../../domain/jornada';
import { alternarVenda, descricaoParaLeitor, ROTULO_FILIAL_DE_CADASTRO, vendaTravada, type FilialOpcao } from '../../lib/filial-usuario';
import type { FormularioUsuario } from '../../lib/usuarios';

export interface PropsAbaEquipe {
  form: FormularioUsuario;
  upd: (patch: Partial<FormularioUsuario>) => void;
  erroDe: (campo: string) => string | undefined;
  /** Cargo do perfil escolhido (RN-CORE-55): decide quais campos de hierarquia existem. */
  cargo: Cargo | null;
  regras: RegrasDoCargo;
  gerentes: readonly UsuarioItem[];
  supervisores: readonly UsuarioItem[];
  /** Usuários ativos: o promotor troca de gerente e o supervisor escolhido some se não for dele. */
  ativos: readonly UsuarioItem[];
  podeFilial: boolean;
  filiais: readonly FilialOpcao[];
  padraoAlmoco: HorarioAlmoco;
}

/** Aba "Equipe e expediente": Gerente, Supervisor, Nome da equipe (conforme o cargo), Filiais de venda e Horário de almoço (RN-CORE-44, 55, 56; T-0176). */
export function AbaEquipe({ form, upd, erroDe, cargo, regras, gerentes, supervisores, ativos, podeFilial, filiais, padraoAlmoco }: PropsAbaEquipe) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
        {(regras.gerente === 'obrigatorio' || regras.gerente === 'opcional') && (
          <CampoFormulario rotulo="Gerente" opcional={regras.gerente === 'opcional'} erro={erroDe('gerente_id')}>
            <select
              value={form.gerente_id}
              onChange={(e) => upd({ gerente_id: e.target.value, ...(cargo === 'promotor' && ativos.find((x) => x.id === form.supervisor_id)?.gerente_id !== e.target.value ? { supervisor_id: '' } : {}) })}
              className={CLASSE_CAMPO}
              data-testid="usuarios.campo-gerente"
            >
              <option value="">Escolha…</option>
              {gerentes.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.nome}
                </option>
              ))}
            </select>
          </CampoFormulario>
        )}
        {regras.supervisor !== 'nao' && (
          <CampoFormulario rotulo="Supervisor" opcional={regras.supervisor === 'opcional'} erro={erroDe('supervisor_id')}>
            <select value={form.supervisor_id} onChange={(e) => upd({ supervisor_id: e.target.value })} className={CLASSE_CAMPO} data-testid="usuarios.campo-supervisor">
              <option value="">{regras.supervisor === 'opcional' ? 'Sem supervisor' : 'Escolha…'}</option>
              {supervisores.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.nome}
                </option>
              ))}
            </select>
          </CampoFormulario>
        )}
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
