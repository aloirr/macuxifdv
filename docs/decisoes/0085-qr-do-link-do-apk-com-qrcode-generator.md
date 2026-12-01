# ADR 0085 — QR code do link do APK com `qrcode-generator`

- **Status**: proposta em 2026-11-30.
- **Data**: 2026-11-30 (Manaus)
- **Tarefa**: T-0218 (página oficial "Apps Macuxi" no BKO). Regra: RN-CORE-67.
- **Autor**: engenheiro-software
- **Desenho**: `docs/desenho/T-0218.md`, §3.3 a §3.5.
- **Base**: ADR 0065 (APKs por link temporário) e ADR 0074 (link de 24 h).

## Contexto
A página "Apps Macuxi" abre, a cada clique em "Gerar link de download", uma janela com o link assinado do APK. Quem administra a empresa costuma mandar o app para o aparelho do vendedor ou do supervisor. Um QR code na tela do computador encurta esse caminho: o aparelho lê e baixa.

Não há biblioteca de QR no repositório (nenhum `qrcode` em `package.json` nem no `pnpm-lock.yaml`). Pela regra "nenhuma dependência pesada sem ADR", uma dependência de runtime no bundle web do kit precisa de decisão registrada.

O link é um segredo de curta duração (ADR 0065): nunca vai para log, auditoria nem serviço de terceiros.

## Decisão
1. **Biblioteca**: `qrcode-generator` (licença MIT, sem dependências, API estável há anos, alguns KB no bundle). Entra em `dependencies` de `packages/ui` (designer-ux), com a versão fixa e o `pnpm-lock.yaml` (engenheiro-software) no mesmo PR conjunto `alexandre/T-0218-qr`.
2. **Gerado no navegador.** A URL assinada nunca sai do aparelho para um serviço de QR externo.
3. **Componente `QrCodigo`** em `packages/ui/src/web/`. Ele lê a matriz da biblioteca (`getModuleCount`/`isDark`) e desenha um `<svg>` React:
   - sem `dangerouslySetInnerHTML` e sem o `createSvgTag`/`createImgTag` da biblioteca;
   - cor só por token do kit; zona de silêncio de 4 módulos;
   - `aria-label` "QR code do link de download".
4. **Só web.** O app (React Native) não usa o componente nem a biblioteca: o QR é para ler com o celular a partir da tela do computador.
5. **Antes do QR**, a URL passa por `urlDePacoteValida(url, producao)` do SDK (`packages/platform-sdk/src/pacotes.ts`): só `https`, e `http://localhost` fora da produção. A mesma checagem vale para o `href` do link.

## Alternativas
- **`qrcode` (soldair/node-qrcode).** Recusada: maior, com dependências e código para Node (`fs`, streams) que não serve ao bundle web; a saída em canvas ou data URL não é React.
- **`qrcode.react`.** Recusada: depende de `react` como peer e amarra a versão do React do kit a outra biblioteca, para o mesmo resultado que o `QrCodigo` entrega em poucas linhas.
- **Serviço externo de QR (API de imagem).** Recusada: mandaria o link assinado a terceiros (RN-CORE-67, ADR 0065).
- **Gerar o QR na API (PNG ou SVG na resposta).** Recusada: aumenta a resposta da rota de download, mexe no contrato `LinkDownloadAppSchema` e não traz ganho; o navegador gera na hora.
- **Escrever o codificador de QR no repositório.** Recusada: Reed-Solomon, máscaras e níveis de versão são código delicado; a biblioteca é pequena, madura e sem dependências.
- **Sem QR, só "Copiar link".** Recusada: o critério 2 da T-0218 pede o QR na janela.

## Consequências
- Uma dependência de runtime a mais no bundle web do kit. Atualização segue a política de dependências do repositório; mudança de versão maior passa por revisão do engenheiro-software.
- O QR mostra o link inteiro na tela por até 24 h de validade (ADR 0074). Quem fotografa a tela baixa o APK, como quem recebe o link copiado; o APK sozinho não dá acesso (login, licença e versão vigente). A auditoria registra cada geração, como hoje.
- O link continua fora de log, de auditoria e de armazenamento no navegador: cada clique gera outro.
- `urlDeDownloadValida` sai de `apps/web/lib/conector-download.ts` e o portal passa a importar `urlDePacoteValida` do SDK (engenheiro-apps), sem duplicar a regra.
