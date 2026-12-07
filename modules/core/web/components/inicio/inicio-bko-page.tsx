'use client';

import { PROPORCAO_LOGO_MACUXI_FDV, SRC_LOGO_MACUXI_FDV_POSITIVO } from './logo-macuxi-fdv-positivo';

/**
 * Tela de Início padrão do BKO Macuxi FDV (`/bko`):
 * logomarca oficial positiva do Macuxi Força de Vendas centralizada (~metade da largura útil) + "Seja bem vindo!".
 * MENOS É MAIS: sem cartões extras nem excessos.
 */
export function InicioBkoPage() {
  return (
    <section
      data-testid="inicio-bko"
      aria-labelledby="inicio-bko-titulo"
      className="flex min-h-[calc(100dvh-180px)] flex-col items-center justify-center gap-6 px-4 py-6 text-center max-sm:min-h-[calc(100dvh-160px)] max-sm:gap-5"
    >
      <h1 id="inicio-bko-titulo" className="sr-only">
        Início
      </h1>
      <img
        src={SRC_LOGO_MACUXI_FDV_POSITIVO}
        alt="Macuxi Força de Vendas"
        width={Math.round(112 * PROPORCAO_LOGO_MACUXI_FDV)}
        height={112}
        className="block h-auto w-[min(50%,520px)] min-w-[220px] max-w-[74vw] max-sm:w-[min(74%,300px)] max-sm:min-w-0"
      />
      <p className="m-0 text-[clamp(22px,2.4vw,30px)] font-semibold tracking-[-0.01em] text-accent-ink">
        Seja bem vindo!
      </p>
    </section>
  );
}
