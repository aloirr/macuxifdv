# ADR 0080 — Copiar a chave de API no portal, com a chave guardada criptografada

- **Status**: proposta em 2026-11-30.
- **Data**: 2026-11-30 (Manaus)
- **Tarefa**: T-0212 (v1.0.44).
- **Autor**: engenheiro-software
- **Origem**: decisão do dono do produto "K1 sim" (30/11/2026), repassada pelo gerente sênior.
- **Relacionadas**: ADR 0013 (Hub e chave do Conector, RN-INT-10), ADR 0029 (super-admin no portal), ADR 0052 (reautenticação do super-admin na exclusão), ADR 0075 (troca de senha no portal), T-0173 (senha do autorizador, RN-INT-16).

## Contexto
No portal `config.`, a credencial "via API" (Conector `tipo = 'nuvem'`) e a do Conector (`tipo = 'conector'`) mostram a chave uma vez só. As duas ficam na mesma tabela, `integracao.credencial` (0010), e são geradas pela mesma rota, `POST /v1/integracao/conectores/:id/chave` (`modules/integracao/api/bko-conectores.ts`). A tabela guarda só `hash_chave = HMAC-SHA256(pepper, chave)` (`MACUXI_HUB_CHAVE_PEPPER`). Com só o hash, não há como devolver a chave.

O dono do produto quer o botão "Copiar chave", só para o administrador e com a senha pedida de novo.

## Decisão
1. **Algoritmo.** AES-256-GCM (`node:crypto`, sem dependência nova):
   - nonce de 12 bytes aleatório por registro, nunca reaproveitado;
   - AAD = `integracao.credencial|<tenant_id>|<credencial_id>`. Uma cifra copiada para outra linha ou outro tenant não abre;
   - a tag de 16 bytes vai no fim do texto cifrado.

   O hash continua e segue sendo o único caminho da autenticação (`integracao.autenticar_chave`). A cifra só serve para a cópia.
2. **Segredo.** Fica só na variável `MACUXI_HUB_CHAVE_CIFRA` do servidor (API), nunca no banco, no código ou no log:
   - formato `versao:base64` separado por vírgula (ex.: `2:…,1:…`), cada chave com 32 bytes;
   - a maior versão cifra, as outras só decifram;
   - rotação: entra a versão nova, a antiga fica até não haver linha com ela (`versao_cifra`), e só então sai.

   Sem a variável ou com chave inválida (decisão do gerente, T-0212), **gerar chave continua funcionando**: a chave sai uma vez, como antes, e fica sem cifra (não copiável, `chave_copiavel: false`). Só a cópia responde 503 `servico_indisponivel`. A variável é pré-requisito do deploy da v1.0.44 para a cópia funcionar; o `scripts/deploy/producao/preparar-vm.sh` a gera (`1:` + 32 bytes em base64) e nunca a regenera.
3. **Colunas** em `integracao.credencial`, migração **0114** do banco-dados (0110 a 0113 já estão em branches). Não muda a lista de funções `sa_*` nem o kit do Conector:
   - `chave_cifrada bytea`, `chave_nonce bytea` e `versao_cifra smallint`, as três nulas ou as três preenchidas (CHECK), com `octet_length(chave_nonce) = 12` e `versao_cifra >= 1`;
   - gatilho: ao preencher `revogada_em`, as três colunas voltam a nulo. Chave revogada não é recuperável;
   - a linha antiga fica com as três nulas e não ganha cópia.
4. **Geração.** `POST .../conectores/:id/chave` e o cadastro gravam o hash e a cifra na mesma linha. A resposta da geração continua com a chave uma vez e passa a sair com `semCache: true` (`no-store`).
5. **Rota de cópia.** `POST /v1/integracao/conectores/:id/chave/copia` (modulo-integracao):
   - corpo `CopiarChaveEntrada = { senha }` (`.strict()`); resposta 200 `ChaveCopiada = { chave, prefixo }`;
   - `semCache: true`, inclusive nos erros;
   - a chave e a senha só no corpo, nunca na URL, na query ou em log (os caminhos `senha` e `chave` ficam redigidos no pino);
   - copia só a credencial `atual` não revogada do Conector; sem cifra = 409 `chave_nao_copiavel` ("Gere uma vez para poder copiar depois");
   - recusas: 403 sem `conector.gerenciar`, 404 Conector de outro tenant (RLS), 422 `senha_incorreta`, 429 `muitas_tentativas`, 503 sem o segredo ou sem a conferência de senha.
6. **Quem copia.** Quem tem `conector.gerenciar` (só o perfil `admin`, P-3), pelo portal:
   - **admin do cliente**: a senha é conferida por `core.credencial_conferir@1` com a ação `integracao.conector.gerenciar`, a porta `VerificadorSenha` que já existe (T-0173, `apps/api/src/senha-autorizador.ts`). O limite usa o `LimiteTentativas` com a chave `copiar:<tenant>:<usuario>`, com a mesma janela e o mesmo teto da RN-INT-16;
   - **super-admin** (`ctx.superAdmin`): a senha é conferida pelo mesmo caminho da exclusão de empresa (ADR 0052), `sa_reautenticar(sessao)` com argon2id e `sa_tentativa_*` (a 5ª falha seguida bloqueia 15 min);
   - nova porta `ReautenticarAdmin` em `criarModuloApiIntegracao({ reautenticar })`, que devolve `ok | incorreta | bloqueado | indisponivel`. O `apps/api` liga os dois caminhos (`apps/api/src/reautenticar-admin.ts`; a `createApp` monta a integração com o banco do portal dela, `criarModulosApi`). Sem a porta, sem o banco do portal (super-admin) ou com erro na conferência, a rota responde 503 e nunca copia sem conferir.

   Senha errada não copia e conta tentativa. O BKO não mostra o botão.
