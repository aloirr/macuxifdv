/**
 * R-20261115-071000 (dono do produto, 15/11/2026: "Padrão da senha é o olho para mostrar e ocultar"): `CampoSenha`, o campo de
 * senha único da web (BKO e portal de implantação). Spec: docs/design/campo-senha/spec.md.
 *
 * - Botão só com ícone, dentro do campo, à direita, alvo de 44 px: `IconEye` com a senha oculta ("Mostrar senha"),
 *   `IconEyeOff` com a senha visível ("Ocultar senha"); o texto fica só no `aria-label` (sem "Mostrar"/"Esconder" na tela).
 * - Controlado e sem hooks (o teste chama o componente como função): a tela guarda `visivel` e troca no `onAlternar`; em
 *   "Crie sua senha" o mesmo estado vale para os dois campos. Sem `onAlternar` o campo não tem olho.
 * - `autoComplete` `current-password` (padrão) ou `new-password` (`finalidade="criacao"`); sem corretor nem maiúscula.
 * - `descrito` liga a lista das regras (`RegrasDaSenha`) pelo `aria-describedby`, junto com o erro (`<id>-erro`).
 */
import type { InputHTMLAttributes } from 'react';

import { rotuloDoOlhoDaSenha, type FinalidadeSenha } from '../comum/senha';
import { IconEye, IconEyeOff } from './icons';
import { AsteriscoObrigatorio, CLASSE_CAMPO, CLASSE_CAMPO_ACESSO, cx } from './ui';

/** Botão do olho: 44 × 44 px, colado à direita do campo. */
export const OLHO_SENHA_CSS =
  'absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-xl text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent';

/** Botão do olho na variante compacta: 34 × 34 px no desktop (44 px no celular), alinhado à altura do `CLASSE_CAMPO`. */
export const OLHO_SENHA_COMPACTO_CSS =
  'absolute right-0 top-0 flex h-[34px] w-[34px] max-sm:h-[44px] max-sm:w-[44px] items-center justify-center rounded-md text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent';

export type CampoSenhaProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'id' | 'autoComplete' | 'spellCheck' | 'autoCapitalize' | 'autoCorrect'> & {
  /** Id do campo (o `<label>` aponta para ele; o erro usa `<id>-erro`). */
  id: string;
  rotulo: string;
  /** A senha está à mostra agora (estado da tela). */
  visivel: boolean;
  /** Clique no olho. Ausente = campo sem olho. */
  onAlternar?: () => void;
  /** `login` (padrão): `current-password`; `criacao`: `new-password`. */
  finalidade?: FinalidadeSenha;
  /** Quando `true`, usa `CLASSE_CAMPO` (34 px no desktop) e olho compacto para alinhar em formulários BKO/Portal. */
  compacto?: boolean;
  erro?: string | null;
  /** Id de outro texto que descreve o campo (lista das regras). */
  descrito?: string;
  testId?: string;
  className?: string;
};

export function CampoSenha({
  id,
  rotulo,
  visivel,
  onAlternar,
  finalidade = 'login',
  compacto = false,
  erro,
  descrito,
  testId,
  className,
  ...rest
}: CampoSenhaProps) {
  const idErro = `${id}-erro`;
  const ligados = [descrito, erro ? idErro : null].filter(Boolean).join(' ') || undefined;
  const tamanhoIcone = compacto ? 16 : 18;
  const obrigatorio = Boolean(rest.required);
  return (
    <div className={cx('flex min-w-0 flex-col gap-1', className)}>
      <label htmlFor={id} className={compacto ? 'text-[12px] font-semibold text-accent-ink' : 'text-[13px] font-semibold text-ink'}>
        {rotulo}
        {obrigatorio && <AsteriscoObrigatorio />}
      </label>
      <div className="relative">
        <input
          {...rest}
          id={id}
          data-testid={testId}
          type={visivel ? 'text' : 'password'}
          autoComplete={finalidade === 'criacao' ? 'new-password' : 'current-password'}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          aria-invalid={erro ? true : undefined}
          aria-describedby={ligados}
          className={cx(
            compacto ? CLASSE_CAMPO : CLASSE_CAMPO_ACESSO,
            obrigatorio && !rest.disabled && !erro && 'bg-[#FFF8EB] border-[#A47838]',
            onAlternar && (compacto ? 'pr-9' : 'pr-12'),
          )}
        />
        {onAlternar && (
          <button
            type="button"
            data-testid={testId ? `${testId}.olho` : undefined}
            aria-label={rotuloDoOlhoDaSenha(visivel)}
            onClick={onAlternar}
            className={compacto ? OLHO_SENHA_COMPACTO_CSS : OLHO_SENHA_CSS}
          >
            {visivel ? <IconEyeOff size={tamanhoIcone} /> : <IconEye size={tamanhoIcone} />}
          </button>
        )}
      </div>
      {erro && (
        <span id={idErro} className="text-[12px] text-danger">
          {erro}
        </span>
      )}
    </div>
  );
}
