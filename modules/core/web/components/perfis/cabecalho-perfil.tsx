import { CARGOS, type Cargo } from '@macuxi/platform-sdk';
import { IconLock, rotuloDoPerfil } from '@macuxi/ui/web';
import type { ModeloDePerfilItem } from '../../../contracts';
import { ROTULO_CARGO } from '../../../contracts/cargos';
import { ErroCampo } from '../campo';

export const CAMPO = 'h-[44px] w-full rounded-xl border border-field bg-surface px-3 text-[15px] font-normal text-ink disabled:bg-ground disabled:text-ink-2';

/** "Perfis da empresa / Modelos": a origem de uma cópia de permissões (valor `perfil:<codigo>` ou `modelo:<modelo>`; ver `origemDoValor`). */
export function SeletorDeOrigem({ valor, onChange, perfis, modelos, vazio, rotulo, testId }: { valor: string; onChange: (v: string) => void; perfis: readonly { codigo: string; nome: string }[]; modelos: readonly Pick<ModeloDePerfilItem, 'modelo' | 'nome'>[]; vazio: string; rotulo?: string; testId: string }) {
  return (
    <select className={CAMPO} value={valor} onChange={(e) => onChange(e.target.value)} aria-label={rotulo} data-testid={testId}>
      <option value="">{vazio}</option>
      <optgroup label="Perfis da empresa">
        {perfis.map((p) => (
          <option key={p.codigo} value={`perfil:${p.codigo}`}>
            {rotuloDoPerfil(p.codigo, { nome: p.nome })}
          </option>
        ))}
      </optgroup>
      <optgroup label="Modelos">
        {modelos.map((m) => (
          <option key={m.modelo} value={`modelo:${m.modelo}`}>
            {rotuloDoPerfil(m.modelo, { nome: m.nome })}
          </option>
        ))}
      </optgroup>
    </select>
  );
}

export const MOTIVO_CARGO_TRAVADO = 'Não muda enquanto houver usuários neste perfil.';

/** Nome e Cargo do perfil em grade de 2 colunas (MENOS É MAIS). O Cargo fica travado, com o cadeado do kit e o motivo, quando o perfil tem usuários (ADR 0073 §2.5, item 9). */
export function IdentificacaoDoPerfil({
  nome,
  cargo,
  onNome,
  onCargo,
  cargoTravado = false,
  erroNome,
  erroCargo,
  idNome = 'perfil-nome',
}: {
  nome: string;
  cargo: Cargo | '';
  onNome: (v: string) => void;
  onCargo: (v: Cargo | '') => void;
  cargoTravado?: boolean;
  erroNome?: string | null;
  erroCargo?: string | null;
  idNome?: string;
}) {
  return (
    <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2" data-testid="perfil.identificacao">
      <label className="flex min-w-0 flex-col gap-1 text-[13px] font-semibold text-ink">
        Nome
        <input id={idNome} className={CAMPO} value={nome} maxLength={40} onChange={(e) => onNome(e.target.value)} aria-invalid={!!erroNome} aria-describedby={erroNome ? `${idNome}-erro` : undefined} data-testid="perfil.nome" />
        <ErroCampo id={`${idNome}-erro`} texto={erroNome ?? undefined} />
      </label>
      <div className="flex min-w-0 flex-col gap-1 text-[13px] font-semibold text-ink">
        <label htmlFor="perfil-cargo">Cargo</label>
        <select id="perfil-cargo" className={CAMPO} value={cargo} disabled={cargoTravado} onChange={(e) => onCargo(e.target.value as Cargo | '')} aria-invalid={!!erroCargo} aria-describedby={cargoTravado ? 'perfil-cargo-motivo' : undefined} data-testid="perfil.cargo">
          <option value="">Escolha…</option>
          {CARGOS.map((c) => (
            <option key={c} value={c}>
              {ROTULO_CARGO[c]}
            </option>
          ))}
        </select>
        {cargoTravado && (
          <span id="perfil-cargo-motivo" className="inline-flex items-center gap-1 text-[12px] font-normal text-ink-2" data-testid="perfil.cargo.motivo">
            <IconLock size={13} className="shrink-0" />
            {MOTIVO_CARGO_TRAVADO}
          </span>
        )}
        <ErroCampo id="perfil-cargo-erro" texto={erroCargo ?? undefined} />
      </div>
    </div>
  );
}
