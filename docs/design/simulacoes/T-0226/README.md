# T-0226 — Login único e casca do ERP (simulação)

Gerar: `NODE_PATH=$(npm root -g) node docs/design/simulacoes/T-0226/gerar.mjs` (HTML e PNG 1366×768 e 390×844, escala 2, página inteira; a janela Entidades sai na altura da tela). O script falha se, a 390 px, a página passar da borda ou se um alvo de toque tiver menos de 44 px. Usa `../T-0224/t0224.css` e as peças de `../T-0225-eq1/` (branch `nuvem/T-0225-designer-ux-bm1-menu` @ 922c9beb3).

## Prints
1. `login` — uma tela em `/login`: E-mail, Senha (Mostrar), Entrar, Esqueci a senha. Nenhum texto sobre endereço ou tipo de conta.
2. `plataforma-inicio` — super-admin (Master) no Início: menu Início + Plataforma (Auditoria, Empresas, Frases da carga, Integração, Notificações, Perfis, Usuários; decidido em MN1–MN3); "Precisa de atenção" com a ação de cada linha.
3. `dados-cadastrais` — trilha Empresas › Distribuidora Exemplo › Dados cadastrais: campos curtos lado a lado (3 colunas), "Sem logo", cada administrador em 2 linhas; Redefinir senha, Enviar logo e Editar (principal) no rodapé.
4. `empresas` — "Abrir" escrito e "Ações ▾" por linha; Situação "Ativa" em texto, selo só na exceção; + Novo no rodapé.
5. `integracao` — seletor "Empresa" no topo; um bloco por integração (Visualizar log, Entidades, Ações ▾); selo "Envio parado"; `planilha` com selo "Inativa"; Atualizar e + Nova integração no rodapé.
6. `integracao-entidades` — janela Entidades ("erp · Conector"), "Ações ▾" de Preços aberto (Visualizar log, Reprocessar, Zerar por último em vermelho); Atualizar (principal) e Fechar; a 390, tela cheia com cabeçalho Azul noite.
7. `cliente-bko` — admin do cliente (Ana Souza, Administradora) depois do mesmo login: Cadastros › Clientes na mesma casca, chip com a empresa, menu do tenant.

Casca em todas: logo (vai ao Início), chip do contexto, data, perfil à direita com nome e perfil; um item ativo no menu. O chip é "Plataforma" em toda página do super-admin e o nome da empresa para o usuário do cliente. Trilha só abaixo de um item do menu (Dados cadastrais); página que é item do menu não tem trilha.

## Decisões em aberto
1. **Redefinir senha no rodapé com mais de um administrador**: o botão abre uma janela para escolher o administrador. Recomendo isso; com um só administrador, a janela já vem com ele marcado.
2. **Chip do contexto clicável**: recomendo só leitura. O super-admin escolhe a empresa em Plataforma › Empresas › empresa (Dados cadastrais) ou no seletor "Empresa" da página (Integração e as próximas páginas de empresa no menu Plataforma); nunca vê dado de empresa sem escolher.
3. **Início da Plataforma sem contadores**: só a lista "Precisa de atenção", porque os números repetiriam a lista. Recomendo assim; se a lista estiver vazia, mostrar "Nada pendente".
4. **Empresa na Integração**: recomendo abrir já com a última empresa usada, sem uma tela intermediária de escolha. A conferir com o `testes`: se a última empresa usada conta como escolha (critério 3).
