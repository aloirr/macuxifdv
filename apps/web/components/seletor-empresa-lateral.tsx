'use client';

/**
 * T-0229: caixa da empresa ativa no topo do menu lateral esquerdo (igual ao Macuxi ERP, `SeletorEmpresaLateral`).
 * A empresa saiu da caixa de perfil no canto superior direito e passa a abrir o menu lateral (desktop e gaveta móvel).
 */
export function SeletorEmpresaLateral({
  empresa,
  codigo,
}: {
  empresa: string;
  codigo?: string | null;
}) {
  const nome = empresa.trim();
  if (!nome) return null;
  const cod = codigo?.trim() || null;
  return (
    <div
      data-testid="menu-bko.empresa"
      className="mb-3 flex min-h-11 items-center rounded-lg border border-texto-apoio bg-nav-active px-3 py-2 text-left text-white"
    >
      <span className="flex min-w-0 flex-1 flex-col leading-[1.25]">
        <span title={nome} className="truncate text-[13px] font-medium text-white">
          {nome}
        </span>
        {cod && <span className="truncate font-mono text-[12px] text-nav-text">{cod}</span>}
      </span>
    </div>
  );
}
