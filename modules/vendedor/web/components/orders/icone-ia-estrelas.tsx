/**
 * Ícone vetorial oficial de IA (estrelas brilhando / Sparkles — 3 estrelas de 4 pontas)
 * para todos os botões de IA do BKO Web (sem emoji; pedido literal do Alexandre).
 */
export function IconeIaEstrelas({
  size = 16,
  className = 'shrink-0',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      data-icone="ia-estrelas"
      className={className}
    >
      <path
        d="M9.75 2.5L11.45 7.55L16.5 9.25L11.45 10.95L9.75 16L8.05 10.95L3 9.25L8.05 7.55L9.75 2.5Z"
        fill="currentColor"
      />
      <path
        d="M18.25 3.25L19.15 5.85L21.75 6.75L19.15 7.65L18.25 10.25L17.35 7.65L14.75 6.75L17.35 5.85L18.25 3.25Z"
        fill="currentColor"
      />
      <path
        d="M17.25 14L17.95 16.05L20 16.75L17.95 17.45L17.25 19.5L16.55 17.45L14.5 16.75L16.55 16.05L17.25 14Z"
        fill="currentColor"
      />
    </svg>
  );
}
