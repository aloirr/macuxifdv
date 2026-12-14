import type { SVGProps } from 'react';

/** Ícones em traço (sem emoji), 24×24, herdam a cor do texto. */
type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 16, children, strokeWidth = 2, ...rest }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const IconCheck = (p: IconProps) => (
  <Svg strokeWidth={2.4} {...p}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Svg>
);
/** T-0218: "Copiar link" na janela do link de download. */
export const IconCopiar = (p: IconProps) => (
  <Svg {...p}>
    <rect x="9" y="9" width="12" height="12" rx="2" />
    <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
  </Svg>
);
export const IconAlert = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 9v4" />
    <path d="M12 17h.01" />
    <path d="M10.3 3.9 2.6 17.2A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0Z" />
  </Svg>
);
export const IconClock = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Svg>
);
export const IconX = (p: IconProps) => (
  <Svg {...p}>
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </Svg>
);
export const IconPlus = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 5v14" />
    <path d="M5 12h14" />
  </Svg>
);
export const IconTrash = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 7h16" />
    <path d="M10 11v6" />
    <path d="M14 11v6" />
    <path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
    <path d="M9 7V4h6v3" />
  </Svg>
);
export const IconDownload = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 4v11" />
    <path d="m7 10 5 5 5-5" />
    <path d="M5 20h14" />
  </Svg>
);
export const IconLogout = (p: IconProps) => (
  <Svg {...p}>
    <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" />
    <path d="M10 17l-5-5 5-5" />
    <path d="M5 12h11" />
  </Svg>
);
export const IconInfo = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5" />
    <path d="M12 8h.01" />
  </Svg>
);
export const IconLock = (p: IconProps) => (
  <Svg {...p}>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Svg>
);
export const IconTruck = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 6h11v10H3z" />
    <path d="M14 10h4l3 3v3h-7" />
    <circle cx="7" cy="18" r="2" />
    <circle cx="17" cy="18" r="2" />
  </Svg>
);
export const IconRoute = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="6" cy="19" r="2" />
    <circle cx="18" cy="5" r="2" />
    <path d="M8 19h8.5a3.5 3.5 0 0 0 0-7h-9a3.5 3.5 0 0 1 0-7H16" />
  </Svg>
);
export const IconPlug = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9 2v6" />
    <path d="M15 2v6" />
    <path d="M6 8h12v3a6 6 0 0 1-12 0z" />
    <path d="M12 17v5" />
  </Svg>
);
export const IconChevronRight = (p: IconProps) => (
  <Svg {...p}>
    <path d="m9 6 6 6-6 6" />
  </Svg>
);
/** Seta para a esquerda (T-0200): "Foto anterior" do ampliar e voltar. Par do `IconChevronRight`. */
export const IconChevronLeft = (p: IconProps) => (
  <Svg {...p}>
    <path d="m15 6-6 6 6 6" />
  </Svg>
);
/** Ampliar (T-0200, docs/design/fotos-cliente-v1039.md §1): duas setas para os cantos, no botão da foto em destaque. */
export const IconAmpliar = (p: IconProps) => (
  <Svg {...p}>
    <path d="M14 4h6v6" />
    <path d="M10 20H4v-6" />
    <path d="m20 4-7 7" />
    <path d="m4 20 7-7" />
  </Svg>
);
/** Foto (T-0200): moldura com sol e montanha, no estado "Sem foto". */
export const IconFoto = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="m4 18 5-5 4 4 3-3 4 4" />
  </Svg>
);
/** Seta dos selects (MC-0047). */
export const IconChevronDown = (p: IconProps) => (
  <Svg {...p}>
    <path d="m6 9 6 6 6-6" />
  </Svg>
);
export const IconUser = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21a8 8 0 0 1 16 0" />
  </Svg>
);
/** Olho do campo de senha (T-0093; `CampoSenha` do kit): `IconEye` no botão "Mostrar senha" (senha oculta); `IconEyeOff` no "Ocultar senha". */
export const IconEye = (p: IconProps) => (
  <Svg {...p}>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
);
export const IconEyeOff = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9.9 5.2A9.6 9.6 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-2.8 3.7" />
    <path d="M6.6 6.6C3.7 8.5 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" />
    <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    <path d="m3 3 18 18" />
  </Svg>
);
/** Lupa do `CampoBusca` (revisão do BKO §P4). */
export const IconBusca = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </Svg>
);
/** Traço único dos ícones de módulo e do "⋯" (validação da marca, RD-0367). */
const TRACO_DO_MODULO = 1.9;

/**
 * Ícones dos módulos (mapa id → nome → ícone em `./modulos`; MC-0042 e revisão do BKO §P10). Traço único de 1,9, sem cor
 * própria (herdam a cor do texto). Promotor = gôndola com produtos; Pesquisa = prancheta com respostas; Treinamento =
 * capelo; Vendedor = carrinho; Gestor = barras subindo; Core = quatro blocos; Catálogo = livro aberto; Integração = setas.
 */
