'use client';

import type { RefObject } from 'react';
import { Badge, Button, CampoFormulario, CLASSE_CAMPO, IconUser, rotuloDoPerfil } from '@macuxi/ui/web';
import { aplicarMascaraDataBr, type UsuarioItem } from '../../../contracts';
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
  /** T-0250: domínio do subdomínio da empresa (`<slug>.macuxifdv.com.br`) para afixo fixo no login de novos usuários. */
  dominioEmpresa?: string | null;
  /** T-0250: quando a conta já existe no Macuxi ERP, oculta recriação de nome/senha e guia para `Liberar acesso`. */
  contaExistenteOutroSistema?: boolean;
  /** T-0250: dispara consulta anti-duplicidade via Hub HMAC ao sair do campo de login. */
  aoVerificarIdentidade?: (emailCompleto: string) => void;
}

/** Aba "Dados" da janela de usuário: Nome, Login (e-mail), Data de nascimento, E-mail de recuperação, Perfil, Filial de cadastro, Código ERP e, na edição, o Código FDV. */
export function AbaDados({
  form,
  upd,
  erroDe,
  tentou,
  opcoesDePerfil,
  editando,
  podeFilial,
  filiais,
  campoNome,
  bloqueio,
  desbloqueando,
  aoDesbloquear,
  aoVincular,
  aoCopiarCodigoFdv,
  dominioEmpresa,
  contaExistenteOutroSistema = false,
  aoVerificarIdentidade,
}: PropsAbaDados) {
  const sufixo = dominioEmpresa ? `@${dominioEmpresa}` : '';
  const usarAfixo = !editando && Boolean(sufixo);
  const parteLocal = usarAfixo && form.email.toLowerCase().endsWith(sufixo) ? form.email.slice(0, -sufixo.length) : form.email;

  const aoAlterarIdentificador = (bruto: string) => {
    const limpo = bruto.trim().toLowerCase();
    if (!usarAfixo) {
      upd({ email: bruto });
      return;
    }
    if (!limpo) {
      upd({ email: '' });
      return;
    }
    const local = limpo.includes('@') ? limpo.split('@')[0] ?? '' : limpo;
    upd({ email: local ? `${local}${sufixo}` : '' });
  };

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
        {!contaExistenteOutroSistema && (
          <CampoFormulario rotulo="Nome" erro={erroDe('nome')}>
            <input ref={campoNome} value={form.nome} onChange={(e) => upd({ nome: e.target.value })} className={CLASSE_CAMPO} aria-invalid={!!erroDe('nome') || undefined} data-testid="usuarios.campo-nome" />
          </CampoFormulario>
        )}
        <CampoFormulario rotulo={usarAfixo ? 'Login (e-mail)' : 'E-mail'} erro={erroDe('email')}>
          {usarAfixo ? (
            <div className="flex h-[42px] w-full items-stretch overflow-hidden rounded-xl border border-field bg-surface focus-within:border-accent">
              <input
                type="text"
                value={parteLocal}
                placeholder="usuario"
                autoComplete="off"
                onChange={(e) => aoAlterarIdentificador(e.target.value)}
                onBlur={() => {
                  if (form.email && aoVerificarIdentidade) aoVerificarIdentidade(form.email);
                }}
                className="min-w-0 flex-1 border-0 bg-transparent px-3 text-[15px] text-ink outline-none"
                aria-invalid={!!erroDe('email') || undefined}
                data-testid="usuarios.campo-email"
              />
              <span
                className="flex shrink-0 items-center border-l border-line bg-ground px-2.5 font-mono text-[12px] text-ink-2"
                data-testid="usuarios.afixo-subdominio"
              >
                {sufixo}
              </span>
            </div>
          ) : (
            <input
              type="email"
              value={form.email}
              placeholder={form.email_tecnico ? PLACEHOLDER_SEM_EMAIL : undefined}
              onChange={(e) => upd({ email: e.target.value })}
              onBlur={() => {
                if (!editando && form.email && aoVerificarIdentidade) aoVerificarIdentidade(form.email);
              }}
              className={CLASSE_CAMPO}
              aria-invalid={!!erroDe('email') || undefined}
              data-testid="usuarios.campo-email"
            />
          )}
        </CampoFormulario>
        {!contaExistenteOutroSistema && (
          <>
            <CampoFormulario rotulo="Data de nascimento" opcional={Boolean(editando)} erro={erroDe('data_nascimento')}>
              <input
                type="text"
                inputMode="numeric"
                placeholder="DD/MM/AAAA"
                maxLength={10}
                required={!editando}
                aria-required={!editando || undefined}
                value={form.data_nascimento}
                onChange={(e) => upd({ data_nascimento: aplicarMascaraDataBr(e.target.value) })}
                className={CLASSE_CAMPO}
                aria-invalid={!!erroDe('data_nascimento') || undefined}
                data-testid="usuarios.campo-data-nascimento"
              />
            </CampoFormulario>
            <CampoFormulario rotulo="E-mail de recuperação" opcional erro={erroDe('email_recuperacao')}>
              <input
                type="email"
                placeholder="nome@exemplo.com.br"
                maxLength={180}
                value={form.email_recuperacao}
                onChange={(e) => upd({ email_recuperacao: e.target.value })}
                className={CLASSE_CAMPO}
                aria-invalid={!!erroDe('email_recuperacao') || undefined}
                data-testid="usuarios.campo-email-recuperacao"
              />
            </CampoFormulario>
          </>
        )}
        <CampoFormulario rotulo="Perfil" erro={tentou && form.perfis.length === 0 ? ERRO_SEM_PERFIL : undefined}>
          <select value={form.perfis[0] ?? ''} onChange={(e) => upd({ perfis: e.target.value ? [e.target.value] : [] })} className={CLASSE_CAMPO} data-testid="usuarios.campo-perfis">
            <option value="">Escolha…</option>
            {opcoesDePerfil.map((p) => (
              <option key={p.codigo} value={p.codigo}>
                {rotuloDoPerfil(p.codigo, { nome: p.nome })}
              </option>
            ))}
          </select>
        </CampoFormulario>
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
        {!contaExistenteOutroSistema && (
          <CampoFormulario rotulo="Código ERP" erro={erroDe('external_id')}>
            <input value={form.external_id} maxLength={100} onChange={(e) => upd({ external_id: e.target.value })} className={CLASSE_CAMPO} aria-invalid={!!erroDe('external_id') || undefined} data-testid="usuarios.campo-external-id" />
          </CampoFormulario>
        )}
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
