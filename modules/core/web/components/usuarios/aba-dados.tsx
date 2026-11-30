'use client';

import type { RefObject } from 'react';
import { Badge, Button, CampoFormulario, CLASSE_CAMPO, IconAlert, IconUser, rotuloDoPerfil } from '@macuxi/ui/web';
import { BotoesDeEscolha } from '../botoes-de-escolha';
import type { UsuarioItem } from '../../../contracts';
import { ERRO_SEM_PERFIL, PLACEHOLDER_SEM_EMAIL, codigoFdvParaLista, type FormularioUsuario, type SeloDoUsuario } from '../../lib/usuarios';
import { erroDaFilialCadastro, escolherCadastro, type FilialOpcao } from '../../lib/filial-usuario';

export interface PropsAbaDados {
  form: FormularioUsuario;
  upd: (patch: Partial<FormularioUsuario>) => void;
  /** Erro do campo, só depois da primeira tentativa de salvar. */
  erroDe: (campo: string) => string | undefined;
  tentou: boolean;
  opcoesDePerfil: ReadonlyArray<{ codigo: string; nome: string }>;
  /** Usuário em edição; `null` = novo. */
  editando: UsuarioItem | null;
  /** `usuario.filial_editar`: sem a chave, a filial de cadastro não aparece (a API mantém a atual). */
  podeFilial: boolean;
  filiais: readonly FilialOpcao[];
  campoNome: RefObject<HTMLInputElement | null>;
  /** Selo de bloqueio do usuário em edição, para quem pode desbloquear. */
  bloqueio: SeloDoUsuario | null;
  desbloqueando: boolean;
  aoDesbloquear: () => void;
  /** "Vincular vendedor do ERP" (RN-CORE-58): só chega quando a regra libera o botão. */
  aoVincular: (() => void) | null;
  aoCopiarCodigoFdv: (codigo: string) => void;
}

/**
 * Aba "Dados" da janela de usuário: Nome, E-mail, Perfil, Acessa o sistema (Sim | Não, RN-CORE-85), Filial de cadastro, Código no ERP e, na edição,
 * o Código FDV. Sem acesso, o e-mail é opcional; o erro de licença aparece só aqui, no campo (T-0214, §5).
 */
export function AbaDados({ form, upd, erroDe, tentou, opcoesDePerfil, editando, podeFilial, filiais, campoNome, bloqueio, desbloqueando, aoDesbloquear, aoVincular, aoCopiarCodigoFdv }: PropsAbaDados) {
  return (
    <div className="flex flex-col gap-4">
      {editando && bloqueio?.bloqueado && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3 py-[3px]" data-testid="usuarios.gaveta-bloqueio">
          <Badge tone={bloqueio.tom}>{bloqueio.texto}</Badge>
          <Button size="sm" disabled={desbloqueando} onClick={aoDesbloquear} data-testid="usuarios.gaveta-desbloquear">
            {desbloqueando ? 'Desbloqueando…' : 'Desbloquear'}
          </Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
        <CampoFormulario rotulo="Nome" erro={erroDe('nome')}>
          <input ref={campoNome} value={form.nome} onChange={(e) => upd({ nome: e.target.value })} className={CLASSE_CAMPO} aria-invalid={!!erroDe('nome') || undefined} data-testid="usuarios.campo-nome" />
        </CampoFormulario>
        <CampoFormulario rotulo="E-mail" opcional={!form.acessa_sistema} erro={erroDe('email')}>
          <input type="email" value={form.email} placeholder={form.email_tecnico ? PLACEHOLDER_SEM_EMAIL : undefined} onChange={(e) => upd({ email: e.target.value })} className={CLASSE_CAMPO} aria-invalid={!!erroDe('email') || undefined} data-testid="usuarios.campo-email" />
        </CampoFormulario>
        <CampoFormulario rotulo="Perfil" erro={tentou && form.perfis.length === 0 ? ERRO_SEM_PERFIL : undefined}>
          <select value={form.perfis[0] ?? ''} onChange={(e) => upd({ perfis: e.target.value ? [e.target.value] : [], superior_id: '' })} className={CLASSE_CAMPO} data-testid="usuarios.campo-perfis">
            <option value="">Escolha…</option>
            {opcoesDePerfil.map((p) => (
              <option key={p.codigo} value={p.codigo}>
                {rotuloDoPerfil(p.codigo, { nome: p.nome })}
              </option>
            ))}
          </select>
        </CampoFormulario>
        <div className="flex min-w-0 flex-col gap-1" data-testid="usuarios.campo-acesso">
          <span id="usuarios-acesso-rotulo" className="text-[13px] font-semibold text-ink">
            Acessa o sistema
          </span>
          <BotoesDeEscolha
            rotulo="Acessa o sistema"
            opcoes={[
              { id: 'sim', rotulo: 'Sim' },
              { id: 'nao', rotulo: 'Não' },
            ]}
            valor={form.acessa_sistema ? 'sim' : 'nao'}
            onChange={(v) => upd({ acessa_sistema: v === 'sim' })}
            testId="usuarios.campo-acessa"
          />
          {erroDe('acessa_sistema') && (
            <span className="flex items-start gap-1 text-[12px] font-normal text-danger" data-testid="usuarios.erro-acesso">
              <IconAlert size={13} className="mt-[2px] shrink-0" />
              {erroDe('acessa_sistema')}
            </span>
          )}
        </div>
        {podeFilial && (
          <CampoFormulario rotulo="Filial de cadastro" erro={erroDaFilialCadastro(form, tentou)}>
            <select value={form.filial_cadastro_id} onChange={(e) => upd(escolherCadastro(form, e.target.value))} className={CLASSE_CAMPO} data-testid="usuarios.campo-filial-cadastro">
              <option value="">Escolha…</option>
              {filiais.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nome}
                </option>
              ))}
            </select>
          </CampoFormulario>
        )}
        <CampoFormulario rotulo="Código no ERP" erro={erroDe('external_id')}>
          <input value={form.external_id} maxLength={100} onChange={(e) => upd({ external_id: e.target.value })} className={CLASSE_CAMPO} aria-invalid={!!erroDe('external_id') || undefined} data-testid="usuarios.campo-external-id" />
        </CampoFormulario>
        {editando && (
          <div className="flex min-w-0 flex-col gap-1 text-[13px] font-semibold text-ink">
            <span>Código FDV</span>
            <span className="flex h-[42px] items-center gap-2 rounded-xl border border-line bg-ground pr-1 pl-3" data-testid="usuarios.codigo-fdv">
              <span className="flex-1 font-mono text-[15px] font-medium text-ink" data-testid="usuarios.campo-codigo-fdv">
                {codigoFdvParaLista(editando)}
              </span>
              {editando.codigo_fdv && (
                <button type="button" aria-label="Copiar código FDV" onClick={() => aoCopiarCodigoFdv(editando.codigo_fdv!)} className="flex h-[36px] w-[36px] items-center justify-center rounded-lg border border-line bg-surface text-ink" data-testid="usuarios.copiar-codigo-fdv">
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                    <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
                    <path d="M10.5 3.5V3a1.5 1.5 0 0 0-1.5-1.5H3A1.5 1.5 0 0 0 1.5 3v6A1.5 1.5 0 0 0 3 10.5h.5" />
                  </svg>
                </button>
              )}
            </span>
          </div>
        )}
      </div>
      {aoVincular && (
        <div>
          <Button onClick={aoVincular} data-testid="usuarios.vincular">
            <IconUser size={18} /> Vincular vendedor do ERP
          </Button>
        </div>
      )}
    </div>
  );
}
