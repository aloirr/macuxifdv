'use client';

/**
 * Bloco "Administrador da empresa" da Nova empresa (T-0252, Paridade 1:1 com ERP T-0240; RN-CORE-34):
 * - Nome completo, Usuário (login e e-mail com afixo fixo `@<subdominio>.macuxifdv.com.br`, sem código da empresa),
 *   Senha inicial com regras globais ao vivo (8+ caracteres, letras e caractere especial, RN-CORE-32) e opções
 *   `Exigir troca de senha no primeiro acesso` e `Ativar caixa postal em Plataforma › E-mail (mesma senha)`.
 * - A senha só vive no estado de quem chama (nunca em storage, URL ou log).
 */
import { useState } from 'react';
import { faltasNaSenha, mensagemDaSenha, SENHA_MIN_CARACTERES } from '@macuxi/core/contracts';
import { DOMINIO_BASE_MACUXI } from '@macuxi/platform-sdk';
import { AsteriscoObrigatorio, CampoSenha, CLASSE_CAMPO_ACESSO, cx, Notice, Panel, RegrasDaSenha, SENHA_ATENDE_AS_REGRAS } from '@macuxi/ui/web';

import { Campo } from '@/components/campo-acesso';
import { normalizarUsuarioCorporativo, TEXTOS_ADMIN, type AdminDoForm } from '@/lib/portal-nova-empresa';

export interface PropsAdminInicial {
  admin: AdminDoForm;
  /** Subdomínio da empresa para afixo `@<subdominio>.macuxifdv.com.br` (quando vazio, usa `@macuxifdv.com.br`). */
  subdominio?: string;
  /** Erros por campo (`admin.nome`, `admin.email`, `admin.senha`). */
  erros: Readonly<Record<string, string>>;
  /** Erro do bloco inteiro (422 `RN-CORE-34`). */
  erroAdmin: string | null;
  /** Tentou criar com a senha fora da RN-CORE-32: as faltas ficam em vermelho. */
  destacarSenha: boolean;
  /** Omite o `<Panel title="Administrador da empresa">` externo quando já inserido na etapa "Administrador" do popup. */
  semPainel?: boolean;
  aoMudar: (campo: 'nome' | 'email' | 'senha', valor: string) => void;
  aoMudarOpcao?: (campo: 'deve_trocar_senha' | 'ativar_email_corporativo', valor: boolean) => void;
}

