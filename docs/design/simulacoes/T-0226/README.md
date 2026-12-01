# T-0226 — Login único e casca do ERP (simulação)

Gerar: `NODE_PATH=$(npm root -g) node docs/design/simulacoes/T-0226/gerar.mjs` (HTML e PNG 1366×768 e 390×844, escala 2, página inteira; a janela Entidades sai na altura da tela). O script falha se, a 390 px, a página passar da borda ou se um alvo de toque tiver menos de 44 px. Usa `../T-0224/t0224.css` e as peças de `../T-0225-eq1/` (branch `nuvem/T-0225-designer-ux-bm1-menu` @ 922c9beb3).

## Prints
1. `login` — uma tela em `/login`: E-mail, Senha (Mostrar), Entrar, Esqueci a senha. Nenhum texto sobre endereço ou tipo de conta.
2. `plataforma-inicio` — super-admin (Master) no Início: menu Início + Plataforma (Auditoria, Empresas, Frases da carga, Integração, Notificações, Perfis, Usuários); "Precisa de atenção" com a ação de cada linha.
3. `dados-cadastrais` — Plataforma › Empresas › Distribuidora Exemplo › Dados cadastrais: cartões sem botão; Redefinir senha, Enviar logo e Editar (principal, abre janela) na barra do rodapé.
4. `empresas` — "Abrir" escrito e "Ações ▾" por linha; + Novo no rodapé (janela).
5. `integracao` — um bloco por integração (Visualizar log, Entidades, Ações ▾); selo "Envio parado"; chave só com o final; Atualizar e + Nova integração no rodapé.
6. `integracao-entidades` — janela Entidades: coluna Lotes, "Ações ▾" (Visualizar log, Reprocessar, Zerar por último em vermelho); Atualizar e Fechar.

Casca em todas: logo (vai ao Início), chip do contexto (Plataforma ou a empresa), data, perfil à direita com nome e perfil; trilha clicável com o último nível em texto; um item ativo no menu.

## Decisões em aberto
1. **Redefinir senha no rodapé com mais de um administrador**: o botão abre uma janela para escolher o administrador. Recomendo isso; com um só administrador, a janela já vem com ele marcado.
2. **Chip do contexto clicável**: o chip com a empresa poderia abrir a troca de empresa. Recomendo que seja só leitura: a troca fica em Plataforma › Empresas (um lugar só) e no seletor "Empresa" da Integração.
3. **Início da Plataforma sem contadores**: só a lista "Precisa de atenção", porque os números repetiriam a lista. Recomendo assim; se a lista estiver vazia, mostrar "Nada pendente".
4. **Empresa na Integração**: seletor "Empresa" no topo da página (o super-admin não vê dado de tenant sem escolher). Recomendo abrir já com a última empresa usada, sem uma tela intermediária de escolha.
5. **Perfis no menu**: aparece como item próprio só para o Master. Recomendo manter como item, e não como aba de Usuários, porque é assim que o menu alfabético do ERP lista.