export const IconPromotor = (p: IconProps) => (
  <Svg strokeWidth={TRACO_DO_MODULO} {...p}>
    <path d="M4 3v18" />
    <path d="M20 3v18" />
    <path d="M4 11h16" />
    <path d="M4 19h16" />
    <rect x="7" y="6" width="4" height="5" rx="0.5" />
    <rect x="13" y="7.5" width="4" height="3.5" rx="0.5" />
    <rect x="7" y="14.5" width="10" height="4.5" rx="0.5" />
  </Svg>
);
export const IconPesquisa = (p: IconProps) => (
  <Svg strokeWidth={TRACO_DO_MODULO} {...p}>
    <rect x="5" y="4" width="14" height="17" rx="2" />
    <path d="M9 2.5h6v3H9z" />
    <path d="m8.5 11 1.5 1.5 2.5-2.5" />
    <path d="M14.5 11.5H16" />
    <path d="m8.5 16.5 1.5 1.5 2.5-2.5" />
    <path d="M14.5 17H16" />
  </Svg>
);
export const IconTreinamento = (p: IconProps) => (
  <Svg strokeWidth={TRACO_DO_MODULO} {...p}>
    <path d="m2 9 10-5 10 5-10 5Z" />
    <path d="M6 11v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5" />
    <path d="M22 9v6" />
  </Svg>
);
export const IconVendedor = (p: IconProps) => (
  <Svg strokeWidth={TRACO_DO_MODULO} {...p}>
    <circle cx="9.5" cy="19.5" r="1.5" />
    <circle cx="17.5" cy="19.5" r="1.5" />
    <path d="M2.5 3.5h2.6l2.4 11.3a1.6 1.6 0 0 0 1.6 1.2h8.6a1.6 1.6 0 0 0 1.5-1.2L21 7.5H6" />
  </Svg>
);
export const IconGestor = (p: IconProps) => (
  <Svg strokeWidth={TRACO_DO_MODULO} {...p}>
    <path d="M3.5 20.5h17" />
    <path d="M7 16.5v-4" />
    <path d="M12 16.5v-8" />
    <path d="M17 16.5V4.5" />
  </Svg>
);
export const IconCore = (p: IconProps) => (
  <Svg strokeWidth={TRACO_DO_MODULO} {...p}>
    <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
    <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
  </Svg>
);
export const IconCatalogo = (p: IconProps) => (
  <Svg strokeWidth={TRACO_DO_MODULO} {...p}>
    <path d="M2.5 5h6a3.5 3.5 0 0 1 3.5 3.5V20a2.8 2.8 0 0 0-2.8-2.8H2.5z" />
    <path d="M21.5 5h-6A3.5 3.5 0 0 0 12 8.5V20a2.8 2.8 0 0 1 2.8-2.8h6.7z" />
  </Svg>
);
export const IconIntegracao = (p: IconProps) => (
  <Svg strokeWidth={TRACO_DO_MODULO} {...p}>
    <path d="M4 8h14l-3.5-3.5" />
    <path d="M20 16H6l3.5 3.5" />
  </Svg>
);
/** Botão "⋯" do `MenuAcoes` (revisão do BKO §P3): três pontos cheios, no mesmo traço dos ícones de módulo. */
export const IconMais = ({ size = 18, ...p }: IconProps) => (
  <Svg size={size} strokeWidth={TRACO_DO_MODULO} fill="currentColor" {...p}>
    <circle cx="5" cy="12" r="1" />
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
  </Svg>
);

/**
 * Casa com porta (T-0191, docs/design/rotas-criar/spec.md §6): o endereço base do vendedor. Um desenho só para o cartão da base,
 * a legenda e o marcador do mapa; `CASA_PATHS` e `svgDaCasa` levam o mesmo traço para o `divIcon` do Leaflet (HTML em string).
 */
export const CASA_PATHS = ['M3 10.5 12 3l9 7.5', 'M5 9v11h14V9', 'M10 20v-6h4v6'] as const;
export const IconCasa = (p: IconProps) => (
  <Svg {...p}>
    {CASA_PATHS.map((d) => (
      <path key={d} d={d} />
    ))}
  </Svg>
);
/** SVG da casa em string, cor `currentColor` (dentro de `.fv-start` fica branca), para `L.divIcon({ html: svgDaCasa(), className: 'fv-start' })`. */
export function svgDaCasa(tamanho = 18): string {
  const n = Number.isFinite(tamanho) && tamanho > 0 ? Math.round(tamanho) : 18;
  const caminhos = CASA_PATHS.map((d) => `<path d="${d}"/>`).join('');
  return `<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${caminhos}</svg>`;
}
/** Lápis (T-0191): trocar o endereço base. */
export const IconLapis = (p: IconProps) => (
  <Svg {...p}>
    <path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
    <path d="m15 5 4 4" />
  </Svg>
);
/** Sino (T-0217): o mesmo `bell` do kit mobile (`Icon name="bell"`), para o `BotaoSino` do BKO. */
export const IconSino = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
  </Svg>
);
/** Alias pt-BR oficial de `IconSino` (SVG de traço sem emoji; UX-3C-03). */
export const IconeSino = IconSino;
/** Foguete (T-0217): notificação de lançamento de app. */
export const IconFoguete = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4.5 16.5c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.7-.8.7-2.1-.1-2.9a2.2 2.2 0 0 0-2.9-.1z" />
    <path d="M12 15l-3-3a22 22 0 0 1 2-3.9A12.9 12.9 0 0 1 22 2c0 2.7-.8 7.5-6 11a22.4 22.4 0 0 1-4 2z" />
    <path d="M9 12H4s.6-3 2-4c1.6-1.1 5 0 5 0" />
    <path d="M12 15v5s3-.6 4-2c1.1-1.6 0-5 0-5" />
  </Svg>
);
/** Chave de boca (T-0217): notificação de aviso do sistema (ex.: manutenção). */
export const IconChave = (p: IconProps) => (
  <Svg {...p}>
    <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z" />
  </Svg>
);