export function AdminInicial({
  admin,
  subdominio = '',
  erros,
  erroAdmin,
  destacarSenha,
  semPainel = false,
  aoMudar,
  aoMudarOpcao,
}: PropsAdminInicial) {
  const [senhaVisivel, setSenhaVisivel] = useState(false);
  const faltas = faltasNaSenha(admin.senha);
  const sufixoDominio = subdominio.trim() ? `@${subdominio.trim().toLowerCase()}.${DOMINIO_BASE_MACUXI}` : `@${DOMINIO_BASE_MACUXI}`;
  const usarAfixo = Boolean(subdominio.trim()) && !admin.email.includes('@');

  const conteudo = (
    <div data-testid="empresa.admin" className="grid grid-cols-12 gap-4">
      {erroAdmin && (
        <div data-testid="empresa.admin-erro" className="col-span-12">
          <Notice tone="danger">{erroAdmin}</Notice>
        </div>
      )}

      <div className="col-span-12 sm:col-span-5">
        <Campo
          rotulo="Nome completo"
          testId="empresa.admin-nome"
          required
          autoComplete="off"
          value={admin.nome}
          erro={erros['admin.nome']}
          onChange={(e) => aoMudar('nome', e.target.value)}
        />
      </div>

      <div className="col-span-12 flex flex-col gap-1 sm:col-span-7">
        {usarAfixo ? (
          <>
            <label htmlFor="empresa-admin-email" className="text-[13px] font-semibold text-ink">
              Usuário (login e e-mail)<AsteriscoObrigatorio />
            </label>
            <div
              className={cx(
                'flex min-h-11 flex-col overflow-hidden rounded-xl border bg-surface focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent sm:flex-row sm:items-stretch',
                erros['admin.email'] ? 'border-danger' : 'border-campo-obrigatorio-borda',
              )}
            >
              <input
                id="empresa-admin-email"
                data-testid="empresa.admin-email"
                required
                aria-required="true"
                autoComplete="off"
                spellCheck={false}
                placeholder="nome.sobrenome"
                aria-invalid={erros['admin.email'] ? true : undefined}
                aria-describedby={erros['admin.email'] ? 'empresa-admin-email-erro' : undefined}
                value={admin.email}
                onChange={(e) => aoMudar('email', normalizarUsuarioCorporativo(e.target.value))}
                className="min-h-11 min-w-0 flex-1 bg-transparent px-3 text-[15px] text-ink"
              />
              <span className="flex items-center border-t border-line bg-ground px-3 py-1.5 text-[13px] font-medium break-all text-ink-2 sm:border-t-0 sm:border-l sm:py-0 sm:whitespace-nowrap">
                {sufixoDominio}
              </span>
            </div>
            {erros['admin.email'] && (
              <span id="empresa-admin-email-erro" className="text-[12px] text-danger">
                {erros['admin.email']}
              </span>
            )}
          </>
        ) : (
          <Campo
            rotulo="E-mail"
            testId="empresa.admin-email"
            type="email"
            required
            autoComplete="off"
            spellCheck={false}
            value={admin.email}
            erro={erros['admin.email']}
            onChange={(e) => aoMudar('email', e.target.value)}
          />
        )}
      </div>

      <div className="col-span-12 flex flex-col gap-2 sm:col-span-6">
        <CampoSenha
          id="empresa-admin-senha"
          rotulo="Senha inicial"
          testId="empresa.admin-senha"
          finalidade="criacao"
          required
          visivel={senhaVisivel}
          onAlternar={() => setSenhaVisivel((v) => !v)}
          descrito="empresa-admin-senha-regras"
          value={admin.senha}
          erro={erros['admin.senha']}
          onChange={(e) => aoMudar('senha', e.target.value)}
        />
        <RegrasDaSenha
          id="empresa-admin-senha-regras"
          testId="empresa.admin-regras"
          faltas={faltas}
          destacar={destacarSenha && admin.senha !== '' && faltas.length > 0}
          minimo={SENHA_MIN_CARACTERES}
          resumo={mensagemDaSenha(faltas, admin.senha) ?? SENHA_ATENDE_AS_REGRAS}
        />
      </div>

      <div className="col-span-12 flex flex-col gap-2 sm:col-span-6">
        <span className="text-[13px] font-semibold text-ink">Opções de acesso</span>
        <label className={cx(CLASSE_CAMPO_ACESSO, 'flex h-auto min-h-11 cursor-pointer items-center gap-2.5 py-2')}>
          <input
            type="checkbox"
            data-testid="empresa.admin-trocar-senha"
            className="h-[18px] w-[18px] shrink-0 accent-accent"
            checked={admin.deve_trocar_senha ?? true}
            onChange={(e) => aoMudarOpcao?.('deve_trocar_senha', e.target.checked)}
          />
          <span className="text-[13px] font-medium text-ink">Exigir troca de senha no primeiro acesso</span>
        </label>
        <label className={cx(CLASSE_CAMPO_ACESSO, 'flex h-auto min-h-11 cursor-pointer items-center gap-2.5 py-2')}>
          <input
            type="checkbox"
            data-testid="empresa.admin-ativar-email"
            className="h-[18px] w-[18px] shrink-0 accent-accent"
            checked={admin.ativar_email_corporativo ?? false}
            onChange={(e) => aoMudarOpcao?.('ativar_email_corporativo', e.target.checked)}
          />
          <span className="text-[13px] font-medium text-ink">Ativar caixa postal em Plataforma › E-mail (mesma senha)</span>
        </label>
      </div>
    </div>
  );

  if (semPainel) return conteudo;
  return <Panel title={TEXTOS_ADMIN.titulo}>{conteudo}</Panel>;
}
