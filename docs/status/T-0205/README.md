# T-0205 — prints reais do BKO (galeria de fotos do produto)

Tirados em 30/11/2026 (~22h de Manaus) com o BKO em `next dev` e a API simulada pelo Playwright, no head
`767c37ed` de `nuvem/T-0205-modulo-catalogo-telas`. As correções seguintes (`0c1e27b3`, `e113cb13`) não mudam estas telas.
O selo vermelho "1 Issue" no canto é do modo de desenvolvimento do Next (aviso da busca do Catálogo, no main desde a T-0213; D2).

| Tela | 1366 | 390 |
|---|---|---|
| Seção Fotos em "Editar produto" | `03-bko-fotos-produto-1366.png` | `03-bko-fotos-produto-390.png` |
| Ampliar (Remover e Tornar principal) | `04-bko-ampliar-1366.png` | `04-bko-ampliar-390.png` |
| Ordem pelo teclado (Alt+setas) | `06-bko-ordenar-teclado-1366.png` | `06-bko-ordenar-teclado-390.png` |

Simulação aprovada (30/11, 21h46): `docs/design/simulacoes/2026-11-30-galeria-produto/` (branch `nuvem/T-0205-designer-ux-simulacao`).
O app não tem renderização fora do aparelho; a conferência dele é o roteiro de 5 passos em `docs/testes/T-0205-telas.md`.
