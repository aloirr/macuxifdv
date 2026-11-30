# Macuxi Campo e Macuxi Gestão na Play Store — passo a passo (T-0221, PS1)

> Dono: gerente-projetos. Decisão do dono do produto: "PS1 sim / PS2 sim / PS3 sim" (30/11/2026, ~18h00 Manaus).
> Os apps ficam **públicos na loja**, mas só funcionam com o login de uma empresa licenciada.
> Nenhum valor de senha, chave ou keystore aparece neste documento nem passa pelo time.

## 1. O que só o dono do produto faz

| # | O quê | Onde | Tempo |
|---|---|---|---|
| A1 | Pedir o **D-U-N-S** da empresa (grátis) | https://www.dnb.com/duns/get-a-duns.html (ou pelo link que o Play Console mostra no cadastro) | até 30 dias; costuma sair em 1 a 5 dias úteis |
| A2 | Criar a **conta de desenvolvedor como organização** (US$ 25, uma vez) | https://play.google.com/console/signup → "Uma organização" | 1 h + verificação do Google (alguns dias) |
| A3 | Criar os **secrets da chave de upload** no GitHub | Settings → Secrets and variables → Actions | 15 min (seção 4) |
| A4 | Enviar a **chave atual dos APKs** para o Play App Signing (PEPK) | Play Console → app → Testar e lançar → Configuração → Integridade do app | 15 min por app (seção 5) |
| A5 | Autorizar o **tenant de revisão da loja** (dados fictícios) e colar a senha do revisor no Play Console | chat com o gerente; Play Console → Conteúdo do app → Acesso ao app | 5 min |
| A6 | Aprovar a **simulação da ficha** (textos, ícones, banner, capturas) | `docs/design/loja-play/simulacao.md` | — |
| A7 | Dar a **frase de autorização** do PR de governança do `android-build.yml` (número e SHA) | chat | — |
| A8 | Gravar (ou aprovar) o **vídeo da localização em segundo plano** (roteiro pronto em `docs/design/loja-play/ficha.md`) | celular com o Campo | 10 min |

Por que **organização**: conta pessoal nova só publica depois de um teste fechado com 12 testadores por 14 dias; a de organização não tem essa exigência, e o nome que aparece na loja é o da empresa.

## 2. Cadastro da conta (A2)
1. Entre com uma conta Google da empresa (não pessoal), de preferência um e-mail de grupo que mais de uma pessoa leia.
2. Escolha **Uma organização**; informe razão social, endereço e o **D-U-N-S** (tem que bater com o cadastro da Dun & Bradstreet).
3. Contato do desenvolvedor: e-mail e telefone **públicos** (aparecem na loja) e os privados (só o Google usa).
4. Pague a taxa de US$ 25 com cartão internacional.
5. Envie os documentos que o Google pedir na verificação de identidade da organização.

## 3. Criar os dois apps no Play Console
Para cada app (Macuxi Campo e Macuxi Gestão):
1. **Criar app** → nome (o da ficha aprovada), idioma padrão **Português (Brasil)**, **App**, **Gratuito**; aceite as declarações.
2. O **nome do pacote** é fixado no primeiro envio de AAB: `br.com.macuxi.campo` e `br.com.macuxi.gestao` (os mesmos dos APKs; por isso quem já tem o APK atualiza pela loja sem desinstalar).

## 4. Secrets da chave de upload (A3)
A chave de **upload** é só para enviar o AAB à loja; o Google reassina com a chave do app.
1. No seu computador, com o Java instalado, gere uma chave por app (troque `<variante>` por `campo` e depois por `gestao`):
   `keytool -genkeypair -v -keystore upload-<variante>.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000`
   (RSA 4096, como na ADR 0088; anote a senha num cofre de senhas; não mande por chat nem e-mail).
2. Converta para base64: `base64 -w0 upload-<variante>.jks > upload-<variante>.b64` (no Windows: `certutil -encode upload-<variante>.jks upload-<variante>.b64` e apague as linhas BEGIN/END).
3. Em GitHub → `aloirr/macuxifdv` → Settings → Secrets and variables → Actions → **New repository secret**, crie (para `CAMPO` e para `GESTAO`):
   - `ANDROID_UPLOAD_KEYSTORE_BASE64_CAMPO` — conteúdo do `.b64`
   - `ANDROID_UPLOAD_KEYSTORE_PASSWORD_CAMPO` — senha da keystore
   - `ANDROID_UPLOAD_KEY_ALIAS_CAMPO` — `upload`
   - `ANDROID_UPLOAD_KEY_PASSWORD_CAMPO` — senha da chave
   (e os quatro `_GESTAO`).
4. Guarde os `.jks` num cofre/backup offline e apague os `.b64`.

