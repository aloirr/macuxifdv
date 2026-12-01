# T-0225-eq1: casca única do BKO para a equipe Macuxi e para o admin do cliente (T-0224 itens 6, 11 e 14 e T-0225 BM2)

Padrão do ERP (TST-0016, "EQ1 macuxifdv", ERP v0.3.40/v0.3.42). Regra: `docs/design/componentes.md` §5.9. Gerar de novo:
`NODE_PATH=$(npm root -g) node docs/design/simulacoes/T-0225-eq1/gerar.mjs` (1366×768 e 390×844, escala 2, página inteira;
falha com alvo de toque abaixo de 44 px ou rolagem lateral a 390 px). Estilos: `../T-0224/t0224.css` e `eq1.css`. Dados fictícios.

## Prints

| | Tela | 1366 | 390 |
|---|---|---|---|
| a | Equipe Macuxi, Plataforma › Empresas | `a-macuxi-empresas-1366.png` | `a-macuxi-empresas-390.png` |
| b | Equipe Macuxi, menu do usuário aberto | `b-macuxi-menu-usuario-1366.png` | `b-macuxi-menu-usuario-390.png` |
| c | Admin do cliente, Empresa › Integração (item 11) | `c-cliente-integracao-1366.png` | `c-cliente-integracao-390.png` |
| d | Admin do cliente, Cadastros › Clientes (item 14) | `d-cliente-clientes-1366.png` | `d-cliente-clientes-390.png` |
| e | Gaveta aberta | — | `e-macuxi-gaveta-390.png`, `e-cliente-gaveta-390.png` |

## O que mudou
- **Item 6, propostas A/B e S4 do portal: substituídos.** O `/config` deixa de ter casca, menu e seletor de empresa próprios.
  Todos usam a casca do BKO (cabeçalho Azul noite, sino, menu lateral grafite, menu do usuário); só o menu muda, por perfil ×
  empresa. Equipe Macuxi: só o grupo Plataforma (Comunicados, Diagnósticos, Empresas, Frases da carga), sem Início e sem
  seletor de empresa. Admin do cliente: o menu do BKO (Início no topo e os grupos em ordem alfabética, Integração em Empresa).
- **Menu do usuário:** o mesmo para todos (Dados cadastrais e Trocar a senha em gaveta, Sair), sem página de perfil. No botão,
  nome e perfil (no cliente, também a empresa); a 390 px o botão mostra só o avatar, e nome e perfil vão para o topo do menu.
- **Trilha** com o nível intermediário em todas as larguras ("Plataforma › Empresas", "Empresa › Integração",
  "Cadastros › Clientes"); a 390 px corta com reticências quando não cabe.
- **BM2:** a 390 px, só o ☰ (`aria-label="Abrir menu"`, 44 px) abre a gaveta com o mesmo menu do lateral; no cliente, a
  empresa em texto abaixo do logo; na equipe Macuxi, sem linha de empresa. Cabeçalho a 390 px na opção C da decisão 4 da T-0225.
- Item 11 (3 blocos "Chave da API e status", "Nova credencial", "Conector e guia") e item 14 ("Ações ▾" em toda tabela com
  ação) sem mudança de conteúdo; Integração e Empresas passam a ter um caminho só cada uma (sem a versão do portal).

## Decisões em aberto (com recomendação)
1. **Largura da gaveta** (T-0225, 1): `min(320 px, largura − 56 px)`.
2. **Logo e data no cabeçalho a 390 px** (T-0225, 4): **C**, símbolo no cabeçalho e logo inteiro na gaveta (com a A, a trilha
   com o nível intermediário não cabe).
3. **Topo da gaveta** (T-0225, 7): manter a faixa Azul noite.
4. **Como a equipe Macuxi chega a Dados cadastrais, Licenças e Integração de uma empresa**, sem o grupo Empresa e sem seletor.
   Recomendo pelo "Abrir" e pelo "Ações ▾" da linha em Plataforma › Empresas, numa ficha com as 3 abas e a trilha
   "Plataforma › Empresas"; lá a equipe vê as colunas só dela na Integração (Último sinal, Lotes e Linhas na fila).
5. **Início da equipe Macuxi.** Recomendo sem item Início: o logo leva a Plataforma › Empresas.
6. **Sino da equipe Macuxi** (o portal não tinha, D6.3). Recomendo o sino em todos, pela casca única, com as notificações da
   Plataforma (comunicados e diagnósticos); sem notificação, "Nenhuma notificação." (§5.8).
