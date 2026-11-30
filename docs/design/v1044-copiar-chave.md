# v1.0.44 — Copiar a chave de API no portal `config.` (T-0212)

Regra: RN-INT-23 (doc 03). Desenho técnico: ADR 0080 (§9). Componente: `packages/ui/src/web/campo-segredo-copiavel.tsx`.
PNGs: `docs/design/v1044-copiar-chave/png/` (1366 e 390 px, escala 2), gerados com os componentes reais do kit por
`docs/design/v1044-copiar-chave/gerar-png.tsx` (`node_modules/.bin/tsx --tsconfig packages/ui/tsconfig.web.json <script>`).

**Conferir com o ERP:** o ERP tem um "campo de segredo copiável" equivalente, em outro repositório, que não foi lido daqui.
Antes do código da tela, o engenheiro-apps confere o nome e o comportamento (máscara, confirmação da senha, aviso de copiado)
e avisa o designer-ux se houver diferença.

## 1. Onde fica
Aba "Integração". Nas tabelas "Conectores" e "Credenciais", o identificador abre o painel da credencial (`Drawer` do kit,
`aoAbrir` da `TabelaDados`). Título: o identificador. Linha de baixo: "Credencial de API" ou "Conector".

Corpo, nesta ordem: Situação (selo) · Bases · Pedidos · **Chave** (`VistaCampoSegredo`, `botaoNoCampo={false}`).

Barra fixa no pé (regra 12, P2 de 30/11): botões embaixo e juntos.
- À esquerda, a principal: **Copiar chave** (`BotaoCopiarSegredo`, `variante="primary"`, no `rodapeInicio` do `Drawer`).
- À direita, os destrutivos: **Gerar nova chave** (neutro) e **Desativar** (perigo), no `rodape`.
- Abaixo de 640 px a barra quebra: "Copiar chave" fica na primeira linha, à esquerda, e os destrutivos na segunda, à direita.

Uma ação, um lugar: com o painel, "Gerar nova chave" e "Desativar" saem do "⋯" da tabela, que fica com "Bases" (e
"Reativar" na linha desativada). Decisão do engenheiro-apps com o corretor-redundancias.

## 2. Estados
| # | Estado | O que aparece | PNG |
|---|---|---|---|
| 1 | Copiável (API) | `mxc_7f3a••••••••` na caixa de leitura; "Copiar chave" na barra | `01-api-copiavel-*` |
| 2 | Copiável (Conector) | igual, no painel do Conector | `02-conector-copiavel-*` |
| 3 | Não copiável (chave antiga, revogada ou sem o segredo no servidor) | prefixo e máscara; embaixo, "Esta chave não pode ser copiada. Gere uma vez para poder copiar depois."; sem "Copiar chave" | `03-nao-copiavel-*` |
| 4 | Confirmar a senha | diálogo "Confirme sua senha", campo "Senha" (com o olho), rodapé [Copiar (principal) · Cancelar], principal à esquerda; "Copiar" desligado com a senha vazia; Enter envia | `04-confirmar-senha-*` |
| 5 | Senha errada (422) | erro no campo: "Senha incorreta."; a senha é limpa; o diálogo fica aberto | `05-senha-incorreta-*` |
| 6 | Bloqueado (429) | aviso no diálogo: "Muitas tentativas. Tente de novo em alguns minutos."; a senha é limpa; campo e "Copiar" travados; só "Cancelar" | `06-bloqueado-*` |
| 7 | Copiada | o diálogo fecha; toast de sucesso "Chave copiada." (sem prefixo), que some sozinho em 6 s (`ToastProvider`), acima da barra fixa do Drawer (MC-2005) | `07-copiada-*` |
| 8 | Gerar nova chave | o diálogo que já existe (`DialogoConector`), com o destrutivo à direita; a chave nova já sai copiável | `08-gerar-nova-chave-*` |

Outros estados, sem PNG:
- **Carregando**: "Carregando…" na caixa e "Copiar chave" desligado.
- **Sem chave**: "Sem chave" e nenhum botão de cópia.
- **Não é administrador** (sem `conector.gerenciar`): só o prefixo e a máscara, sem botão e sem a frase de gerar. Também sem a barra.
- **Sem cifra descoberta na cópia** (409, corrida com outra aba): o diálogo fecha com o toast "Esta chave não pode ser copiada. Gere uma vez para poder copiar depois." (o mesmo texto do estado 3)
- **Indisponível** (503 ou rede): aviso no diálogo "Não deu para copiar a chave agora. Tente de novo em instantes ou avise o suporte do Macuxi."
- **Área de transferência recusada**: toast "Não deu para copiar. Tente de novo."

As recusas (422, 429, 503, 409) usam o texto literal da API (`modules/integracao/domain`, RD-3829); o teste do kit confere a letra.

## 3. Regras de tela
- A chave nunca aparece: nem "Mostrar", nem texto selecionável, nem `title`. A máscara tem 8 pontos fixos (não revela o tamanho).
- O leitor de tela lê "mxc_7f3a, oculta".
- A chave sai do `aoCopiar` direto para a área de transferência, numa variável local; nunca vai para estado, cache ou log.
- Textos sem o prefixo e sem explicação do que o sistema faz (auditoria, criptografia): o corretor confere no print.
- Alvos de 44 px: caixa da chave, "Copiar chave", campo "Senha" e o olho. "Copiar chave" segue a barra do kit (MC-2100):
  44 px abaixo de 640 px e 42 px acima; o texto do secundário em 500 (MC-2099).
- Toast com barra fixa à vista (`data-barra-fixa`: rodapé do Drawer e `BarraDeAcoes`): sobe acima dela, 96 px do pé a partir
  de 640 px e 144 px abaixo (a barra do Drawer pode quebrar em duas linhas), e não cobre os botões (MC-2005).

## 4. API do componente (`@macuxi/ui/web`)
- `CampoSegredoCopiavel({ rotulo?, prefixo, copiavel, podeCopiar, aoCopiar, carregando?, acoes?, testId, className?, gravar? })`.
  É o campo completo, com "Copiar chave" ao lado do valor, para telas sem barra no pé.
- `aoCopiar(senha) => Promise<ResultadoDaCopia>`, com `ResultadoDaCopia = { chave } | { recusa: 'senha_incorreta' | 'bloqueado' | 'nao_copiavel' | 'indisponivel' }`.
  Exceção lançada conta como `indisponivel`. A ADR pedia `Promise<string>`; a recusa tipada separa o erro do campo do aviso do diálogo.
- Barra do pé: `useCopiarSegredo({ aoCopiar, testId, gravar? })`, que devolve `{ abrir, dialogo }`, com `VistaCampoSegredo` e `BotaoCopiarSegredo`.
- Partes sem hooks: `estadoDoSegredo`, `textoDaMascara`, `destinoDaRecusa`, `DialogoConfirmarSenha`, `TEXTOS_SEGREDO`, `MASCARA_SEGREDO`.
- `Drawer` ganhou `rodapeInicio` (aditivo): a ação principal à esquerda da barra.
- testIDs:
  - campo: `<testId>`, `<testId>.valor`, `<testId>.copiar`, `<testId>.nao-copiavel`;
  - diálogo: `<testId>.dialogo.senha`, `.dialogo.senha.olho`, `.dialogo.confirmar`, `.dialogo.cancelar`;
  - sugestão: `integracao.api-chave` (API) e `integracao.chave` (Conector).