## 5. Play App Signing com a chave atual (A4)
Para que o app da loja seja **atualização** do APK que os vendedores já têm, a chave de assinatura do app na loja tem que ser a mesma dos APKs (a keystore cujos secrets são `ANDROID_KEYSTORE_*`).
1. Play Console → app → **Integridade do app** → Assinatura de apps → **Usar outra chave de assinatura** → "Exportar e fazer upload de uma chave de um keystore Java".
2. Baixe a ferramenta **PEPK** e a chave pública de criptografia que a página mostra, e rode o comando exibido apontando para a keystore atual dos APKs (o arquivo original que você guarda).
3. Envie o `.zip` gerado e, no mesmo lugar, o **certificado da chave de upload** (`keytool -export -rfc -keystore upload-<variante>.jks -alias upload -file upload-<variante>.pem`).
Se a keystore original não estiver mais com você: aceite a chave gerada pelo Google; nesse caso quem tem o APK precisa desinstalar e instalar pela loja uma vez (os dados voltam no primeiro Sincronizar; pedidos não enviados se perdem — por isso o portão manda sincronizar antes).

## 6. Gerar o AAB
Actions → **android build** → Run workflow → variante `ambas`, versão (a do main), **formato `aab`** (ou `ambos`). O artefato traz `Campo-…-v<versão>.aab` e `Gestao-…-v<versão>.aab`. O APK do link permanente continua saindo no formato `apk`.

## 7. Onde colar cada coisa no Play Console
| Seção do Play Console | O que colar | De onde vem |
|---|---|---|
| Presença na loja → Ficha principal | nome, descrição curta, descrição completa, ícone 512×512, recurso gráfico 1024×500, capturas do celular | `docs/design/loja-play/` (depois da sua aprovação) |
| Presença na loja → Configurações da loja | categoria **Empresa**; e-mail, site e telefone de contato | `ficha.md` |
| Conteúdo do app → Política de privacidade | `https://fdv.macuxifdv.com.br/privacidade` | T-0220 (PS2) |
| Conteúdo do app → **Acesso ao app** | "Todas ou algumas funcionalidades são restritas" → instruções + usuário e senha do revisor (vendedor no Campo, supervisor no Gestão) | tenant de revisão (A5); a senha você cola |
| Conteúdo do app → Anúncios | **Não** contém anúncios | — |
| Conteúdo do app → Classificação de conteúdo | questionário IARC: categoria "Utilitário, produtividade, comunicação ou outro"; respostas "não" para violência, sexo, linguagem, drogas, apostas, compras, conteúdo gerado por usuários públicos → **Livre** | — |
| Conteúdo do app → Público-alvo | **18 anos ou mais**; não atrai crianças | — |
| Conteúdo do app → **Segurança dos dados** | respostas da seção 8 | abaixo |
| Conteúdo do app → Recursos financeiros / Saúde / App governamental / Notícias | nenhum | — |
| Conteúdo do app → **Permissões de localização** | declaração da localização em segundo plano + link do vídeo (YouTube não listado) | roteiro em `ficha.md` (A8) |
| Conteúdo do app → Serviços em primeiro plano | tipo **location** (trajeto no horário de trabalho) + o mesmo vídeo | idem |
| Conteúdo do app → **Exclusão de conta** | `https://fdv.macuxifdv.com.br/excluir-conta` (no app: menu do usuário → "Excluir minha conta") | T-0221, critério 4 |
| Testar e lançar → Teste interno | AAB + você como testador (instalar pela loja antes de abrir ao público) | seção 6 |
| Testar e lançar → Produção | mesmo AAB, países: Brasil; enviar para revisão | — |

## 8. Segurança dos dados (rascunho para conferir)
- **Coleta e compartilhamento:** coleta sim; compartilhamento com terceiros **não** (os dados vão para o servidor do Macuxi e para o ERP da própria empresa cliente, que é quem contrata).
- **Criptografia em trânsito:** sim (HTTPS).
- **Exclusão:** o usuário pode pedir a exclusão (no app e pela URL pública); o que tem prazo legal de guarda fica pelo prazo.
- **Tipos de dados** (todos "necessários", finalidade "funcionalidade do app"; nenhum para anúncios):
  - Localização: **aproximada** e **precisa** (check-in na visita e trajeto no horário de trabalho).
  - Informações pessoais: **nome**, **endereço de e-mail**, **telefone** (do usuário e dos contatos dos clientes da empresa).
  - Fotos: sim (PDV, gôndola, fachada).
  - Atividade no app: interações (pedidos, visitas, pesquisas, treinamento).
  - Identificadores do dispositivo: sim (token de notificação e ID do aparelho do sincronismo).
  - Informações e desempenho do app: registros de falha e diagnóstico, se o app enviar.
- Conferir com o engenheiro-software antes de colar (critério da revisão).

## 9. Riscos de reprovação e como evitamos
1. **Localização em segundo plano:** aviso em destaque antes do pedido do Android, vídeo e declaração. É o motivo mais comum de rejeição.
2. **Atualização fora da loja:** o build da loja (`canal=loja`) abre a página da Play Store, nunca o link do APK.
3. **Revisor sem login:** sem o tenant de revisão o app é rejeitado por "funcionalidade inacessível".
4. **Nível de API alvo:** o build confere `targetSdkVersion` ≥ 36.

## 10. Depois da aprovação
- A página **Apps** (portal/BKO) e o link permanente da T-0219 passam a apontar para a loja (`https://play.google.com/store/apps/details?id=br.com.macuxi.campo` e `...gestao`); o APK fica só como contingência. Combinado com a sessão da T-0219.
