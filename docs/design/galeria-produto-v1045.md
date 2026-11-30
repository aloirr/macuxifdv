# Galeria de fotos do produto: app e BKO (simulação T-0205, v1.0.45)

> designer-ux · 30/11/2026 (Manaus) · T-0205, decisão 122 A (R-20261128-000314-alexandre); RF-CAT-03, RF-CAT-07 e RF-CAT-08.
> É só uma simulação, com dados fictícios. O código (modulo-catalogo) vem depois do "aprovo" do Alexandre.
> Base: fotos do cliente (`fotos-cliente-v1039.md`, T-0200), o `VisorDeFoto` do shell e a gaveta "Editar produto" do BKO.
> Imagens em `simulacoes/2026-11-30-galeria-produto/` (fonte: o `.html` de mesmo nome). Para gerar de novo:
> `node docs/design/simulacoes/2026-11-30-galeria-produto/gerar.mjs`.

## Telas
| PNG | O que mostra |
|---|---|
| `01-app-ficha-galeria.png` (390) | Ficha do produto: a galeria no topo do corpo, antes do Preço. Indicador "1 de 5" |
| `02-app-ampliar.png` (390) | Visor de foto do shell: no topo, só ✕ e "2 de 5" (sem `titulo` e `subtitulo`). Deslizar troca a foto |
| `05-app-foto-nao-baixada.png` (390) | Sem sinal, foto que não está no aparelho: o mesmo estado sem foto da grade do Catálogo |
| `03-bko-fotos-produto.png` (1366) e `-390` | Gaveta "Editar produto": seção "Fotos" antes de "Conteúdo da ficha" |
| `04-bko-ampliar.png` (1366) e `-390` | Ampliar sobre o fundo `ink` a 94%: no topo, só "2 de 5" e Fechar; setas e, embaixo e juntos, Remover e Tornar principal |
| `06-bko-ordenar.png` (1366) e `-390` | Arrastar uma foto: a vaga tracejada mostra onde ela vai entrar; a foto arrastada é anunciada como "Foto 4 de 5, arrastando" |

## App (Campo e Gestão), ficha do produto
- O cabeçalho da ficha segue o atual ("980 · Travex · **PAF.1434**"); a T-0205 não muda o cabeçalho.
- A galeria fica no topo do corpo da ficha (largura toda, 4:3, raio 16, borda `line`, fundo `surface`). A foto aparece inteira, sem recorte. Na ordem 1 fica a principal.
- Deslizar para o lado troca a foto. O indicador fica no canto de baixo à direita, como uma pílula `ink` a 78% com o texto em branco 14/600: "n de N". Ele só aparece quando há 2 fotos ou mais.
- Tocar na foto abre o visor (`app/foto.tsx`), com o topo só com ✕ e "n de N" à direita (sem passar `titulo` e `subtitulo`: a ficha já mostra nome e código) e o deslizar entre as fotos. Não há setas no visor, e o zoom por pinça continua como hoje. Fechar volta para a ficha na mesma foto.
- Produto sem foto: não aparece galeria, e a ficha começa pelo Preço.
- Foto que não está no aparelho (sem sinal, ou 4G antes de baixar; RF-CAT-08: o pacote completo só no Wi-Fi e, no 4G, a foto é baixada sob demanda, ao chegar à tela): a caixa fica em `neutralBg` com o ícone `galeria` (40, `ink3`), sem texto. O indicador continua aparecendo. No visor vale o texto que já existe, "Sem internet".
- Enquanto carrega: a mesma caixa neutra, sem spinner.

## BKO: gaveta "Editar produto"
- A seção "Fotos" (h3 15/600) é a primeira da gaveta. Ela traz uma grade de 3 colunas de quadrados (raio 12, borda `line`, foto inteira) e, no fim, o quadrado tracejado "+ Adicionar". Ele abre o seletor de arquivos, com várias fotos de uma vez.
- O selo "Principal" (`accent-soft` / `accent-ink`) fica na 1ª foto. A principal é sempre a 1ª.
- Clicar na foto abre o ampliar. Para mudar a ordem, arraste a foto; no teclado, Alt+setas, como no "Oferece junto", e a posição nova é anunciada ao leitor de tela. A foto arrastada leva `aria-label` "Foto n de N, arrastando".
- Ampliar: diálogo de tela cheia, com o fundo `ink` a 94%. No topo ficam só "n de N" e Fechar 44×44 (o nome e o código já estão na gaveta). As setas de 48 só aparecem com 2 fotos ou mais e somem nas pontas. Teclado: ← →, e Esc fecha. **Embaixo e juntos** ficam **Remover** (perigo) e **Tornar principal** (secundário). Na foto 1, Tornar principal não aparece.
- Tudo o que muda na seção (adicionar, remover, ordem) só vale com o **Salvar** do rodapé da gaveta, ao lado de Cancelar, como as outras seções. Remover não pede confirmação, porque o Cancelar desfaz.
- O perfil sem `produto.enriquecer` vê a grade e o ampliar, sem Adicionar, sem Remover, sem Tornar principal e sem arrastar.
- No celular (390), a gaveta ocupa a tela toda, com a mesma grade de 3 colunas. No ampliar, as setas ficam abaixo da foto, e os dois botões dividem a largura.
- Erro do arquivo (formato ou tamanho): o `Notice` de perigo no topo da seção traz o nome do arquivo e o motivo, com os textos do lote por ZIP (T-0174).

## Textos exatos
"Fotos" · "Principal" · "Adicionar" · "n de N" · "Remover" · "Tornar principal" · "Fechar" · "Foto anterior" · "Próxima foto" (os dois últimos são só rótulos de acessibilidade).
Nenhum texto sobre o limite de 99 fotos, nem explicação de como ordenar ou de como baixar.
