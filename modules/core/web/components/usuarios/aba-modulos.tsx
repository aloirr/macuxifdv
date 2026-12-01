'use client';

import type { ModuloId } from '@macuxi/platform-sdk';
import { IconeModulo } from '@macuxi/ui/web';
import type { modulosExibiveis } from '../../lib/acesso';

export interface PropsAbaModulos {
  /** Módulos contratados que aparecem para o usuário (Core, Catálogo e Integração ficam de fora). */
  modulos: ReturnType<typeof modulosExibiveis>;
  /** Módulos que o perfil tem (RN-CORE-01): o que não está aqui aparece desligado. */
  doPerfil: readonly ModuloId[];
  /** Módulos efetivos do formulário (perfil menos as exceções do usuário). */
  marcados: readonly string[];
  aoAlternar: (id: ModuloId, marcado: boolean) => void;
}

/** Aba "Módulos": a exceção do usuário só remove, e só dentro do que o perfil tem (RN-CORE-01). */
export function AbaModulos({ modulos, doPerfil, marcados, aoAlternar }: PropsAbaModulos) {
  return (
    <fieldset className="m-0 grid grid-cols-2 gap-2 border-0 p-0 max-sm:grid-cols-1" data-testid="usuarios.modulos-campo">
      <legend className="sr-only">Módulos</legend>
      {modulos.map((m) => {
        const noPerfil = doPerfil.includes(m.id);
        const marcado = marcados.includes(m.id);
        return (
          <label key={m.id} className={`flex min-h-[48px] items-center gap-3 rounded-xl border border-line bg-surface px-3 text-[15px] font-semibold ${noPerfil ? 'text-ink' : 'text-disabled'}`}>
            <input type="checkbox" className="h-5 w-5 accent-accent" checked={marcado} disabled={!noPerfil} onChange={() => aoAlternar(m.id, marcado)} data-testid={`usuarios.modulo.${m.id}`} />
            <IconeModulo id={m.id} size={18} />
            {m.nome}
          </label>
        );
      })}
    </fieldset>
  );
}