7. **Auditoria.** Cada cópia grava `tx.auditar({ acao: 'conector.chave_copiar', entidade: 'conector', entidade_id, depois: { identificador, prefixo, credencial_id } })` em `plataforma.auditoria`, com quem e quando. Nunca grava o valor nem a senha.
8. **Contrato aditivo.** `ConectorResumo` ganha `chave_copiavel: boolean` (a `atual` tem cifra). O cliente antigo ignora o campo, sem nova versão.
9. **Componente `CampoSegredoCopiavel`** (`packages/ui`, designer-ux):
   - props `rotulo`, `prefixo`, `copiavel`, `podeCopiar` e `aoCopiar(senha) => Promise<string>`;
   - mostra o prefixo e a máscara, nunca o valor;
   - "Copiar chave" abre a confirmação da senha, grava na área de transferência e descarta o valor (sem estado e sem "mostrar");
   - sem cifra: "Gere uma vez para poder copiar depois".

   A tela segue a regra 12: botões embaixo e juntos, principal à esquerda ("Copiar chave"), destrutivos à direita ("Gerar nova chave", "Desativar"), barra fixa no rodapé. **Conferir** o nome e o comportamento com o "campo de segredo copiável" do ERP, que não pôde ser lido daqui, antes do código da tela.
10. **RN nova (doc 03, gerente-projetos): RN-INT-23**, a próxima livre. A regra é da família da RN-INT-10 (credencial do Conector):
    > **RN-INT-23 Cópia da chave de API**: a chave gerada a partir da v1.0.44 fica guardada criptografada (segredo só no servidor) e pode ser copiada no portal só pelo administrador, com a senha pedida de novo; senha errada não copia e conta tentativa; cada cópia vai para a auditoria (quem e quando, nunca o valor); chave anterior à v1.0.44 ou revogada não é recuperável ("Gere uma vez para poder copiar depois"); a chave nunca vai a log, URL ou resposta cacheável.

## Divisão e ordem de merge
1. **gerente-projetos**: RN-INT-23 no doc 03.
2. **banco-dados**: migração 0114 (colunas, CHECK e gatilho), com teste de banco: gatilho na revogação, RLS de um tenant contra o outro.
3. **modulo-integracao**: no `chave.ts`, `cifrarChave` e `decifrarChave` (AAD, versão, teste de AAD trocada); a geração cifrando; a rota de cópia; `CopiarChaveEntrada`, `ChaveCopiada` e `chave_copiavel`; a porta `ReautenticarAdmin`; a auditoria. O domain, com teste citando RN-INT-23, decide a recusa: sem cifra, revogada, não `atual`.
4. **engenheiro-software**: `apps/api` lê `MACUXI_HUB_CHAVE_CIFRA`, liga o `reautenticar` (Core e super-admin) e redige `senha`/`chave` no log (já cobertos pelo `CAMINHOS_SEGREDO_LOG` do SDK, com teste). A variável entra no `preparar-vm.sh` de produção; no `db/.env.example` (banco-dados) e nos workflows de produção, por pedido aos donos.
5. **designer-ux**: `CampoSegredoCopiavel` e os textos; **engenheiro-apps**: `aba-integracao.tsx` com o componente e a regra 12.
6. **testes**, **corretor-redundancias** e a revisão final do engenheiro-software. Os testes cobrem: só o admin copia, senha errada recusa e conta, auditoria sem o valor, chave antiga sem cópia, multi-tenant e `no-store`.

Ordem de merge: 1 e 2 → 3 → 4 → 5 → 6. Os passos 3 e 4 podem ir juntos, desde que o 3 entre primeiro.

## Alternativas
- **Cifrar no banco (`pgcrypto`)**: recusada. A chave de criptografia passaria pelo SQL e poderia aparecer em log de consulta.
- **Botão "Mostrar chave"**: recusado. Só copiar, para a chave não ficar na tela nem em print.
- **Recuperar as chaves antigas**: impossível, porque só há o hash. A saída é "Gerar nova chave".
- **KMS da nuvem**: fora por ora, porque é dependência e custo novos. O formato com versão permite migrar depois.

## Consequências
- Com o segredo e o banco juntos, as chaves ativas podem ser decifradas. O segredo fica fora do banco e do backup, e a revogação apaga a cifra.
- Sem `MACUXI_HUB_CHAVE_CIFRA`, a geração de chave continua e a chave nova sai não copiável; a cópia responde 503. Uma chave gerada sem a variável só fica copiável depois de "Gerar nova chave" com ela configurada.
- As chaves anteriores à v1.0.44 só ficam copiáveis depois de "Gerar nova chave".
